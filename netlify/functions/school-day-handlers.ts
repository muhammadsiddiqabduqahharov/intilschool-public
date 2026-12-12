import { recountAttendance } from './attendance-summary'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { schoolDate } from '../../shared/school-date'
import { audit, db, failure, json, assertLiveSession, type SessionUser } from './server'
import { boundedBody, dateInput, missingMigration, operationsAuth, operationsReady } from './operations-common'
import { invalidateLeagueCache } from './response-cache'
import { activeVacationForDate } from './vacation-handlers'

export function schoolWeekday(day:string){ return new Date(`${day}T12:00:00+05:00`).getUTCDay() }
function ownsLesson(row:Record<string,any>,user:SessionUser){return ['ADMIN','STAFF'].includes(user.role)||(user.role==='TEACHER'&&row.teachers.includes(user.id))}
type Lesson = Record<string, any> & { id: string; class_id: string; teachers: string[]; replacements: Record<string, any>[]; studentIds?: string[] }
async function lessons(day:string): Promise<Lesson[]> {
 const sql=db()
 const rows=await sql`SELECT t.*,c.grade,c.section,s.name AS subject_name,
  COALESCE(t.custom_start_time,slot.start_time)::text AS starts,COALESCE(t.custom_end_time,slot.end_time)::text AS ends
  FROM timetable_entries t JOIN classes c ON c.id=t.class_id JOIN subjects s ON s.id=t.subject_id JOIN time_slots slot ON slot.id=t.time_slot_id
  WHERE c.is_active AND t.weekday=${schoolWeekday(day)} AND (t.weekday<>6 OR EXISTS(SELECT 1 FROM schools WHERE saturday_lessons_enabled)) ORDER BY starts,c.grade,c.section`
 const replacements=await sql`SELECT * FROM lesson_substitutions WHERE lesson_date=${day}`
 const saved=await sql`SELECT * FROM lesson_occurrences WHERE lesson_date=${day}`
 const current: Lesson[] = rows.map(row=>({...row,teachers:[row.teacher_id,row.co_teacher_id].filter(Boolean).map(id=>replacements.find(r=>r.lesson_id===row.id&&r.absent_teacher_id===id)?.teacher_id??id),replacements:replacements.filter(r=>r.lesson_id===row.id)} as Lesson))
 return [...current.filter(row=>!saved.some(old=>old.lesson_id===row.id)),...saved.map(old=>({...old.snapshot,id:old.lesson_id,class_id:old.class_id,teachers:old.teacher_ids,studentIds:old.student_ids,replacements:old.snapshot.replacements??[]} as Lesson))]
}
export async function schoolDay(request:Request){
 const auth=await operationsAuth(request);if('response'in auth)return auth.response
 if(!await operationsReady())return missingMigration()
 const day=new URL(request.url).searchParams.get('date')??schoolDate()
 if(!dateInput.safeParse(day).success)return failure(400,'Sanani tekshiring.','INVALID_DATE')
 const vacation=await activeVacationForDate(day)
 if(vacation){
  return json({day,isVacation:true,vacation,lessons:[],clubs:[]})
 }
 const user=auth.session.user
 const all=await lessons(day)
 const visible=all.filter(row=>user.role==='STUDENT'?(row.studentIds?row.studentIds.includes(user.id):row.class_id===user.classId):ownsLesson(row,user))
 const teacherIds=[...new Set(visible.flatMap(row=>row.teachers))]
 const teachers=await db()`SELECT id,full_name FROM users WHERE id=ANY(${teacherIds}::uuid[])`
 const clubs=await db()`SELECT c.id,c.name AS title,c.start_time,c.end_time,c.room FROM club_schedule_entries c
  WHERE c.is_active AND c.weekday=${schoolWeekday(day)} AND (${['ADMIN','STAFF'].includes(user.role)} OR (${user.role}='TEACHER' AND c.teacher_id=${user.id}) OR (${user.role}='STUDENT' AND (c.class_id IS NULL OR c.class_id=${user.classId}))) ORDER BY c.start_time`
 return json({day,isVacation:false,vacation:null,lessons:visible.map(row=>({...row,replacements:['ADMIN','STAFF'].includes(user.role)?row.replacements:[],studentIds:undefined,teacherNames:row.teachers.map(id=>teachers.find(t=>t.id===id)?.full_name??'Ustoz'),canMark:ownsLesson(row,user)&&day<=schoolDate()})),clubs})
}
const substitution=z.object({lessonId:z.string().uuid(),day:dateInput,absentTeacherId:z.string().uuid(),teacherId:z.string().uuid(),reason:z.string().trim().min(5).max(500)})
export async function substituteTeacher(request:Request){
 const auth=await operationsAuth(request,['ADMIN','STAFF']);if('response'in auth)return auth.response
 if(!await operationsReady())return missingMigration()
 const parsed=substitution.safeParse(await boundedBody(request,4000));if(!parsed.success)return failure(400,'O‘rinbosar ma’lumotlarini tekshiring.','VALIDATION_ERROR')
 const data=parsed.data
 if(data.day<schoolDate()||data.teacherId===data.absentTeacherId)return failure(400,'O‘tgan kunga yoki ayni ustozni o‘rinbosar tayinlab bo‘lmaydi.','INVALID_SUBSTITUTION')
 if(await activeVacationForDate(data.day))return failure(400,'Ta’til kuniga o‘rinbosar ustoz tayinlab bo‘lmaydi.','VACATION_DAY')
 // Serialize with account changes; table lock also blocks concurrent timetable writers.
 return await db().begin(async tx=>{
  await assertLiveSession(tx,auth.session,['ADMIN','STAFF'])
  await tx`LOCK TABLE timetable_entries,club_schedule_entries,lesson_substitutions IN SHARE ROW EXCLUSIVE MODE`
  const [recorded]=await tx`SELECT 1 FROM lesson_occurrences WHERE lesson_id=${data.lessonId} AND lesson_date=${data.day}`
  if(recorded)return failure(409,'Davomati yozilgan dars ustozini o‘zgartirib bo‘lmaydi.','ATTENDANCE_RECORDED')
  const [lesson]=await tx`SELECT t.*,c.is_active,COALESCE(t.custom_start_time,s.start_time) AS starts,COALESCE(t.custom_end_time,s.end_time) AS ends FROM timetable_entries t JOIN time_slots s ON s.id=t.time_slot_id JOIN classes c ON c.id=t.class_id WHERE t.id=${data.lessonId}`
  if(!lesson||!lesson.is_active||lesson.weekday!==schoolWeekday(data.day)||![lesson.teacher_id,lesson.co_teacher_id].includes(data.absentTeacherId))return failure(400,'Sana yoki darsdagi ustoz mos emas.','INVALID_LESSON')
  const [teacher]=await tx`SELECT 1 FROM users u JOIN teacher_subjects s ON s.teacher_id=u.id WHERE u.id=${data.teacherId} AND u.role IN ('TEACHER','STAFF') AND u.status='ACTIVE' AND u.archived_at IS NULL AND s.subject_id=${lesson.subject_id}`
  if(!teacher)return failure(400,'O‘rinbosar shu fanni o‘tadigan faol ustoz bo‘lsin.','INVALID_TEACHER')
  const [busy]=await tx`SELECT EXISTS(SELECT 1 FROM timetable_entries t JOIN classes c ON c.id=t.class_id JOIN time_slots s ON s.id=t.time_slot_id
   JOIN LATERAL (VALUES(t.teacher_id),(t.co_teacher_id)) a(teacher_id) ON a.teacher_id IS NOT NULL
   LEFT JOIN lesson_substitutions sub ON sub.lesson_id=t.id AND sub.lesson_date=${data.day} AND sub.absent_teacher_id=a.teacher_id
   WHERE c.is_active AND t.weekday=${lesson.weekday} AND NOT(t.id=${data.lessonId} AND a.teacher_id=${data.absentTeacherId})
   AND COALESCE(sub.teacher_id,a.teacher_id)=${data.teacherId} AND COALESCE(t.custom_start_time,s.start_time)<${lesson.ends}::time AND COALESCE(t.custom_end_time,s.end_time)>${lesson.starts}::time)
   OR EXISTS(SELECT 1 FROM club_schedule_entries c WHERE c.is_active AND c.teacher_id=${data.teacherId} AND c.weekday=${lesson.weekday} AND c.start_time<${lesson.ends}::time AND c.end_time>${lesson.starts}::time) AS busy`
  if(busy.busy)return failure(409,'Ustoz shu vaqtda boshqa mashg‘ulotda band.','TIMETABLE_CONFLICT')
  await tx`INSERT INTO lesson_substitutions(id,lesson_id,lesson_date,absent_teacher_id,teacher_id,reason,created_by)
   VALUES(${randomUUID()},${data.lessonId},${data.day},${data.absentTeacherId},${data.teacherId},${data.reason},${auth.session.user.id})
   ON CONFLICT(lesson_id,lesson_date,absent_teacher_id) DO UPDATE SET teacher_id=EXCLUDED.teacher_id,reason=EXCLUDED.reason,created_by=EXCLUDED.created_by`
  await audit({actorId:auth.session.user.id,action:'LESSON_SUBSTITUTED',targetType:'TIMETABLE',targetId:data.lessonId,metadata:{day:data.day,absentTeacherId:data.absentTeacherId,teacherId:data.teacherId}},tx)
  return json({message:'Faqat tanlangan sana uchun o‘rinbosar tayinlandi.'})
 })
}
const attendance=z.object({lessonId:z.string().uuid(),day:dateInput,marks:z.array(z.object({studentId:z.string().uuid(),status:z.enum(['PRESENT','LATE','ABSENT','EXCUSED']),note:z.string().trim().max(300).default('')})).min(1).max(100)})
export async function lessonAttendance(request:Request){
 const auth=await operationsAuth(request,['ADMIN','STAFF','TEACHER']);if('response'in auth)return auth.response
 if(!await operationsReady())return missingMigration()
 const url=new URL(request.url)
 const input=request.method==='GET'?{lessonId:url.searchParams.get('lessonId'),day:url.searchParams.get('date')}:await boundedBody(request,80000)
 const parsed=(request.method==='GET'?attendance.pick({lessonId:true,day:true}):attendance).safeParse(input)
 if(!parsed.success)return failure(400,'Dars va davomat ma’lumotlarini tekshiring.','VALIDATION_ERROR')
 const {lessonId,day}=parsed.data
 const lesson=(await lessons(day)).find(row=>row.id===lessonId)
 if(!lesson||!ownsLesson(lesson,auth.session.user))return failure(403,'Faqat o‘zingizga biriktirilgan dars davomatini ko‘rasiz.','FORBIDDEN')
 if(request.method==='GET'){
  const rows=await db()`SELECT u.id,u.full_name,u.student_code,a.status,a.note FROM users u LEFT JOIN lesson_attendance a ON a.student_id=u.id AND a.lesson_id=${lessonId} AND a.lesson_date=${day}
    WHERE (${Boolean(lesson.studentIds)} AND u.id=ANY(${lesson.studentIds??[]}::uuid[])) OR (${!lesson.studentIds} AND u.class_id=${lesson.class_id} AND u.role='STUDENT' AND u.status='ACTIVE' AND u.archived_at IS NULL) ORDER BY u.full_name,u.id`
  return json({students:rows})
 }
 if(day>schoolDate())return failure(400,'Kelajak davomatini belgilab bo‘lmaydi.','FUTURE_DATE')
 if(await activeVacationForDate(day))return failure(400,'Ta’til davrida darslar o‘tilmaydi va davomat olinmaydi.','VACATION_DAY')
 const marks=attendance.parse(input).marks
 if(new Set(marks.map(m=>m.studentId)).size!==marks.length)return failure(400,'Bir o‘quvchi takrorlangan.','DUPLICATE_MARK')
 return await db().begin(async tx=>{
  await assertLiveSession(tx,auth.session,['ADMIN','STAFF','TEACHER'])
  await tx`LOCK TABLE timetable_entries,lesson_substitutions IN SHARE MODE`
  let [occurrence]=await tx`SELECT * FROM lesson_occurrences WHERE lesson_id=${lessonId} AND lesson_date=${day} FOR UPDATE`
  if(!occurrence){
    const [live]=await tx`SELECT t.*,c.grade,c.section,s.name AS subject_name,
      COALESCE(t.custom_start_time,slot.start_time)::text AS starts,COALESCE(t.custom_end_time,slot.end_time)::text AS ends
      FROM timetable_entries t JOIN classes c ON c.id=t.class_id JOIN subjects s ON s.id=t.subject_id
      JOIN time_slots slot ON slot.id=t.time_slot_id WHERE t.id=${lessonId} AND c.is_active`
    const replacement=await tx`SELECT * FROM lesson_substitutions WHERE lesson_id=${lessonId} AND lesson_date=${day}`
    const teachers=live?[live.teacher_id,live.co_teacher_id].filter(Boolean).map(id=>replacement.find(r=>r.absent_teacher_id===id)?.teacher_id??id):[]
    if(!live||live.class_id!==lesson.class_id||live.weekday!==schoolWeekday(day))return failure(409,'Dars o‘zgardi. Sahifani yangilang.','LESSON_CHANGED')
    const roster=await tx`SELECT id FROM users WHERE class_id=${live.class_id} AND role='STUDENT' AND status='ACTIVE' AND archived_at IS NULL FOR SHARE`
    const studentIds=roster.map(r=>r.id)
    if(auth.session.user.role==='TEACHER'&&!teachers.includes(auth.session.user.id))return failure(403,'Bu sanadagi dars sizga biriktirilmagan.','FORBIDDEN')
    if(marks.some(m=>!studentIds.includes(m.studentId)))return failure(400,'O‘quvchi ushbu sana ro‘yxatida yo‘q.','INVALID_STUDENT')
    ;[occurrence]=await tx`INSERT INTO lesson_occurrences(lesson_id,lesson_date,class_id,teacher_ids,student_ids,snapshot)
      VALUES(${lessonId},${day},${live.class_id},${teachers},${studentIds},${tx.json({...live,teachers,replacements:replacement})}) RETURNING *`
  }
  if(auth.session.user.role==='TEACHER'&&!occurrence.teacher_ids.includes(auth.session.user.id))return failure(403,'Bu sanadagi dars sizga biriktirilmagan.','FORBIDDEN')
  if(marks.some(m=>!occurrence.student_ids.includes(m.studentId)))return failure(400,'O‘quvchi ushbu sana ro‘yxatida yo‘q.','INVALID_STUDENT')
  for(const mark of marks){
   const [before]=await tx`SELECT status,note FROM lesson_attendance WHERE lesson_id=${lessonId} AND lesson_date=${day} AND student_id=${mark.studentId}`
   await tx`INSERT INTO lesson_attendance(lesson_id,lesson_date,student_id,class_id,status,note,updated_by) VALUES(${lessonId},${day},${mark.studentId},${lesson.class_id},${mark.status},${mark.note},${auth.session.user.id})
    ON CONFLICT(lesson_id,lesson_date,student_id) DO UPDATE SET status=EXCLUDED.status,note=EXCLUDED.note,updated_by=EXCLUDED.updated_by,updated_at=NOW()`
   if(before?.status!==mark.status||before?.note!==mark.note)await audit({actorId:auth.session.user.id,action:'ATTENDANCE_CHANGED',targetType:'USER',targetId:mark.studentId,metadata:{day,lessonId,changes:{attendance:{before:before??null,after:{status:mark.status,note:mark.note}}}}},tx)
  }
  // A month an administrator corrected by hand on the league screen keeps that
  // correction; the recount must never discard it without anyone noticing.
  let keptManual = 0
  for(const mark of marks) {
   if(!await recountAttendance(tx,mark.studentId,day.slice(0,7),auth.session.user.id))keptManual += 1
  }
  invalidateLeagueCache()
  return json({message: keptManual
    ? `Davomat saqlandi. ${keptManual} ta o‘quvchining oylik ko‘rsatkichi qo‘lda tuzatilgani uchun o‘zgartirilmadi.`
    : 'Davomat va oylik ko‘rsatkichlar saqlandi.', keptManual})
 })
}
export async function attendanceReport(request:Request){
 const auth=await operationsAuth(request,['ADMIN','STAFF','COORDINATOR']);if('response'in auth)return auth.response
 if(!await operationsReady())return missingMigration()
 const date=new URL(request.url).searchParams.get('date')??schoolDate()
 if(!dateInput.safeParse(date).success)return failure(400,'Sanani tekshiring.','INVALID_DATE')
 const rows=await db()`SELECT c.id,c.grade,c.section,a.status,COUNT(*)::int AS count FROM lesson_attendance a JOIN classes c ON c.id=a.class_id WHERE a.lesson_date=${date} GROUP BY c.id,a.status ORDER BY c.grade,c.section,a.status`
 return json({date,rows,unit:'Dars bo‘yicha qaydlar; bir o‘quvchi bir kunda bir necha darsda hisoblanadi.'})
}
