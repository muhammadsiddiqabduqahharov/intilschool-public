import type { TransactionSql } from "postgres"
import { z } from "zod"

import {
  bellScheduleEndsBeforeMidnight,
  REGULAR_BREAK_MINUTES,
  slotForGrade,
  withGeneratedSlots,
  type BellSchedule,
  type BellScheduleSettings,
} from "../../shared/bell-schedule"
import { invalidateCache } from "./response-cache"
import {
  assertLiveSession,
  audit,
  clientIp,
  db,
  failure,
  isUniqueViolation,
  json,
  requireSession,
  verifyCsrf,
} from "./server"

const profileSchema = z.object({
  key: z.enum(["JUNIOR", "SENIOR"]),
  grades: z.array(z.coerce.number().int().min(1).max(12)).min(1).max(12),
  bigBreakAfter: z.coerce.number().int().min(1).max(11),
  bigBreakMinutes: z.coerce.number().int().min(5).max(180),
})

const settingsSchema = z.object({
  firstLessonStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  lessonDurationMinutes: z.coerce.number().int().min(20).max(120),
  periodCount: z.coerce.number().int().min(1).max(12),
  periodDurations: z.array(z.coerce.number().int().min(20).max(120)).min(1).max(12),
  bigBreakEnabled: z.boolean().optional().default(true),
  secondShiftPeriodFrom: z.coerce.number().int().min(2).max(12).nullable().optional().default(null),
  secondShiftStart: z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal(""), z.null()]).optional().transform((v) => v || null),
  secondShiftGrades: z.array(z.coerce.number().int().min(1).max(12)).max(12).optional().default([]),
  profiles: z.array(profileSchema).length(2),
}).superRefine((value, context) => {
  if (value.periodDurations.length !== value.periodCount) {
    context.addIssue({ code: "custom", path: ["periodDurations"], message: "Har bir dars uchun davomiylik kiriting." })
  }
  const hasFrom = value.secondShiftPeriodFrom != null
  const hasStart = Boolean(value.secondShiftStart)
  if (hasFrom !== hasStart) {
    context.addIssue({ code: "custom", path: ["secondShiftStart"], message: "2-smena uchun boshlanish soati va vaqtini birga kiriting." })
  }
  if (value.secondShiftPeriodFrom != null && value.secondShiftPeriodFrom > value.periodCount) {
    context.addIssue({ code: "custom", path: ["secondShiftPeriodFrom"], message: "2-smena boshlanish soati jami darslar sonidan oshmasligi kerak." })
  }
  const junior = value.profiles.find((profile) => profile.key === "JUNIOR")
  const senior = value.profiles.find((profile) => profile.key === "SENIOR")
  if (!junior || !senior) {
    context.addIssue({ code: "custom", path: ["profiles"], message: "Ikkala sinf guruhi ham kiritilishi kerak." })
    return
  }
  if (value.bigBreakEnabled && (junior.bigBreakAfter >= value.periodCount || senior.bigBreakAfter >= value.periodCount)) {
    context.addIssue({ code: "custom", path: ["profiles"], message: "Katta tanaffus oxirgi darsdan oldin bo‘lishi kerak." })
  }
  const overlap = junior.grades.filter((grade) => senior.grades.includes(grade))
  if (overlap.length) context.addIssue({ code: "custom", path: ["profiles"], message: `Sinflar ikki guruhda takrorlangan: ${overlap.join(", ")}` })
})

type Sql = TransactionSql | ReturnType<typeof db>

function numbers(value: unknown) {
  return Array.isArray(value) ? value.map(Number) : []
}

function timeMinutes(value: unknown) {
  const [hours, minutes] = String(value).slice(0, 5).split(":").map(Number)
  return (hours * 60) + minutes
}

function entriesShareResource(left: Record<string, unknown>, right: Record<string, unknown>) {
  const leftTeachers = [left.teacher_id, left.co_teacher_id].filter(Boolean)
  const rightTeachers = [right.teacher_id, right.co_teacher_id].filter(Boolean)
  return left.class_id === right.class_id || leftTeachers.some((teacher) => rightTeachers.includes(teacher))
}

function mapSettings(row: Record<string, unknown>): BellScheduleSettings {
  const lessonDurationMinutes = Number(row.lesson_duration_minutes)
  const periodCount = Number(row.period_count)
  const durations = numbers(row.period_durations).slice(0, periodCount)
  while (durations.length < periodCount) durations.push(lessonDurationMinutes)
  return {
    firstLessonStart: String(row.first_lesson_start).slice(0, 5),
    lessonDurationMinutes,
    periodCount,
    periodDurations: durations,
    regularBreakMinutes: REGULAR_BREAK_MINUTES,
    bigBreakEnabled: row.big_break_enabled !== false,
    secondShiftPeriodFrom: row.second_shift_period_from != null ? Number(row.second_shift_period_from) : null,
    secondShiftStart: row.second_shift_start ? String(row.second_shift_start).slice(0, 5) : null,
    secondShiftGrades: numbers(row.second_shift_grades),
    profiles: [
      {
        key: "JUNIOR",
        name: "5–8-sinflar",
        grades: numbers(row.junior_grades),
        bigBreakAfter: Number(row.junior_big_break_after),
        bigBreakMinutes: Number(row.junior_big_break_minutes),
      },
      {
        key: "SENIOR",
        name: "9–11-sinflar",
        grades: numbers(row.senior_grades),
        bigBreakAfter: Number(row.senior_big_break_after),
        bigBreakMinutes: Number(row.senior_big_break_minutes),
      },
    ],
  }
}

export async function loadBellSchedule(sql: Sql = db()): Promise<BellSchedule> {
  const [row] = await sql`SELECT * FROM bell_schedule_settings WHERE singleton = TRUE`
  if (!row) throw new Error("BELL_SCHEDULE_MISSING")
  return withGeneratedSlots(mapSettings(row))
}

export async function resolvedLessonTime(sql: Sql, classId: string, timeSlotId: string) {
  const [reference] = await sql`
    SELECT cls.grade, slot.period_number
    FROM classes cls CROSS JOIN time_slots slot
    WHERE cls.id = ${classId} AND slot.id = ${timeSlotId}
  `
  if (!reference) return null
  const schedule = await loadBellSchedule(sql)
  const slot = slotForGrade(schedule, Number(reference.period_number), Number(reference.grade))
  return slot ? { ...slot, grade: Number(reference.grade) } : null
}

export async function bellSchedule(request: Request, context: unknown) {
  if (request.method === "GET") {
    const auth = await requireSession(request)
    if ("response" in auth) return auth.response
    return json(await loadBellSchedule())
  }

  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")

  let body: unknown
  try { body = await request.json() } catch { body = null }
  const parsed = settingsSchema.safeParse(body)
  if (!parsed.success) return failure(400, parsed.error.issues[0]?.message ?? "Qo‘ng‘iroqlar jadvalini tekshiring.", "VALIDATION_ERROR")

  const junior = parsed.data.profiles.find((profile) => profile.key === "JUNIOR")!
  const senior = parsed.data.profiles.find((profile) => profile.key === "SENIOR")!
  const secondShiftGrades = [...new Set(parsed.data.secondShiftGrades)].sort((a, b) => a - b)
  const nextSettings: BellScheduleSettings = {
    firstLessonStart: parsed.data.firstLessonStart,
    lessonDurationMinutes: parsed.data.lessonDurationMinutes,
    periodCount: parsed.data.periodCount,
    periodDurations: parsed.data.periodDurations,
    regularBreakMinutes: REGULAR_BREAK_MINUTES,
    bigBreakEnabled: parsed.data.bigBreakEnabled,
    secondShiftPeriodFrom: parsed.data.secondShiftPeriodFrom ?? null,
    secondShiftStart: parsed.data.secondShiftStart ?? null,
    secondShiftGrades,
    profiles: [
      { ...junior, name: "5–8-sinflar" },
      { ...senior, name: "9–11-sinflar" },
    ],
  }
  if (!bellScheduleEndsBeforeMidnight(nextSettings)) return failure(400, "1-smena 2-smena boshlanishidan oldin va barcha darslar bir kun ichida tugashi kerak.", "VALIDATION_ERROR")
  const nextSchedule = withGeneratedSlots(nextSettings)

  try {
    return await db().begin(async (transaction) => {
      await assertLiveSession(transaction, auth.session, ["ADMIN"])
      await transaction`SELECT pg_advisory_xact_lock(360003)`
      const before = await loadBellSchedule(transaction)
      const grades = (await transaction`SELECT DISTINCT grade FROM classes WHERE is_active ORDER BY grade`).map((row) => Number(row.grade))
      const uncovered = grades.filter((grade) => !nextSchedule.profiles.some((profile) => profile.grades.includes(grade)))
      if (uncovered.length) return failure(400, `Bu sinflar guruhga biriktirilmagan: ${uncovered.join(", ")}`, "GRADE_NOT_ASSIGNED")
      const [usage] = await transaction`
        SELECT COALESCE(MAX(slot.period_number), 0)::int AS max_period
        FROM timetable_entries entry JOIN time_slots slot ON slot.id = entry.time_slot_id
      `
      if (Number(usage.max_period) > nextSettings.periodCount) {
        return failure(409, `${usage.max_period}-soat jadvalda ishlatilgan. Avval shu darslarni ko‘chiring yoki darslar sonini kamaytirmang.`, "PERIOD_IN_USE")
      }
      const splitFrom = nextSettings.secondShiftPeriodFrom
      if (splitFrom && nextSettings.secondShiftStart && secondShiftGrades.length > 0) {
        const [wrongShift] = await transaction`
          SELECT cls.grade, slot.period_number
          FROM timetable_entries entry
          JOIN classes cls ON cls.id = entry.class_id
          JOIN time_slots slot ON slot.id = entry.time_slot_id
          WHERE (cls.grade = ANY(${secondShiftGrades}::smallint[]) AND slot.period_number < ${splitFrom})
             OR (NOT (cls.grade = ANY(${secondShiftGrades}::smallint[])) AND slot.period_number >= ${splitFrom})
          LIMIT 1
        `
        if (wrongShift) {
          return failure(409, `${wrongShift.grade}-sinfda ${wrongShift.period_number}-soatga qo‘yilgan dars tanlangan smena tartibiga mos emas.`, "SHIFT_MISMATCH")
        }
      }

      await transaction`
        UPDATE bell_schedule_settings SET
          first_lesson_start = ${nextSettings.firstLessonStart}::time,
          lesson_duration_minutes = ${nextSettings.lessonDurationMinutes},
          regular_break_minutes = ${REGULAR_BREAK_MINUTES},
          big_break_enabled = ${nextSettings.bigBreakEnabled !== false},
          period_count = ${nextSettings.periodCount},
          period_durations = ${nextSettings.periodDurations}::smallint[],
          second_shift_period_from = ${nextSettings.secondShiftPeriodFrom ?? null},
          second_shift_start = ${nextSettings.secondShiftStart ? `${nextSettings.secondShiftStart}:00` : null}::time,
          second_shift_grades = ${secondShiftGrades}::smallint[],
          junior_grades = ${junior.grades}::smallint[],
          junior_big_break_after = ${junior.bigBreakAfter},
          junior_big_break_minutes = ${junior.bigBreakMinutes},
          senior_grades = ${senior.grades}::smallint[],
          senior_big_break_after = ${senior.bigBreakAfter},
          senior_big_break_minutes = ${senior.bigBreakMinutes},
          updated_by = ${auth.session.user.id}, updated_at = NOW()
        WHERE singleton = TRUE
      `
      for (const slot of nextSchedule.profiles[0]?.slots ?? []) {
        await transaction`
          INSERT INTO time_slots (id, period_number, start_time, end_time)
          VALUES (gen_random_uuid(), ${slot.periodNumber}, ${slot.startTime}::time, ${slot.endTime}::time)
          ON CONFLICT (period_number) DO UPDATE SET start_time = EXCLUDED.start_time, end_time = EXCLUDED.end_time
        `
      }

      const entries = await transaction`
        SELECT entry.id, entry.weekday, entry.class_id, entry.teacher_id, entry.co_teacher_id,
               cls.grade, slot.period_number
        FROM timetable_entries entry
        JOIN classes cls ON cls.id = entry.class_id
        JOIN time_slots slot ON slot.id = entry.time_slot_id
        ORDER BY entry.weekday, slot.period_number, entry.id
      `
      const proposedEntries = entries.map((entry) => {
        const slot = slotForGrade(nextSchedule, Number(entry.period_number), Number(entry.grade))
        if (!slot) throw new Error("BELL_SLOT_MISSING")
        return {
          id: entry.id,
          weekday: entry.weekday,
          class_id: entry.class_id,
          teacher_id: entry.teacher_id,
          co_teacher_id: entry.co_teacher_id,
          start_time: slot.startTime,
          end_time: slot.endTime,
        }
      })
      for (let leftIndex = 0; leftIndex < proposedEntries.length; leftIndex += 1) {
        const left = proposedEntries[leftIndex]
        for (let rightIndex = leftIndex + 1; rightIndex < proposedEntries.length; rightIndex += 1) {
          const right = proposedEntries[rightIndex]
          if (left.weekday !== right.weekday || !entriesShareResource(left, right)) continue
          if (timeMinutes(left.start_time) < timeMinutes(right.end_time) && timeMinutes(left.end_time) > timeMinutes(right.start_time)) {
            throw new Error("TIMETABLE_CONFLICT")
          }
        }
      }

      // PostgreSQL's row trigger sees a half-updated timetable and can reject
      // a valid global shift. We already validated the complete proposed set;
      // DDL is transactional, so the trigger is restored even on rollback.
      await transaction.unsafe("DROP TRIGGER IF EXISTS check_timetable_teacher_availability ON timetable_entries")
      for (const entry of proposedEntries) {
        await transaction`UPDATE timetable_entries SET custom_start_time=${entry.start_time}::time, custom_end_time=${entry.end_time}::time, updated_at=NOW() WHERE id=${entry.id}`
      }
      await transaction.unsafe(`
        CREATE TRIGGER check_timetable_teacher_availability
        BEFORE INSERT OR UPDATE OF class_id, teacher_id, co_teacher_id, weekday, time_slot_id, custom_start_time, custom_end_time
        ON timetable_entries FOR EACH ROW
        EXECUTE FUNCTION ensure_timetable_teacher_availability()
      `)

      const [clubConflict] = await transaction`
        SELECT EXISTS (
          SELECT 1 FROM timetable_entries lesson
          JOIN club_schedule_entries club ON club.weekday = lesson.weekday AND club.is_active
          WHERE club.start_time < lesson.custom_end_time AND club.end_time > lesson.custom_start_time
            AND (club.class_id = lesson.class_id OR club.teacher_id = lesson.teacher_id OR club.teacher_id = lesson.co_teacher_id)
        ) AS conflict
      `
      if (clubConflict.conflict) throw new Error("CLUB_SCHEDULE_CONFLICT")

      await audit({
        actorId: auth.session.user.id,
        action: "BELL_SCHEDULE_UPDATED",
        targetType: "SCHOOL",
        ipAddress: clientIp(request, context),
        metadata: { before, after: nextSchedule },
      }, transaction)
      invalidateCache("public-timetable")
      invalidateCache("public-site")
      return json(nextSchedule)
    })
  } catch (error) {
    if (isUniqueViolation(error)) return failure(409, "Yangi vaqtlar sinf yoki o‘qituvchi jadvalida to‘qnashuv hosil qildi.", "TIMETABLE_CONFLICT")
    if ((error as Error).message === "TIMETABLE_CONFLICT") return failure(409, "Yangi vaqtlar sinf yoki o‘qituvchi jadvalida to‘qnashuv hosil qildi.", "TIMETABLE_CONFLICT")
    if ((error as Error).message === "CLUB_SCHEDULE_CONFLICT") return failure(409, "Yangi vaqtlar to‘garak jadvali bilan to‘qnashdi.", "CLUB_SCHEDULE_CONFLICT")
    throw error
  }
}
