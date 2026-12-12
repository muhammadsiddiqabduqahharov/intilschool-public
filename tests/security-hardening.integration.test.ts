import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import bcrypt from 'bcryptjs'
import { NetlifyDB } from '@netlify/database-dev'
import type { Context } from '@netlify/functions'
import handler from '../netlify/functions/api'
import { matchRoute } from '../netlify/functions/routes'
import * as server from '../netlify/functions/server'
import { recoveryData } from '../netlify/functions/recovery-handlers'
// import { totp, verifyMfa } from '../netlify/functions/mfa-handlers' — ikki bosqichli himoya o‘chirilgan

vi.mock('@netlify/blobs', () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

describe.skipIf(process.env.RUN_DB_TESTS !== '1')('commit authorization and recovery', () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof server.db>
  const chief = randomUUID(), student = randomUUID(), other = randomUUID()
  const classId = '10000000-0000-4000-8000-000000000001'
  const password = 'AuditPassword!2026'
  const tokens = new Map<string, string>()
  async function session(id = chief) {
    const token = randomUUID(); tokens.set(id, token)
    await sql`INSERT INTO sessions(token_hash,user_id,csrf_hash,idle_expires_at,expires_at)
      VALUES(${server.sha256(token)},${id},${server.sha256(server.csrfTokenForSession(token))},NOW()+INTERVAL '1 hour',NOW()+INTERVAL '1 hour')`
  }
  function request(id: string | null, path: string, method = 'GET', payload?: unknown) {
    const token = tokens.get(id ?? '') ?? ''
    return new Request(`http://localhost:8001/api${path}`, { method,
      headers: { origin: 'http://localhost:8001', cookie: `intilschool_session=${token}`, 'x-csrf-token': server.csrfTokenForSession(token), 'content-type': 'application/json' },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    })
  }
  const call = (id: string | null, path: string, method = 'GET', payload?: unknown) => handler(request(id,path,method,payload), {} as Context)

  beforeAll(async () => {
    vi.stubEnv('LOCAL_DATABASE_URL',''); vi.stubEnv('MFA_ENCRYPTION_KEY','')
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(),'intil-hardening-')), logger: () => {} })
    vi.stubEnv('SOXTA_DB_URL',await database.start())
    await database.applyMigrations(resolve('netlify/database/migrations')); sql=server.db()
    const hash=await bcrypt.hash(password,4)
    for(const [id,name,role] of [[chief,'admin','ADMIN'],[student,'audit.student','STUDENT'],[other,'audit.admin','ADMIN']]){
      await sql`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password,class_id,student_code,is_super_admin)
        VALUES(${id},${name},${name},${role},${hash},FALSE,${id===student?classId:null},${id===student?'AUD-1':null},${id===chief})`
      await session(id)
    }
  },120_000)
  beforeEach(async()=>{await session()})
  afterEach(()=>{vi.stubEnv('MFA_ENCRYPTION_KEY','')})
  afterAll(async () => { vi.restoreAllMocks(); try { if(sql)await sql.end(); if(database)await database.stop() } finally {vi.unstubAllEnvs()} },30_000)

  it.each([
    ['/classes','POST',()=>({grade:1,section:'A',track:'EXACT',academicYear:'2026–2027'})],
    ['/subjects','POST',()=>({name:'Audit subject',shortName:'AUD',color:'#123456'})],
    ['/news','POST',()=>({title:'Audit news',content:'This must not be saved',category:'NEWS',audience:'ALL',status:'DRAFT'})],
    ['/operations/requests','POST',()=>({id:randomUUID(),kind:'CORRECTION',title:'Audit request',details:'This must not be saved'})],
    ['/auth/profile','PATCH',()=>({firstName:'Changed'})],
    ['/league/summaries','PUT',()=>({studentId:student,monthKey:'2026-02',presentDays:1,unexcusedAbsences:0,booksRead:0})],
    // ['/account/mfa', …] — ikki bosqichli himoya o‘chirilgan, manzil yo‘q.
  ] as const)('rejects revoked sessions at commit for %s',async(path,method,payload)=>{
    await session()
    const req=request(chief,path,method,payload())
    // A real interleaving: authentication finished, then another request revoked
    // the session before this handler reached its mutation transaction.
    expect(await server.getSession(req)).not.toBeNull()
    await sql`DELETE FROM sessions WHERE token_hash=${server.sha256(tokens.get(chief)!)}`
    const route=matchRoute(path,method); if(route.kind!=='found')throw new Error('Missing route')
    let response: Response | undefined
    try { response=await route.handler(req,{} as Context,route.params) }
    catch(error){if(!(error instanceof server.AccessError))throw error;response=server.failure(error.status,error.message,error.code)}
    expect(response?.status).toBe(403)
    expect((await response!.json()).error.code).toBe('SESSION_CHANGED')
    await session()
  })

  it('returns a client error for malformed image bytes',async()=>{
    const result=await call(chief,'/news','POST',{title:'Invalid image',content:'An invalid image upload',category:'NEWS',audience:'ALL',status:'DRAFT',coverImageUrl:'data:image/png;base64,aGVsbG8='})
    expect(result.status).toBe(400)
    expect((await result.json()).error.code).toBe('INVALID_IMAGE')
  })

  it('rejects private storage keys supplied as request attachments',async()=>{
    const result=await call(student,'/operations/requests','POST',{id:randomUUID(),kind:'CORRECTION',title:'Private image copy',details:'Storage keys are not uploads',imageData:`media/requests/${randomUUID()}.png`})
    expect(result.status).toBe(400)
    expect((await result.json()).error.code).toBe('VALIDATION_ERROR')
  })

  it('rejects malformed media identifiers without a database error',async()=>{
    expect((await call(student,'/media/media/news/-.png')).status).toBe(404)
  })

  it('rolls back the record when its audit cannot be written',async()=>{
    const original=server.audit
    const spy=vi.spyOn(server,'audit').mockImplementation(async(input,tx)=>{
      if(input.action==='NEWS_CREATED')throw new Error('simulated audit outage')
      return original(input,tx)
    })
    const log=vi.spyOn(console,'error').mockImplementation(()=>{})
    try {
      const result=await call(chief,'/news','POST',{title:'Atomic audit record',content:'This write must roll back',category:'NEWS',audience:'ALL',status:'DRAFT'})
      expect(result.status).toBe(500)
      const [row]=await sql`SELECT COUNT(*)::int AS n FROM news_posts WHERE title='Atomic audit record'`
      expect(row.n).toBe(0)
    } finally {spy.mockRestore();log.mockRestore()}
  })

  it('verifies a cloud backup containing a request attachment without replacing live rows',async()=>{
    const id=randomUUID()
    expect((await call(student,'/operations/requests','POST',{id,kind:'ACHIEVEMENT',title:'Attachment audit',details:'Certificate copy',achievementDate:'2026-01-01'})).status).toBe(201)
    const backup=JSON.parse((await recoveryData()).toString())
    const key=`media/requests/${id}-${randomUUID()}.png`
    backup.data.schoolRequests.find((row:{id:string})=>row.id===id).image_data=key
    backup.media[key]={contentType:'image/png',data:'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWM4IadxQk6DAUIBACAWBDmCyun5AAAAAElFTkSuQmCC'}
    const result=await call(chief,'/backups/verify','POST',{confirmation:'TIKLASH',currentPassword:password,backup})
    expect(result.status,JSON.stringify(await result.clone().json())).toBe(200)
    const [row]=await sql`SELECT image_data FROM school_requests WHERE id=${id}`
    expect(row.image_data).toBe('')
    expect((await call(chief,'/auth/me')).status).toBe(200)
  })

  it('does not disable Saturday while active Saturday clubs remain',async()=>{
    const teacher=randomUUID()
    await sql`INSERT INTO users(id,username,full_name,role,password_hash) VALUES(${teacher},'audit.teacher','Audit Teacher','TEACHER',${await bcrypt.hash(password,4)})`
    await sql`UPDATE schools SET saturday_lessons_enabled=TRUE`
    await sql`INSERT INTO club_schedule_entries(id,name,teacher_id,weekday,start_time,end_time,created_by,updated_by)
      VALUES(${randomUUID()},'Saturday club',${teacher},6,'12:00','13:00',${chief},${chief})`
    try {
      const result=await call(chief,'/school','PATCH',{name:'Audit school',shortName:'Audit',address:'',phone:'',email:'',academicYear:'2026–2027',directorName:'',saturdayLessonsEnabled:false})
      expect(result.status).toBe(409)
    }finally{await sql`DELETE FROM club_schedule_entries WHERE teacher_id=${teacher}`;await sql`UPDATE schools SET saturday_lessons_enabled=FALSE`}
  })

  it('protects a historical class identity after all pupils have moved away',async()=>{
    const oldClass=randomUUID()
    await sql`INSERT INTO classes(id,grade,section,track,academic_year,is_active) VALUES(${oldClass},8,'A','EXACT','2025–2026',FALSE)`
    await sql`INSERT INTO class_enrollment_history(student_id,class_id,academic_year) VALUES(${student},${oldClass},'2025–2026')`
    const result=await call(chief,`/classes/${oldClass}`,'PATCH',{grade:9,section:'B',track:'EXACT',academicYear:'2025–2026',isActive:false})
    expect(result.status).toBe(409)
    expect((await result.json()).error.code).toBe('CLASS_HISTORY_PROTECTED')
  })

  // Ikki bosqichli himoya o‘chirilgan: kirishda kod so‘ralmaydi, sozlash manzili yo‘q.
  it('never asks an admin for a second factor, even with an old MFA record',async()=>{
    vi.stubEnv('MFA_ENCRYPTION_KEY','ab'.repeat(32))
    try{
      await sql`INSERT INTO admin_mfa (user_id, encrypted_secret, enabled) VALUES (${chief}, 'x', TRUE)`
      expect((await call(null,'/auth/login','POST',{username:'admin',password})).status).toBe(200)
      expect((await call(chief,'/account/mfa')).status).toBe(404)
      expect((await call(chief,'/users')).status).toBe(200)
    }finally{await sql`DELETE FROM admin_mfa WHERE user_id=${chief}`;vi.stubEnv('MFA_ENCRYPTION_KEY','')}
  })
})
