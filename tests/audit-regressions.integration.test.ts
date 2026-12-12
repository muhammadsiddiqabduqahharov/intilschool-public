import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import bcrypt from "bcryptjs"
import { NetlifyDB } from "@netlify/database-dev"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { db, csrfTokenForSession, sha256 } from "../netlify/functions/server"
import * as mediaHandlers from "../netlify/functions/media-handlers"
import { schoolDate } from "../shared/school-date"
import { recoveryData } from "../netlify/functions/recovery-handlers"

const mediaRead = vi.hoisted(() => ({ hook: null as null | (() => Promise<void>) }))
const media = vi.hoisted(() => new Map<string, { data: Uint8Array; metadata: { contentType: string } }>())
vi.mock("@netlify/blobs", () => ({ getStore: () => ({
  getWithMetadata: async (key: string) => { if (mediaRead.hook) await mediaRead.hook(); return media.get(key) ?? null },
  set: async (key: string, data: ArrayBuffer, options: { metadata: { contentType: string } }) => { media.set(key, { data: new Uint8Array(data), metadata: options.metadata }) },
  delete: async (key: string) => { media.delete(key) },
}) }))

// Explicit opt-in: this starts an isolated PostgreSQL-compatible server in /tmp.
// It never opens or seeds the user's real_db directory.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("database/API regressions", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const ids = { chief: randomUUID(), admin: randomUUID(), other: randomUUID(), student: randomUUID(), teacher: randomUUID(), oldTeacher: randomUUID() }
  const classId = "10000000-0000-4000-8000-000000000001"
  const subjectId = "20000000-0000-4000-8000-000000000001"
  const password = "TestPassword!2026"
  const tokens: Record<string, string> = {}
  async function session(name: keyof typeof ids) {
    const token = randomUUID()
    tokens[name] = token
    await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
      VALUES (${sha256(token)}, ${ids[name]}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
  }
  async function call(name: keyof typeof ids | null, path: string, method = "GET", payload?: unknown) {
    const token = name ? tokens[name] : ""
    return handler(new Request(`http://localhost:8001/api${path}`, {
      method, headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: token ? `intilschool_session=${token}` : "", "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(path === "/league/achievements" && method === "POST" ? { requestId: randomUUID(), ...payload as object } : payload) }),
    }), {} as Context)
  }
  beforeAll(async () => {
    // Never inherit a real database override from the invoking shell.
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-regression-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash(password, 4)
    for (const [name, id] of Object.entries(ids)) {
      const role = name === "student" ? "STUDENT" : name.toLowerCase().includes("teacher") ? "TEACHER" : "ADMIN"
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, is_super_admin)
        VALUES (${id}, ${name === "chief" ? "admin" : `qa.${name}`}, ${`Test ${name}`}, ${role}, ${hash}, FALSE, ${role === "STUDENT" ? classId : null}, ${role === "STUDENT" ? "QA-01" : null}, ${name === "chief"})`
      await session(name as keyof typeof ids)
    }
    await sql`INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (${ids.teacher}, ${subjectId}), (${ids.oldTeacher}, ${subjectId})`
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
      VALUES (${randomUUID()}, ${classId}, ${subjectId}, ${ids.teacher}, 1, '30000000-0000-4000-8000-000000000001', ${ids.chief})`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)


  it('approves achievement requests with a database DATE', async () => {
    const id=randomUUID()
    expect((await call('student','/operations/requests','POST',{id,kind:'ACHIEVEMENT',title:'Audit request date',details:'Valid achievement request',achievementDate:'2026-09-01'})).status).toBe(201)
    const [rule]=await sql`SELECT id FROM xp_rules WHERE category NOT IN ('CERTIFICATE','MANUAL','TEACHER_CHOICE') AND is_active LIMIT 1`
    const res=await call('chief',`/operations/requests/${id}`,'PATCH',{status:'APPROVED',resolution:'Verified audit result',ruleId:rule.id})
    expect(res.status).toBe(200)
    expect((await sql`SELECT status FROM school_requests WHERE id=${id}`)[0].status).toBe('APPROVED')
  })
  it('rejects a changed body for a reused request id', async () => {
    const id=randomUUID(), payload={id,kind:'CORRECTION',title:'Old title',details:'Initial profile correction'}
    expect((await call('student','/operations/requests','POST',payload)).status).toBe(201)
    expect((await call('student','/operations/requests','POST',{...payload,title:'Corrected title'})).status).toBe(409)
    expect((await sql`SELECT title FROM school_requests WHERE id=${id}`)[0].title).toBe('Old title')
  })
  it('rejects future teacher choices', async () => {
    const res=await call('teacher','/league/teacher-choice','POST',{studentId:ids.student,monthKey:'2099-01'})
    expect(res.status).toBe(400)
    expect(await sql`SELECT 1 FROM student_achievements WHERE student_id=${ids.student} AND month_key='2099-01' AND status='APPROVED'`).toHaveLength(0)
  })
  it('rejects impossible February attendance', async () => {
    expect((await call('chief','/league/summaries','PUT',{studentId:ids.student,monthKey:'2026-02',presentDays:31,unexcusedAbsences:0,booksRead:0})).status).toBe(400)
    expect(await sql`SELECT present_days FROM attendance_summaries WHERE student_id=${ids.student} AND month_key='2026-02'`).toHaveLength(0)
  })
  it('never awards teacher XP for a student achievement', async () => {
    await sql`DELETE FROM teacher_subjects WHERE teacher_id=${ids.oldTeacher}`
    await sql`UPDATE users SET status='INACTIVE' WHERE id=${ids.oldTeacher}`
    try {
      const res=await call('chief','/league/achievements','POST',{userId:ids.student,subjectId,teacherIds:[ids.oldTeacher],awardMode:'MANUAL',xp:30,title:'Wrong teacher reward',details:'No matching subject and inactive',achievementDate:schoolDate()})
      expect(res.status).toBe(201)
      expect(await sql`SELECT id FROM student_achievements WHERE student_id=${ids.oldTeacher} AND status='APPROVED'`).toHaveLength(0)
    } finally {
      await sql`UPDATE users SET status='ACTIVE' WHERE id=${ids.oldTeacher}`
      await sql`INSERT INTO teacher_subjects(teacher_id,subject_id) VALUES(${ids.oldTeacher},${subjectId})`
    }
  })
  it('allows deactivation when only inactive clubs exist', async () => {
    const res=await call('chief','/club-schedule','POST',{name:'Inactive audit club',teacherId:ids.oldTeacher,weekday:2,startTime:'15:00',endTime:'16:00',isActive:false})
    expect(res.status).toBe(201)
    const club=await res.json()
    try {
      expect((await call('chief',`/users/${ids.oldTeacher}`,'PATCH',{username:'qa.oldTeacher',fullName:'Old Teacher',role:'TEACHER',status:'INACTIVE',subjectIds:[subjectId]})).status).toBe(200)
    } finally { await sql`DELETE FROM club_schedule_entries WHERE id=${club.id}`; await sql`UPDATE users SET status='ACTIVE' WHERE id=${ids.oldTeacher}` }
  })
  it('shows all-school clubs in the student day', async () => {
    const res=await call('chief','/club-schedule','POST',{name:'All school audit club',teacherId:ids.oldTeacher,weekday:1,startTime:'15:00',endTime:'16:00',isActive:true})
    expect(res.status).toBe(201)
    const club=await res.json()
    try {
      const list=await (await call('student','/club-schedule')).json()
      const day=await (await call('student','/operations/day?date=2026-09-14')).json()
      expect(list.entries.some((r:any)=>r.id===club.id)).toBe(true)
      expect(day.clubs.some((r:any)=>r.id===club.id)).toBe(true)
    } finally { await sql`DELETE FROM club_schedule_entries WHERE id=${club.id}`; await sql`UPDATE users SET status='ACTIVE' WHERE id=${ids.oldTeacher}` }
  })
  it('rejects invalid academic years', async () => {
    const settings={name:'Audit school',shortName:'Audit',address:'',phone:'',email:'',academicYear:'abcd',directorName:'',saturdayLessonsEnabled:false}
    try {
      expect((await call('chief','/school','PATCH',settings)).status).toBe(400)
      expect((await call('chief','/operations/rollover')).status).toBe(200)
    } finally { await sql`UPDATE schools SET academic_year='2026–2027'` }
  })
  it('rejects assigning an inactive subject', async () => {
    const [subject]=await sql`SELECT * FROM subjects WHERE id=${subjectId}`
    await sql`UPDATE subjects SET is_active=FALSE WHERE id=${subjectId}`
    try {
      const res=await call('chief','/subjects/quick-create','POST',{teacherId:ids.oldTeacher,name:subject.name})
      expect(res.status).toBe(409)
    } finally { await sql`UPDATE subjects SET is_active=TRUE WHERE id=${subjectId}` }
  })

  it('rejects awards after administrator revocation', async () => {
    const spy=vi.spyOn(mediaHandlers,'persistDataImage').mockImplementationOnce(async()=>{
      await sql`UPDATE users SET role='TEACHER' WHERE id=${ids.admin}`
      await sql`DELETE FROM sessions WHERE user_id=${ids.admin}`
      return ''
    })
    try {
      const res=await call('admin','/league/achievements','POST',{userId:ids.student,awardMode:'MANUAL',xp:80,title:'Revoked admin award',details:'Permission revoked before transaction',achievementDate:'2026-09-01'})
      expect(res.status).toBe(403)
      expect(await sql`SELECT 1 FROM student_achievements WHERE title='Revoked admin award' AND awarded_by=${ids.admin}`).toHaveLength(0)
    } finally { spy.mockRestore();await sql`UPDATE users SET role='ADMIN' WHERE id=${ids.admin}`;await session('admin') }
  })
  it('normalizes academic-year separators', async () => {
    const settings={name:'Audit school',shortName:'Audit',address:'',phone:'',email:'',academicYear:'2026-2027',directorName:'',saturdayLessonsEnabled:false}
    try {
      expect((await call('chief','/school','PATCH',settings)).status).toBe(200)
      const preview=await (await call('chief','/operations/rollover')).json()
      expect(preview.classes.length).toBeGreaterThan(0)
      expect(await sql`SELECT 1 FROM classes WHERE academic_year='2026–2027' AND is_active`).not.toHaveLength(0)
    } finally { await sql`UPDATE schools SET academic_year='2026–2027'` }
  })
  it('allows teachers to open the league and submit choices', async () => {
    expect((await call('teacher','/league')).status).toBe(200)
    expect((await call('teacher','/league/teacher-choice','POST',{studentId:ids.student,monthKey:'2026-09'})).status).toBe(201)
  })

  it('orders dashboard lessons by actual start time', async () => {
    const next=(new Date(`${schoolDate()}T12:00:00+05:00`).getUTCDay()%6)+1
    const targetClass=randomUUID()
    await sql`INSERT INTO classes(id,grade,section,track,academic_year) VALUES(${targetClass},8,'B','EXACT','2026–2027')`
    for(const [slot,start,end] of [['30000000-0000-4000-8000-000000000001','15:00','15:45'],['30000000-0000-4000-8000-000000000002','14:00','14:45']]){
      const res=await call('chief','/timetable','POST',{classId:targetClass,subjectId,teacherId:ids.oldTeacher,weekday:next,timeSlotId:slot,startTime:start,endTime:end})
      expect(res.status).toBe(201)
    }
    const dashboard=await (await call('chief','/dashboard')).json()
    expect(dashboard.lessons.find((r:any)=>r.className==='8-B').startTime).toBe('14:00')
    await sql`DELETE FROM timetable_entries WHERE class_id=${targetClass}`
    await sql`DELETE FROM classes WHERE id=${targetClass}`
  })
  it('preserves XP idempotency across restore', async () => {
    const payload={requestId:randomUUID(),userId:ids.student,awardMode:'MANUAL',xp:11,title:'Receipt restore audit',details:'Same request after restore',achievementDate:'2026-09-01'}
    expect((await call('chief','/league/achievements','POST',payload)).status).toBe(201)
    const backup=JSON.parse((await recoveryData()).toString())
    const restored=await call('chief','/backups/restore','POST',{backup,currentPassword:password,confirmation:'TIKLASH'})
    expect(restored.status,await restored.text()).toBe(200)
    expect(await sql`SELECT 1 FROM xp_receipts WHERE request_id=${payload.requestId}`).toHaveLength(1)
    await session('chief')
    // The receipt replays the original answer, which was 201 — and writes nothing new.
    expect((await call('chief','/league/achievements','POST',payload)).status).toBe(201)
    expect(await sql`SELECT 1 FROM student_achievements WHERE title=${payload.title}`).toHaveLength(1)
  })
  it('preserves historic rankings and graduates across rollover', async () => {
    const graduate=randomUUID(),graduateClass=randomUUID()
    await sql`INSERT INTO classes(id,grade,section,track,academic_year) VALUES(${graduateClass},11,'A','EXACT','2026–2027')`
    await sql`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password,class_id,student_code) VALUES(${graduate},'qa.graduate','Audit Graduate','STUDENT',${await bcrypt.hash(password,4)},FALSE,${graduateClass},'AUDIT-GRAD')`
    expect((await call('chief','/league/achievements','POST',{userId:graduate,awardMode:'MANUAL',xp:99,title:'Graduate ranking audit',details:'Should remain in past ranking',achievementDate:'2026-09-01'})).status).toBe(201)
    const before=await (await call('chief','/league?month=2026-09')).json()
    expect(before.leaderboard.find((r:any)=>r.studentId===ids.student).className).toBe('9-A')
    expect(before.leaderboard.some((r:any)=>r.studentId===graduate)).toBe(true)
    expect((await call('chief','/backups/recovery-export','POST',{currentPassword:password})).status).toBe(200)
    // Closing a year is only allowed once a real backup has been checked end to end.
    const backup=JSON.parse((await recoveryData()).toString())
    const verified=await call('chief','/backups/verify','POST',{backup,currentPassword:password,confirmation:'TIKLASH'})
    expect(verified.status,await verified.clone().text()).toBe(200)
    const { checksum }=await verified.json()
    const preview=await (await call('chief','/operations/rollover')).json()
    const res=await call('chief','/operations/rollover','POST',{source:preview.source,hash:preview.hash,confirm:'YILNI YAKUNLASH',backupChecksum:checksum,currentPassword:password})
    expect(res.status,await res.text()).toBe(200)
    const after=await (await call('chief','/league?month=2026-09')).json()
    expect(after.leaderboard.find((r:any)=>r.studentId===ids.student).className).toBe('9-A')
    expect(after.leaderboard.some((r:any)=>r.studentId===graduate)).toBe(true)
  })

})
