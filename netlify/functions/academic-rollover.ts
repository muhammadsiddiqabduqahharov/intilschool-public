import { assertLiveSession } from './server'
import { reauthenticateUser } from './reauth-policy'
import { normalizeAcademicYear } from '../../shared/school-date'
import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { audit, db, failure, json } from './server'
import { boundedBody, operationsAuth, operationsReady, missingMigration } from './operations-common'

export function followingYear(value:string){
 const match=value.match(/^(20\d{2})[–-](20\d{2})$/)
 if(!match||Number(match[2])!==Number(match[1])+1)throw new Error('INVALID_YEAR')
 return `${Number(match[1])+1}–${Number(match[2])+1}`
}
async function preview(sql:any){
 const [school]=await sql`SELECT academic_year FROM schools`
 const source=normalizeAcademicYear(String(school.academic_year)),target=followingYear(source)
 const classes=await sql`SELECT c.*,COUNT(u.id)::int AS students FROM classes c LEFT JOIN users u ON u.class_id=c.id AND u.role='STUDENT' AND u.archived_at IS NULL WHERE c.is_active AND replace(c.academic_year,'-','–')=${source} GROUP BY c.id ORDER BY c.grade,c.section`
 const users=await sql`SELECT id,class_id,status,updated_at FROM users WHERE role='STUDENT' AND archived_at IS NULL ORDER BY id`
 const lessons=await sql`SELECT * FROM timetable_entries ORDER BY id`
 const clubs=await sql`SELECT * FROM club_schedule_entries WHERE is_active ORDER BY id`
 const hash=createHash('sha256').update(JSON.stringify({source,target,classes,users,lessons,clubs})).digest('hex')
 return {source,target,classes,hash,lessonCount:lessons.length,clubCount:clubs.length,students:users.length,graduates:classes.filter((c:any)=>c.grade===11).reduce((n:number,c:any)=>n+c.students,0)}
}
export async function rollover(request:Request){
 const auth=await operationsAuth(request,['ADMIN']);if('response'in auth)return auth.response
 if(!auth.session.user.isSuperAdmin)return failure(403,'O‘quv yilini faqat bosh admin yakunlaydi.','FORBIDDEN')
 if(!await operationsReady())return missingMigration()
 if(request.method==='GET')return json(await preview(db()))
 const parsed=z.object({source:z.string(),hash:z.string().regex(/^[a-f0-9]{64}$/),confirm:z.literal('YILNI YAKUNLASH'),backupChecksum:z.string().regex(/^[a-f0-9]{64}$/),currentPassword:z.string().min(1).max(256)}).safeParse(await boundedBody(request,3000))
 if(!parsed.success)return failure(400,'Backup tekshirilgani, parol va tasdiq talab qilinadi.','CONFIRM_REQUIRED')
 const [actor]=await db()`SELECT password_hash FROM users WHERE id=${auth.session.user.id}`
 if(!actor||!await reauthenticateUser(auth.session.user.id,parsed.data.currentPassword))return failure(403,'Amaldagi parol noto‘g‘ri.','INVALID_CURRENT_PASSWORD')
 return await db().begin(async tx=>{
    await assertLiveSession(tx, auth.session, ['ADMIN'])
  await tx`SELECT pg_advisory_xact_lock(360002)`
  await tx`LOCK TABLE schools,classes,users,timetable_entries,club_schedule_entries,lesson_attendance,lesson_substitutions,academic_rollovers,class_enrollment_history IN SHARE ROW EXCLUSIVE MODE`
  const [liveActor]=await tx`SELECT 1 FROM users WHERE id=${auth.session.user.id} AND is_super_admin AND status='ACTIVE' AND archived_at IS NULL AND password_hash=${actor.password_hash}`
  if(!liveActor)return failure(403,'Admin ma’lumotlari o‘zgardi.','FORBIDDEN')
  const [done]=await tx`SELECT target_year FROM academic_rollovers WHERE source_year=${parsed.data.source}`
  if(done)return json({message:'Bu o‘quv yili avval yakunlangan.',target:done.target_year})
  const state=await preview(tx)
  if(state.source!==parsed.data.source||state.hash!==parsed.data.hash)return failure(409,'Ma’lumotlar o‘zgardi. Oldindan ko‘rishni yangilang.','PREVIEW_CHANGED')
  if(!state.classes.length)return failure(409,'Joriy yil uchun faol sinflar yo‘q.','NO_CLASSES')
  const [backup]=await tx`SELECT 1 FROM backup_verifications WHERE checksum=${parsed.data.backupChecksum} AND source_year=${state.source} AND verified_at>NOW()-INTERVAL '24 hours' LIMIT 1`
  if(!backup)return failure(409,'Avval oxirgi 24 soatda recovery backup oling va alohida nusxada tiklanishini tekshiring.','BACKUP_REQUIRED')
  const [conflict]=await tx`SELECT 1 FROM classes WHERE academic_year=${state.target} LIMIT 1`
  if(conflict)return failure(409,'Keyingi yil sinflari mavjud. Avval qo‘lda tekshirish kerak.','TARGET_YEAR_EXISTS')
  const classIds=state.classes.map((c:any)=>c.id)
  const membership=await tx`SELECT id AS student_id,class_id FROM users WHERE role='STUDENT' AND archived_at IS NULL AND class_id=ANY(${classIds}::uuid[])`
  const oldLessons=await tx`SELECT * FROM timetable_entries WHERE class_id=ANY(${classIds}::uuid[])`
  const oldLessonIds=oldLessons.map(l=>l.id)
  const attendance=await tx`SELECT * FROM lesson_attendance WHERE lesson_id=ANY(${oldLessonIds}::uuid[])`
  const substitutions=await tx`SELECT * FROM lesson_substitutions WHERE lesson_id=ANY(${oldLessonIds}::uuid[])`
  const clubs=await tx`SELECT * FROM club_schedule_entries WHERE class_id=ANY(${classIds}::uuid[])`
  const occurrences=await tx`SELECT * FROM lesson_occurrences WHERE lesson_id=ANY(${oldLessonIds}::uuid[])`
  const snapshot={occurrences,classes:state.classes,membership,timetable:oldLessons,attendance,substitutions,clubs}
  await tx`INSERT INTO academic_rollovers(source_year,target_year,actor_id,snapshot) VALUES(${state.source},${state.target},${auth.session.user.id},${tx.json(snapshot)})`
  for(const m of membership)await tx`INSERT INTO class_enrollment_history(student_id,class_id,academic_year) VALUES(${m.student_id},${m.class_id},${state.source}) ON CONFLICT DO NOTHING`
  // The complete old timetable and daily records remain in the immutable year snapshot above.
  await tx`DELETE FROM lesson_attendance WHERE lesson_id=ANY(${oldLessonIds}::uuid[])`
  await tx`DELETE FROM lesson_substitutions WHERE lesson_id=ANY(${oldLessonIds}::uuid[])`
  await tx`DELETE FROM lesson_occurrences WHERE lesson_id=ANY(${oldLessonIds}::uuid[])`
  await tx`DELETE FROM timetable_entries WHERE id=ANY(${oldLessonIds}::uuid[])`
  await tx`UPDATE club_schedule_entries SET is_active=FALSE WHERE class_id=ANY(${classIds}::uuid[])`
  for(const c of state.classes){
   if(c.grade===11){
    await tx`DELETE FROM sessions WHERE user_id IN(SELECT id FROM users WHERE class_id=${c.id} AND role='STUDENT')`
    await tx`UPDATE users SET status='INACTIVE',archived_at=NOW(),updated_at=NOW() WHERE class_id=${c.id} AND role='STUDENT' AND archived_at IS NULL`
   }else{
    const id=randomUUID()
    await tx`INSERT INTO classes(id,grade,section,track,academic_year,room) VALUES(${id},${Number(c.grade)+1},${c.section},${c.track},${state.target},${c.room})`
    await tx`UPDATE users SET class_id=${id},updated_at=NOW() WHERE class_id=${c.id} AND role='STUDENT' AND archived_at IS NULL`
   }
   await tx`UPDATE classes SET is_active=FALSE,updated_at=NOW() WHERE id=${c.id}`
  }
  await tx`UPDATE schools SET academic_year=${state.target},updated_at=NOW(),updated_by=${auth.session.user.id}`
  await audit({actorId:auth.session.user.id,action:'ACADEMIC_YEAR_CLOSED',targetType:'SCHOOL',metadata:{source:state.source,target:state.target,graduates:state.graduates}},tx)
  return json({message:'O‘quv yili yakunlandi. Yangi yil dars jadvalini kiriting.',target:state.target})
 })
}
export async function rolloverHistory(request:Request){
 const auth=await operationsAuth(request,['ADMIN','STAFF','COORDINATOR']);if('response'in auth)return auth.response
 if(!await operationsReady())return missingMigration()
 const year=new URL(request.url).searchParams.get('year')
 if(year){const rows=await db()`SELECT source_year,target_year,snapshot,created_at FROM academic_rollovers WHERE source_year=${year}`;return json({years:rows})}
 return json({years:await db()`SELECT source_year,target_year,created_at FROM academic_rollovers ORDER BY source_year DESC`})
}
