import { assertLiveSession } from './server'
import { randomUUID } from "node:crypto"

import type { TransactionSql } from "postgres"
import { z } from "zod"

import { invalidateCache } from "./response-cache"
import { audit, clientIp, db, failure, isForeignKeyViolation, json, requireSession, verifyCsrf } from "./server"

const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/

const clubEntrySchema = z.object({
  name: z.string().trim().min(2).max(120),
  category: z.string().trim().max(80).default(""),
  classId: z.string().uuid().nullable().optional(),
  teacherId: z.string().uuid(),
  weekday: z.coerce.number().int().min(1).max(6),
  startTime: z.string().regex(timePattern),
  endTime: z.string().regex(timePattern),
  room: z.string().trim().max(40).default(""),
  description: z.string().trim().max(1000).default(""),
  isActive: z.boolean().default(true),
}).superRefine((value, context) => {
  if (toMinutes(value.endTime) <= toMinutes(value.startTime)) {
    context.addIssue({ code: "custom", message: "Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak.", path: ["endTime"] })
  }
})

function toMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number)
  return hours * 60 + minutes
}

async function parseBody(request: Request) {
  try { return await request.json() } catch { return null }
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
    name: String(row.name),
    category: String(row.category ?? ""),
    classId: row.class_id ? String(row.class_id) : null,
    className: row.grade ? `${row.grade}-${row.section}` : null,
    teacherId: String(row.teacher_id),
    teacherName: String(row.teacher_name),
    weekday: Number(row.weekday),
    startTime: String(row.start_time).slice(0, 5),
    endTime: String(row.end_time).slice(0, 5),
    room: String(row.room ?? ""),
    description: String(row.description ?? ""),
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const selectFields = `
  club.id, club.name, club.category, club.class_id, club.teacher_id, club.weekday,
  club.start_time, club.end_time, club.room, club.description, club.is_active,
  club.created_at, club.updated_at, teacher.full_name AS teacher_name,
  class_group.grade, class_group.section
`

export async function listClubSchedule(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const sql = db()
  const url = new URL(request.url)
  const requestedClassId = url.searchParams.get("classId") ?? ""
  if (requestedClassId && !z.string().uuid().safeParse(requestedClassId).success) {
    return failure(400, "Sinf identifikatori noto‘g‘ri.", "VALIDATION_ERROR")
  }
  if (auth.session.user.role === "STUDENT" && requestedClassId && requestedClassId !== auth.session.user.classId) {
    return failure(403, "Faqat o‘z sinfingiz to‘garaklarini ko‘rishingiz mumkin.", "FORBIDDEN")
  }

  const visibleClassId = auth.session.user.role === "STUDENT"
    ? (auth.session.user.classId ?? "")
    : requestedClassId
  const includeInactive = auth.session.user.role === "ADMIN" || auth.session.user.role === "STAFF"
  const rows = await sql.unsafe(`
    SELECT ${selectFields}
    FROM club_schedule_entries club
    JOIN users teacher ON teacher.id = club.teacher_id
    LEFT JOIN classes class_group ON class_group.id = club.class_id
    WHERE ($1::boolean OR club.is_active = TRUE)
      AND ($2::uuid IS NULL OR club.class_id IS NULL OR club.class_id = $2::uuid)
    ORDER BY club.weekday, club.start_time, club.name
  `, [includeInactive, visibleClassId || null])
  return json({ entries: rows.map(mapEntry) })
}

async function validateReferences(data: z.infer<typeof clubEntrySchema>, sql: TransactionSql | ReturnType<typeof db> = db()) {
  if (data.weekday === 6) {
    const [school] = await sql`SELECT saturday_lessons_enabled FROM schools LIMIT 1`
    if (!school?.saturday_lessons_enabled) return "Maktab sozlamalarida shanba kuni mashg‘ulot o‘chirilgan."
  }
  const [state] = await sql`
    SELECT
      (${data.classId ?? null}::uuid IS NULL OR EXISTS (SELECT 1 FROM classes WHERE id = ${data.classId ?? null} AND is_active = TRUE)) AS valid_class,
      EXISTS (SELECT 1 FROM users WHERE id = ${data.teacherId} AND role = 'TEACHER' AND status = 'ACTIVE') AS valid_teacher
  `
  if (!state.valid_class) return "Tanlangan sinf mavjud emas yoki nofaol."
  if (!state.valid_teacher) return "Tanlangan to‘garak rahbari mavjud emas yoki faol emas."
  return null
}

async function lockClubDay(transaction: TransactionSql, data: z.infer<typeof clubEntrySchema>) {
  await transaction`SELECT pg_advisory_xact_lock(360002)`
  const invalid = await validateReferences(data, transaction)
  if (invalid) throw new Error("STALE_SCHEDULE_REFERENCE")
  if (data.classId) {
    await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${`schedule:class:${data.classId}:${data.weekday}`}, 0))`
  }
  await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${`schedule:teacher:${data.teacherId}:${data.weekday}`}, 0))`
}

async function scheduleConflict(transaction: TransactionSql, data: z.infer<typeof clubEntrySchema>, ignoredId: string | null) {
  const [state] = await transaction`
    SELECT
      EXISTS (
        SELECT 1 FROM club_schedule_entries existing
        WHERE (${ignoredId}::uuid IS NULL OR existing.id <> ${ignoredId}::uuid)
          AND existing.is_active = TRUE
          AND existing.weekday = ${data.weekday}
          AND existing.start_time < ${data.endTime}::time
          AND existing.end_time > ${data.startTime}::time
          AND (existing.teacher_id = ${data.teacherId} OR (${data.classId ?? null}::uuid IS NOT NULL AND existing.class_id = ${data.classId ?? null}::uuid))
      ) AS club_conflict,
      EXISTS (
        SELECT 1
        FROM timetable_entries lesson
        JOIN time_slots slot ON slot.id = lesson.time_slot_id
        WHERE lesson.weekday = ${data.weekday}
          AND COALESCE(lesson.custom_start_time, slot.start_time) < ${data.endTime}::time
          AND COALESCE(lesson.custom_end_time, slot.end_time) > ${data.startTime}::time
          AND (
            lesson.teacher_id = ${data.teacherId}
            OR lesson.co_teacher_id = ${data.teacherId}
            OR (${data.classId ?? null}::uuid IS NOT NULL AND lesson.class_id = ${data.classId ?? null}::uuid)
          )
      ) AS lesson_conflict
  `
  return Boolean(state.club_conflict || state.lesson_conflict)
}

export async function createClubScheduleEntry(request: Request, context: unknown) {
  const auth = await mutationSession(request)
  if ("response" in auth) return auth.response
  const parsed = clubEntrySchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "To‘garak jadvali ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const referenceError = await validateReferences(parsed.data)
  if (referenceError) return failure(400, referenceError, "INVALID_REFERENCE")

  const id = randomUUID()
  try {
    await db().begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, undefined)
      await lockClubDay(transaction, parsed.data)
      if (parsed.data.isActive && await scheduleConflict(transaction, parsed.data, null)) {
        throw new Error("SCHEDULE_CONFLICT")
      }
      await transaction`
        INSERT INTO club_schedule_entries (
          id, name, category, class_id, teacher_id, weekday, start_time, end_time,
          room, description, is_active, created_by, updated_by
        ) VALUES (
          ${id}, ${parsed.data.name}, ${parsed.data.category}, ${parsed.data.classId ?? null},
          ${parsed.data.teacherId}, ${parsed.data.weekday}, ${parsed.data.startTime}, ${parsed.data.endTime},
          ${parsed.data.room}, ${parsed.data.description}, ${parsed.data.isActive},
          ${auth.session.user.id}, ${auth.session.user.id}
        )
      `
    await audit({ actorId: auth.session.user.id, action: "CLUB_SCHEDULE_CREATED", targetType: "CLUB_SCHEDULE", targetId: id, ipAddress: clientIp(request, context) }, transaction)
    })
  } catch (error) {
    if ((error as Error).message === "STALE_SCHEDULE_REFERENCE") return failure(409, "Sinf yoki ustoz ma’lumotlari o‘zgardi. Jadvalni yangilang.", "INVALID_REFERENCE")
    if ((error as Error).message === "SCHEDULE_CONFLICT") {
      return failure(409, "Bu vaqtda tanlangan sinf yoki ustozning boshqa darsi/to‘garagi bor.", "SCHEDULE_CONFLICT")
    }
    if (isForeignKeyViolation(error)) return failure(400, "Tanlangan ma’lumotlardan biri topilmadi.", "INVALID_REFERENCE")
    throw error
  }
  
  invalidateCache("public-clubs")
  invalidateCache("public-site")
  return json({ id }, { status: 201 })
}

export async function updateClubScheduleEntry(request: Request, context: unknown, entryId: string) {
  const auth = await mutationSession(request)
  if ("response" in auth) return auth.response
  const parsed = clubEntrySchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "To‘garak jadvali ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const referenceError = await validateReferences(parsed.data)
  if (referenceError) return failure(400, referenceError, "INVALID_REFERENCE")

  try {
    let updated = false
    await db().begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, undefined)
      await lockClubDay(transaction, parsed.data)
      if (parsed.data.isActive && await scheduleConflict(transaction, parsed.data, entryId)) {
        throw new Error("SCHEDULE_CONFLICT")
      }
      const rows = await transaction`
        UPDATE club_schedule_entries SET
          name = ${parsed.data.name}, category = ${parsed.data.category}, class_id = ${parsed.data.classId ?? null},
          teacher_id = ${parsed.data.teacherId}, weekday = ${parsed.data.weekday},
          start_time = ${parsed.data.startTime}, end_time = ${parsed.data.endTime}, room = ${parsed.data.room},
          description = ${parsed.data.description}, is_active = ${parsed.data.isActive},
          updated_by = ${auth.session.user.id}, updated_at = NOW()
        WHERE id = ${entryId}
        RETURNING id
      `
      updated = rows.length > 0
    await audit({ actorId: auth.session.user.id, action: "CLUB_SCHEDULE_UPDATED", targetType: "CLUB_SCHEDULE", targetId: entryId, ipAddress: clientIp(request, context) }, transaction)
    })
    if (!updated) return failure(404, "To‘garak topilmadi.", "NOT_FOUND")
  } catch (error) {
    if ((error as Error).message === "STALE_SCHEDULE_REFERENCE") return failure(409, "Sinf yoki ustoz ma’lumotlari o‘zgardi. Jadvalni yangilang.", "INVALID_REFERENCE")
    if ((error as Error).message === "SCHEDULE_CONFLICT") {
      return failure(409, "Bu vaqtda tanlangan sinf yoki ustozning boshqa darsi/to‘garagi bor.", "SCHEDULE_CONFLICT")
    }
    if (isForeignKeyViolation(error)) return failure(400, "Tanlangan ma’lumotlardan biri topilmadi.", "INVALID_REFERENCE")
    throw error
  }
  
  invalidateCache("public-clubs")
  invalidateCache("public-site")
  return json({ message: "To‘garak jadvali yangilandi." })
}

export async function deleteClubScheduleEntry(request: Request, context: unknown, entryId: string) {
  const auth = await mutationSession(request)
  if ("response" in auth) return auth.response
  const rows = await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`DELETE FROM club_schedule_entries WHERE id = ${entryId} RETURNING id`
    if (result.count) await audit({ actorId: auth.session.user.id, action: "CLUB_SCHEDULE_DELETED", targetType: "CLUB_SCHEDULE", targetId: entryId, ipAddress: clientIp(request, context) }, tx)
    return result
  })
  if (rows.length === 0) return failure(404, "To‘garak topilmadi.", "NOT_FOUND")
  
  invalidateCache("public-clubs")
  invalidateCache("public-site")
  return json({ message: "To‘garak jadvaldan o‘chirildi." })
}
