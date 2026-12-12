import { assertLiveSession } from './server'
import { randomUUID, createHash } from 'node:crypto'
import { z } from 'zod'
export { validatedEvidence } from './image-policy'
import { deleteStoredImage, persistDataImage, publicMediaPath } from './media-handlers'
import { schoolDate, dateOnly } from '../../shared/school-date'
import { audit, db, failure, json, sha256 } from './server'
import { boundedBody, pageOffset, operationsAuth, operationsReady, missingMigration } from './operations-common'

const submission = z.object({
  id: z.string().uuid(), kind: z.enum(['CORRECTION','ACHIEVEMENT']), targetId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(160), details: z.string().trim().min(5).max(1000),
  subjectId: z.string().uuid().nullable().optional(), achievementDate: z.string().date().optional(),
  // Submitters may upload bytes, never copy an arbitrary private storage key.
  imageData: z.string().max(1_800_000).refine(value=>value==='' || /^data:image\/(png|jpeg|webp);base64,/.test(value)).default(''),
}).refine(value => value.kind !== 'ACHIEVEMENT' || (!!value.achievementDate && value.achievementDate <= schoolDate()), 'Natija sanasini tekshiring.')
const decision = z.object({ status: z.enum(['APPROVED','REJECTED']), resolution: z.string().trim().min(5).max(1000), ruleId: z.string().uuid().optional(), teacherIds: z.array(z.string().uuid()).max(2).default([]) })

export async function schoolRequests(request: Request, id?: string) {
  const auth = await operationsAuth(request)
  if ('response' in auth) return auth.response
  if (!await operationsReady()) return missingMigration()
  const actor = auth.session.user
  const management = ['ADMIN', 'STAFF', 'COORDINATOR'].includes(actor.role)
  const sql = db()
  if (request.method === 'GET') {
    const rows = await sql`SELECT r.id,r.kind,r.title,r.details,r.status,r.resolution,r.subject_id,r.achievement_date,r.created_at,
      r.created_by,r.target_id,u.full_name AS target_name,author.full_name AS submitted_by,
      (r.image_data<>'') AS has_image, r.achievement_id
      FROM school_requests r JOIN users u ON u.id=r.target_id JOIN users author ON author.id=r.created_by
      WHERE ${management} OR r.created_by=${actor.id} OR r.target_id=${actor.id}
      ORDER BY (r.status='PENDING') DESC,r.created_at DESC,r.id DESC LIMIT 200 OFFSET ${pageOffset(request,200)}`
    return json({ requests: rows })
  }
  if (id) {
    if (!management) return failure(403,'Tasdiqlash huquqi yo‘q.','FORBIDDEN')
    const parsed = decision.safeParse(await boundedBody(request, 5000))
    if (!parsed.success) return failure(400,'Qaror va izohni tekshiring.','VALIDATION_ERROR')
    try {
      const result = await sql.begin(async tx => {
    await assertLiveSession(tx, auth.session, undefined)
        await tx`SELECT pg_advisory_xact_lock(360002)`
        const [r] = await tx`SELECT * FROM school_requests WHERE id=${id} FOR UPDATE`
        if (!r) throw new Error('NOT_FOUND')
        if (r.created_by===actor.id || r.target_id===actor.id) throw new Error('SELF_APPROVAL')
        if (r.kind==='CORRECTION' && actor.role!=='ADMIN') throw new Error('ADMIN_REQUIRED')
        if (r.status!=='PENDING') return { message:'Ariza avval ko‘rib chiqilgan.', status:r.status, achievementId:r.achievement_id }
        let achievementId: string | null = null
        if (r.kind==='ACHIEVEMENT' && parsed.data.status==='APPROVED') {
          const [target] = await tx`SELECT * FROM users WHERE id=${r.target_id} AND status='ACTIVE' AND archived_at IS NULL FOR UPDATE`
          // Certificates earn XP only through their own review, never through a request.
          const [rule] = await tx`SELECT * FROM xp_rules WHERE id=${parsed.data.ruleId ?? null} AND is_active AND category NOT IN ('MANUAL','TEACHER_CHOICE','CERTIFICATE')`
          if (!target || target.role !== 'STUDENT' || !rule) throw new Error('INVALID_RULE')
          achievementId = randomUUID()
          const day = dateOnly(r.achievement_date)
          await tx`INSERT INTO student_achievements(id,student_id,rule_id,subject_id,title,details,month_key,achievement_date,xp,status,awarded_by,approved_by,image_url,source,metadata)
            VALUES(${achievementId},${r.target_id},${rule.id},${r.subject_id},${r.title},${r.details},${day.slice(0,7)},${day},${rule.xp},'APPROVED',${r.created_by},${actor.id},${r.image_data||null},'REQUEST',${tx.json({requestId:id,awardMode:'PRESET'})})`

        }
        await tx`UPDATE school_requests SET status=${parsed.data.status},resolution=${parsed.data.resolution},reviewed_by=${actor.id},reviewed_at=NOW(),achievement_id=${achievementId} WHERE id=${id}`
        await audit({actorId:actor.id,action:'REQUEST_REVIEWED',targetType:'REQUEST',targetId:id,metadata:{status:parsed.data.status,achievementId}},tx)
        return { message:'Qaror saqlandi.', achievementId }
      })
      return json(result)
    } catch(error) {
      const code=(error as Error).message
      const messages: Record<string,string>={NOT_FOUND:'Ariza topilmadi.',SELF_APPROVAL:'O‘z arizangizni yoki o‘zingizga XP berishni tasdiqlay olmaysiz.',ADMIN_REQUIRED:'Profil tuzatish so‘rovini faqat admin yopadi.',INVALID_RULE:'Faol foydalanuvchi va XP mezonini tekshiring.',TEACHER_REQUIRED:'Mas’ul ustozni tanlang.',INVALID_TEACHER:'Ustoz va fan mos emas.'}
      if(messages[code]) return failure(code==='NOT_FOUND'?404:code==='SELF_APPROVAL'||code==='ADMIN_REQUIRED'?403:400,messages[code],code)
      throw error
    }
  }
  const parsed=submission.safeParse(await boundedBody(request))
  if(!parsed.success) return failure(400,'Ariza ma’lumotlari yoki sanasini tekshiring.','VALIDATION_ERROR')
  const input=parsed.data, targetId=input.targetId??actor.id
  if(input.kind==='CORRECTION' && targetId!==actor.id) return failure(403,'Tuzatish so‘rovi faqat o‘z profilingiz uchun.','FORBIDDEN')
  if(targetId!==actor.id && !management) {
    if(actor.role!=='TEACHER'||!input.subjectId) return failure(403,'Bu o‘quvchi uchun ariza yubora olmaysiz.','FORBIDDEN')
    const [assigned]=await sql`SELECT 1 FROM users u JOIN timetable_entries t ON t.class_id=u.class_id WHERE u.id=${targetId} AND u.role='STUDENT' AND u.archived_at IS NULL AND u.status='ACTIVE' AND t.subject_id=${input.subjectId} AND (t.teacher_id=${actor.id} OR t.co_teacher_id=${actor.id}) LIMIT 1`
    if(!assigned) return failure(403,'Faqat o‘z faningiz va sinfingiz o‘quvchisi uchun yuboring.','FORBIDDEN')
  }
  let image:string
  try { image=input.imageData?await persistDataImage(input.imageData,'requests',input.id):'' }
  catch { return failure(400,'Rasm JPEG, PNG yoki WebP bo‘lsin; hajmi 1.3 MB dan oshmasin.','INVALID_IMAGE') }
  // The stored key is random per upload, so hash the submitted bytes instead:
  // a genuine re-send of the same form must still resolve to the same hash.
  const hash=createHash('sha256').update(JSON.stringify({...input,imageData:input.imageData?sha256(input.imageData):''})).digest('hex')
  let stored=false
  try {
  const response=await sql.begin(async tx=>{
    await assertLiveSession(tx, auth.session, undefined)
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`request:${actor.id}`},0))`
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`request-id:${input.id}`},0))`
    const [existing]=await tx`SELECT created_by,payload_hash FROM school_requests WHERE id=${input.id}`
    if(existing) return existing.created_by===actor.id && existing.payload_hash===hash?json({id:input.id,message:'Ariza avval qabul qilingan.'}):failure(409,'Boshqa yuborish identifikatoridan foydalaning.','DUPLICATE_REQUEST')
    const [count]=await tx`SELECT COUNT(*)::int AS n FROM school_requests WHERE created_by=${actor.id} AND status='PENDING'`
    if(count.n>=20) return failure(429,'20 ta arizangiz ko‘rib chiqilishini kuting.','TOO_MANY_REQUESTS')
    const [target]=await tx`SELECT role FROM users WHERE id=${targetId} AND status='ACTIVE' AND archived_at IS NULL`
    if(!target || (input.kind==='ACHIEVEMENT' && target.role!=='STUDENT')) return failure(400,'Faol foydalanuvchi topilmadi.','INVALID_USER')
    if(targetId!==actor.id && !management){
      const [assigned]=await tx`SELECT 1 FROM users u JOIN timetable_entries t ON t.class_id=u.class_id
        WHERE u.id=${targetId} AND u.role='STUDENT' AND t.subject_id=${input.subjectId??null}
        AND (t.teacher_id=${actor.id} OR t.co_teacher_id=${actor.id}) LIMIT 1`
      if(!assigned)return failure(403,'Dars biriktirishingiz o‘zgargan. Sahifani yangilang.','FORBIDDEN')
    }
    if(input.subjectId){const [s]=await tx`SELECT 1 FROM subjects WHERE id=${input.subjectId} AND is_active`;if(!s)return failure(400,'Fan topilmadi.','INVALID_SUBJECT')}
    await tx`INSERT INTO school_requests(id,created_by,target_id,kind,title,details,subject_id,achievement_date,image_data,payload_hash)
      VALUES(${input.id},${actor.id},${targetId},${input.kind},${input.title},${input.details},${input.subjectId??null},${input.achievementDate??null},${image},${hash})`
    await audit({actorId:actor.id,action:'REQUEST_SUBMITTED',targetType:'REQUEST',targetId:input.id,metadata:{kind:input.kind,payloadHash:hash}},tx)
    return json({id:input.id,message:'Ariza yuborildi. Tasdiqlanmaguncha XP berilmaydi.'},{status:201})
  })
  stored=response.status===201
  return response
  } finally { if(!stored && image) await deleteStoredImage(image) }
}

export async function requestImage(request:Request,id:string){
  const auth=await operationsAuth(request);if('response'in auth)return auth.response
  if(!await operationsReady())return missingMigration()
  const [row]=await db()`SELECT image_data FROM school_requests WHERE id=${id} AND (${['ADMIN','STAFF','COORDINATOR'].includes(auth.session.user.role)} OR created_by=${auth.session.user.id} OR target_id=${auth.session.user.id})`
  if(!row?.image_data)return failure(404,'Dalil topilmadi.','NOT_FOUND')
  return json({imageData:publicMediaPath(String(row.image_data))})
}
