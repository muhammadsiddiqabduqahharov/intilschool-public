import { hasTwoShifts } from "../../shared/bell-schedule"
import { assertLiveSession } from './server'
import { randomUUID } from "node:crypto"

import type { TransactionSql } from "postgres"
import { z } from "zod"
import { resolvedLessonTime } from "./bell-schedule-handlers"
import { invalidateCache } from "./response-cache"

import {
  audit,
  clientIp,
  db,
  failure,
  isForeignKeyViolation,
  isUniqueViolation,
  json,
  requireSession,
  verifyCsrf,
} from "./server"

const entrySchema = z.object({
  classId: z.string().uuid(),
  subjectId: z.string().uuid(),
  teacherId: z.string().uuid(),
  coTeacherId: z.preprocess((value) => value === "" ? null : value, z.string().uuid().nullable().optional()),
  weekday: z.coerce.number().int().min(1).max(6),
  timeSlotId: z.string().uuid(),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  room: z.string().trim().max(40).default(""),
})

async function parseBody(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

async function mutationSession(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF"])
  if ("response" in auth) return auth
  if (!verifyCsrf(request, auth.session)) {
    return { response: failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF") } as const
  }
  return auth
}

function mapEntry(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    classId: String(row.class_id),
    className: `${row.grade}-${row.section}`,
    track: String(row.track),
    subjectId: String(row.subject_id),
    subjectName: String(row.subject_name),
    subjectColor: String(row.subject_color),
    teacherId: String(row.teacher_id),
    teacherName: String(row.teacher_name),
    coTeacherId: row.co_teacher_id ? String(row.co_teacher_id) : null,
    coTeacherName: row.co_teacher_name ? String(row.co_teacher_name) : null,
    weekday: Number(row.weekday),
    timeSlotId: String(row.time_slot_id),
    periodNumber: Number(row.period_number),
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    room: String(row.room),
  }
}

async function lockScheduleDay(transaction: TransactionSql, data: z.infer<typeof entrySchema>) {
  await transaction`SELECT pg_advisory_xact_lock(360002)`
  const invalid = await validateReferences(data, transaction)
  if (invalid) throw new Error("STALE_SCHEDULE_REFERENCE")
  const teacherIds = [...new Set([data.teacherId, data.coTeacherId].filter((value): value is string => Boolean(value)))].sort()
  await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${`schedule:class:${data.classId}:${data.weekday}`}, 0))`
  for (const teacherId of teacherIds) {
    // The trigger validates all primary/co-teacher combinations. This lock also
    // serializes concurrent writes for the same teacher slot so two requests
    // cannot both pass the trigger snapshot before either one commits.
    const lockKey = `schedule:teacher:${teacherId}:${data.weekday}`
    await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`
  }
}

async function conflictsWithClub(transaction: TransactionSql, data: z.infer<typeof entrySchema>, startTime: string, endTime: string) {
  const teacherIds = [data.teacherId, data.coTeacherId].filter((value): value is string => Boolean(value))
  const [state] = await transaction`
    SELECT EXISTS (
      SELECT 1 FROM club_schedule_entries club
      WHERE club.is_active = TRUE
        AND club.weekday = ${data.weekday}
        AND club.start_time < ${endTime}::time
        AND club.end_time > ${startTime}::time
        AND (club.class_id = ${data.classId} OR club.teacher_id = ANY(${teacherIds}::uuid[]))
    ) AS conflict
  `
  return Boolean(state.conflict)
}

const selectFields = `
  te.id, te.class_id, te.subject_id, te.teacher_id, te.co_teacher_id, te.weekday, te.time_slot_id, te.room,
  c.grade, c.section, c.track,
  s.name AS subject_name, s.color AS subject_color,
  u.full_name AS teacher_name, co.full_name AS co_teacher_name,
  ts.period_number,
  COALESCE(te.custom_start_time, ts.start_time) AS start_time,
  COALESCE(te.custom_end_time, ts.end_time) AS end_time
`

export async function listTimetable(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const sql = db()
  const url = new URL(request.url)
  const requestedClassId = url.searchParams.get("classId") ?? ""
  const weekdayValue = url.searchParams.get("weekday")
  const weekday = weekdayValue === null ? 0 : Number(weekdayValue)
  if (requestedClassId && !z.string().uuid().safeParse(requestedClassId).success) {
    return failure(400, "Sinf identifikatori noto‘g‘ri.", "VALIDATION_ERROR")
  }
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
    return failure(400, "Hafta kuni noto‘g‘ri.", "VALIDATION_ERROR")
  }

  // A teacher sees their own lessons only — every class they teach in one
  // week, never the rest of a class’s timetable or another teacher’s lessons.
  if (auth.session.user.role === "TEACHER") {
    const own = await sql.unsafe(`
      SELECT ${selectFields}
      FROM timetable_entries te
      JOIN classes c ON c.id = te.class_id
      JOIN subjects s ON s.id = te.subject_id
      JOIN users u ON u.id = te.teacher_id
      LEFT JOIN users co ON co.id = te.co_teacher_id
      JOIN time_slots ts ON ts.id = te.time_slot_id
      WHERE c.is_active = TRUE
        AND (te.teacher_id = $1 OR te.co_teacher_id = $1)
        AND ($2::int = 0 OR te.weekday = $2)
      ORDER BY te.weekday, ts.period_number, c.grade, c.section
    `, [auth.session.user.id, weekday])
    return json({ classId: null, entries: own.map(mapEntry) })
  }

  const preferredClassId = requestedClassId || auth.session.user.classId || ""
  const selectedClasses = preferredClassId
    ? await sql`SELECT id FROM classes WHERE id = ${preferredClassId} AND is_active = TRUE LIMIT 1`
    : await sql`SELECT id FROM classes WHERE is_active = TRUE ORDER BY grade, section LIMIT 1`
  const [selectedClass] = selectedClasses
  if (!selectedClass) return failure(404, "Faol sinf topilmadi.", "CLASS_NOT_FOUND")

  const selectedClassId = String(selectedClass.id)
  if (auth.session.user.role === "STUDENT" && selectedClassId !== auth.session.user.classId) {
    return failure(403, "Faqat o‘z sinfingiz jadvalini ko‘rishingiz mumkin.", "FORBIDDEN")
  }
  const rows = await sql.unsafe(`
    SELECT ${selectFields}
    FROM timetable_entries te
    JOIN classes c ON c.id = te.class_id
    JOIN subjects s ON s.id = te.subject_id
    JOIN users u ON u.id = te.teacher_id
    LEFT JOIN users co ON co.id = te.co_teacher_id
    JOIN time_slots ts ON ts.id = te.time_slot_id
    WHERE te.class_id = $1
      AND ($2::int = 0 OR te.weekday = $2)
    ORDER BY te.weekday, ts.period_number
  `, [selectedClassId, weekday])
  return json({ classId: selectedClassId, entries: rows.map(mapEntry) })
}

async function validateReferences(data: z.infer<typeof entrySchema>, sql: TransactionSql | ReturnType<typeof db> = db()) {
  if (data.coTeacherId && data.coTeacherId === data.teacherId) return "Ikkinchi o‘qituvchi birinchi o‘qituvchidan boshqa bo‘lishi kerak."
  if (data.weekday === 6) {
    const [school] = await sql`SELECT saturday_lessons_enabled FROM schools LIMIT 1`
    if (!school?.saturday_lessons_enabled) return "Maktab sozlamalarida shanba kuni dars o‘chirilgan."
  }
  const [state] = await sql`
    SELECT
      EXISTS (SELECT 1 FROM classes WHERE id = ${data.classId} AND is_active = TRUE) AS valid_class,
      (SELECT grade FROM classes WHERE id = ${data.classId} AND is_active = TRUE LIMIT 1) AS class_grade,
      EXISTS (SELECT 1 FROM subjects WHERE id = ${data.subjectId} AND is_active = TRUE) AS valid_subject,
      EXISTS (SELECT 1 FROM users WHERE id = ${data.teacherId} AND (role = 'TEACHER' OR (role = 'STAFF' AND EXISTS (SELECT 1 FROM teacher_subjects ts WHERE ts.teacher_id = users.id))) AND status = 'ACTIVE' AND archived_at IS NULL) AS valid_teacher,
      (${data.coTeacherId ?? null}::uuid IS NULL OR EXISTS (SELECT 1 FROM users WHERE id = ${data.coTeacherId ?? null} AND (role = 'TEACHER' OR (role = 'STAFF' AND EXISTS (SELECT 1 FROM teacher_subjects ts WHERE ts.teacher_id = users.id))) AND status = 'ACTIVE' AND archived_at IS NULL)) AS valid_co_teacher,
      EXISTS (SELECT 1 FROM time_slots, bell_schedule_settings WHERE id = ${data.timeSlotId} AND period_number BETWEEN 1 AND period_count) AS valid_slot,
      (SELECT period_number FROM time_slots WHERE id = ${data.timeSlotId} LIMIT 1) AS slot_period,
      (SELECT period_count FROM bell_schedule_settings WHERE singleton = TRUE LIMIT 1) AS period_count,
      (SELECT second_shift_period_from FROM bell_schedule_settings WHERE singleton = TRUE LIMIT 1) AS second_shift_period_from,
      (SELECT second_shift_start FROM bell_schedule_settings WHERE singleton = TRUE LIMIT 1) AS second_shift_start,
      (SELECT second_shift_grades FROM bell_schedule_settings WHERE singleton = TRUE LIMIT 1) AS second_shift_grades,
      EXISTS (SELECT 1 FROM teacher_subjects WHERE teacher_id = ${data.teacherId} AND subject_id = ${data.subjectId}) AS assigned_subject,
      (${data.coTeacherId ?? null}::uuid IS NULL OR EXISTS (SELECT 1 FROM teacher_subjects WHERE teacher_id = ${data.coTeacherId ?? null} AND subject_id = ${data.subjectId})) AS co_assigned_subject
  `
  if (!state.valid_class || !state.valid_subject || !state.valid_teacher || !state.valid_co_teacher || !state.valid_slot) {
    return "Tanlangan sinf, fan, o‘qituvchi yoki vaqt mavjud emas."
  }
  const shiftGrades = Array.isArray(state.second_shift_grades) ? state.second_shift_grades.map(Number) : []
  const splitFrom = state.second_shift_period_from != null ? Number(state.second_shift_period_from) : null
  if (
    hasTwoShifts({
      periodCount: Number(state.period_count ?? 8),
      secondShiftPeriodFrom: splitFrom,
      secondShiftStart: state.second_shift_start ? String(state.second_shift_start).slice(0, 5) : null,
    })
    && shiftGrades.length > 0
    && splitFrom != null
  ) {
    const classGrade = Number(state.class_grade)
    const slotPeriod = Number(state.slot_period)
    const inSecondShift = shiftGrades.includes(classGrade)
    if (inSecondShift && slotPeriod < splitFrom) {
      return `${classGrade}-sinflar 2-smenada o‘qiydi — darsni ${splitFrom}-soatdan keyingi vaqtga qo‘ying.`
    }
    if (!inSecondShift && slotPeriod >= splitFrom) {
      return `${classGrade}-sinflar 1-smenada o‘qiydi — darsni 1-smena (${splitFrom - 1}-soatgacha) vaqtiga qo‘ying.`
    }
  }
  if (!state.assigned_subject) return "Bu fan tanlangan o‘qituvchiga biriktirilmagan."
  if (!state.co_assigned_subject) return "Ikkinchi o‘qituvchiga ham shu fan biriktirilgan bo‘lishi kerak."
  return null
}

export async function createTimetableEntry(request: Request, context: unknown) {
  const auth = await mutationSession(request)
  if ("response" in auth) return auth.response
  const parsed = entrySchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Dars ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const referenceError = await validateReferences(parsed.data)
  if (referenceError) return failure(400, referenceError, "INVALID_REFERENCE")

  const id = randomUUID()
  const sql = db()
  try {
    await sql.begin(async (transaction) => {
      await assertLiveSession(transaction, auth.session, ["ADMIN","STAFF"])
      await lockScheduleDay(transaction, parsed.data)
      const resolved = await resolvedLessonTime(transaction, parsed.data.classId, parsed.data.timeSlotId)
      if (!resolved) throw new Error("STALE_SCHEDULE_REFERENCE")
      if (await conflictsWithClub(transaction, parsed.data, resolved.startTime, resolved.endTime)) throw new Error("CLUB_SCHEDULE_CONFLICT")
      await transaction`
        INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, co_teacher_id, weekday, time_slot_id, custom_start_time, custom_end_time, room, updated_by)
        VALUES (${id}, ${parsed.data.classId}, ${parsed.data.subjectId}, ${parsed.data.teacherId}, ${parsed.data.coTeacherId ?? null}, ${parsed.data.weekday}, ${parsed.data.timeSlotId}, ${resolved.startTime}, ${resolved.endTime}, ${parsed.data.room}, ${auth.session.user.id})
      `
      await audit({actorId:auth.session.user.id,action:"TIMETABLE_CREATED",targetType:"TIMETABLE",targetId:id,ipAddress:clientIp(request,context)},transaction)
    })
  } catch (error) {
    if ((error as Error).message === "STALE_SCHEDULE_REFERENCE") return failure(409, "Sinf, fan yoki ustoz ma’lumotlari o‘zgardi. Jadvalni yangilang.", "INVALID_REFERENCE")
    if ((error as Error).message === "CLUB_SCHEDULE_CONFLICT") return failure(409, "Bu vaqtda sinf yoki o‘qituvchining to‘garak mashg‘uloti bor.", "TIMETABLE_CONFLICT")
    if (isUniqueViolation(error)) return failure(409, "Bu vaqtda sinf yoki o‘qituvchining boshqa darsi bor.", "TIMETABLE_CONFLICT")
    if (isForeignKeyViolation(error)) return failure(400, "Tanlangan ma’lumotlardan biri topilmadi.", "INVALID_REFERENCE")
    throw error
  }

  invalidateCache("public-timetable")
  invalidateCache("public-site")
  return json({ id }, { status: 201 })
}

export async function updateTimetableEntry(request: Request, context: unknown, entryId: string) {
  const auth = await mutationSession(request)
  if ("response" in auth) return auth.response
  const parsed = entrySchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Dars ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const referenceError = await validateReferences(parsed.data)
  if (referenceError) return failure(400, referenceError, "INVALID_REFERENCE")
  const sql = db()
  try {
    let updated = false
    await sql.begin(async (transaction) => {
      await assertLiveSession(transaction, auth.session, ["ADMIN","STAFF"])
      await lockScheduleDay(transaction, parsed.data)
      const resolved = await resolvedLessonTime(transaction, parsed.data.classId, parsed.data.timeSlotId)
      if (!resolved) throw new Error("STALE_SCHEDULE_REFERENCE")
      if (await conflictsWithClub(transaction, parsed.data, resolved.startTime, resolved.endTime)) throw new Error("CLUB_SCHEDULE_CONFLICT")
      const rows = await transaction`
        UPDATE timetable_entries SET
          class_id = ${parsed.data.classId}, subject_id = ${parsed.data.subjectId}, teacher_id = ${parsed.data.teacherId}, co_teacher_id = ${parsed.data.coTeacherId ?? null},
          weekday = ${parsed.data.weekday}, time_slot_id = ${parsed.data.timeSlotId}, custom_start_time = ${resolved.startTime}, custom_end_time = ${resolved.endTime}, room = ${parsed.data.room},
          updated_by = ${auth.session.user.id}, updated_at = NOW()
        WHERE id = ${entryId}
        RETURNING id
      `
      updated = rows.length > 0
      if(updated)await audit({actorId:auth.session.user.id,action:"TIMETABLE_UPDATED",targetType:"TIMETABLE",targetId:entryId,ipAddress:clientIp(request,context)},transaction)
    })
    if (!updated) return failure(404, "Dars topilmadi.", "NOT_FOUND")
  } catch (error) {
    if ((error as Error).message === "STALE_SCHEDULE_REFERENCE") return failure(409, "Sinf, fan yoki ustoz ma’lumotlari o‘zgardi. Jadvalni yangilang.", "INVALID_REFERENCE")
    if ((error as Error).message === "CLUB_SCHEDULE_CONFLICT") return failure(409, "Bu vaqtda sinf yoki o‘qituvchining to‘garak mashg‘uloti bor.", "TIMETABLE_CONFLICT")
    if (isUniqueViolation(error)) return failure(409, "Bu vaqtda sinf yoki o‘qituvchining boshqa darsi bor.", "TIMETABLE_CONFLICT")
    throw error
  }

  invalidateCache("public-timetable")
  invalidateCache("public-site")
  return json({ message: "Dars yangilandi." })
}

export async function deleteTimetableEntry(request: Request, context: unknown, entryId: string) {
  const auth = await mutationSession(request)
  if ("response" in auth) return auth.response
  try {
    return await db().begin(async tx => {
      await assertLiveSession(tx, auth.session, ['ADMIN','STAFF'])
      const rows=await tx`DELETE FROM timetable_entries WHERE id=${entryId} RETURNING id`
      if(!rows.length)return failure(404,'Dars topilmadi.','NOT_FOUND')
      await audit({actorId:auth.session.user.id,action:'TIMETABLE_DELETED',targetType:'TIMETABLE',targetId:entryId,ipAddress:clientIp(request,context)},tx)
      invalidateCache("public-timetable")
      invalidateCache("public-site")
      return json({message:'Dars jadvaldan o‘chirildi.'})
    })
  } catch(error) {
    if(isForeignKeyViolation(error))return failure(409,'Bu darsning davomati yoki o‘rinbosarlik tarixi bor. Darsni tahrirlang; tarixni o‘chirish mumkin emas.','LESSON_HAS_HISTORY')
    throw error
  }
}
