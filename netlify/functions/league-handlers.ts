import { MANUAL_REWARD_KINDS, shorthandSubject, awardIdentity } from '../../shared/award-policy'
import { recountAttendance } from './attendance-summary'
import { daysInMonth } from '../../shared/school-date'
import { AccessError, assertLiveSession } from './server'
import { createHash, randomUUID } from "node:crypto"

import { z } from "zod"
import { schoolDate, schoolMonth, schoolYearStart, academicPeriod, dateOnly } from "../../shared/school-date"

import { canViewPersonalResults } from "./privacy-policy"
import { MIN_REASON_LENGTH } from "../../shared/skills"
import { revokeXpEntry } from "./xp-ledger"
import { cached, invalidateLeagueCache } from "./response-cache"
import { csvResponse, jsonDownloadResponse } from "./export-utils"
import { certificateSelect, certificatesReady, mapCertificate, mentionsCertificate } from "./certificate-handlers"
import { deleteStoredImage, persistDataImage, publicMediaPath } from "./media-handlers"
import { audit, clientIp, db, failure, isUniqueViolation, json, requireSession, verifyCsrf, type Role } from "./server"

const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const yearSchema = z.string().regex(/^\d{4}$/).refine((value) => Number(value) >= 2020 && Number(value) <= 2100)
const achievementSchema = z.object({
  requestId: z.string().uuid(),
  userId: z.string().uuid().optional(),
  studentId: z.string().uuid().optional(),
  awardMode: z.enum(["PRESET", "MANUAL"]).default("PRESET"),
  rewardKind: z.enum(MANUAL_REWARD_KINDS).optional(),
  ruleId: z.string().uuid().nullable().optional(),
  xp: z.coerce.number().int().min(1).max(1000).nullable().optional(),
  subjectId: z.string().uuid().nullable().optional(),
  teacherIds: z.array(z.string().uuid()).min(1).max(2).optional(),
  title: z.string().trim().min(2).max(160),
  details: z.string().trim().min(3).max(1000),
  achievementDate: z.string().date(),
  evidenceReference: z.string().trim().max(500).nullable().optional(),
  imageUrl: z.string().trim().max(1_800_000).refine(
    (value) => value === "" || /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value),
    "Yutuq rasmi formati noto‘g‘ri.",
  ).default(""),
}).superRefine((value, context) => {
  if (!value.userId && !value.studentId) context.addIssue({ code: "custom", path: ["userId"], message: "Foydalanuvchi tanlanmagan." })
  if (value.awardMode === "PRESET" && !value.ruleId) context.addIssue({ code: "custom", path: ["ruleId"], message: "XP qoidasi tanlanmagan." })
  if (value.awardMode === "MANUAL" && value.xp == null) context.addIssue({ code: "custom", path: ["xp"], message: "XP miqdori kiritilmagan." })
  if (value.achievementDate > schoolDate()) context.addIssue({ code: "custom", path: ["achievementDate"], message: "Kelajak sanasiga XP berib bo‘lmaydi." })
})
const teacherChoiceSchema = z.object({ studentId: z.string().uuid(), teacherId: z.string().uuid().optional(), monthKey: monthSchema.refine(value => value <= schoolMonth(), 'Kelajak oyiga tanlov berib bo‘lmaydi.') })
const summarySchema = z.object({
  studentId: z.string().uuid(), monthKey: monthSchema,
  unexcusedAbsences: z.coerce.number().int().min(0).max(31),
  presentDays: z.coerce.number().int().min(0).max(31),
  booksRead: z.coerce.number().int().min(0).max(100),
  // FALSE hands the month back to the automatic per-lesson recount.
  manualOverride: z.boolean().default(true),
}).superRefine((value, context) => {
  if (value.presentDays + value.unexcusedAbsences > daysInMonth(value.monthKey)) context.addIssue({ code: "custom", path: ["presentDays"], message: "Davomat kunlari tanlangan oydagi kunlar sonidan oshmasligi kerak." })
})
const subjectMonthSchema = z.object({
  monthKey: monthSchema, subjectId: z.string().uuid(),
  previousWinner: z.object({
    studentId: z.string().uuid(),
    nominationName: z.string().trim().min(2).max(120),
    notes: z.string().trim().max(1000).default(""),
  }).nullable().optional(),
})
const profileSchema = z.object({
  studentId: z.string().uuid().optional(), bio: z.string().trim().max(1000), futureGoal: z.string().trim().max(500), publicProfileEnabled: z.boolean(),
})

async function body(request: Request) {
  try { return await request.json() } catch { return null }
}

async function mutationSession(request: Request, roles?: Role[]) {
  const auth = await requireSession(request, roles)
  if ("response" in auth) return auth
  if (!verifyCsrf(request, auth.session)) return { response: failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF") } as const
  return auth
}

function monthFrom(request: Request) {
  const proposed = new URL(request.url).searchParams.get("month") ?? schoolMonth()
  return monthSchema.safeParse(proposed)
}

/**
 * Management sees the working row (student code, attendance, library, manual
 * flag). Teachers and students see the public ranking only: name, class, XP
 * and achievement counts — never another pupil's absences or ID code.
 */
function mapLeaderboard(rows: Record<string, unknown>[], detailed: boolean) {
  const full = mapFullLeaderboard(rows)
  if (detailed) return full
  return full.map(({ rank, studentId, fullName, className, totalXp, teacherChoices, achievementCount }) => ({
    rank, studentId, fullName, className, totalXp, teacherChoices, achievementCount,
  }))
}

function mapFullLeaderboard(rows: Record<string, unknown>[]) {
  let currentRank = 0
  return rows.map((row) => {
    const totalXp = Number(row.total_xp)
    let rank = 0
    if (totalXp > 0) {
      currentRank += 1
      rank = currentRank
    }
    return {
      rank,
      studentId: String(row.id),
      fullName: String(row.full_name),
      studentCode: String(row.student_code),
      className: `${row.grade}-${row.section}`,
      totalXp,
      highestPriority: Number(row.highest_priority),
      presentDays: Number(row.present_days),
      unexcusedAbsences: Number(row.unexcused_absences),
      booksRead: Number(row.books_read),
      attendanceManual: row.attendance_manual === true,
      teacherChoices: Number(row.teacher_choices),
      achievementCount: Number(row.achievement_count),
    }
  })
}



function adjacentMonth(monthKey: string, offset: number) {
  const [year, month] = monthKey.split("-").map(Number)
  const date = new Date(Date.UTC(year, month - 1 + offset, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`
}

function mapSubjectMonth(row: Record<string, unknown> | undefined, monthKey: string) {
  if (!row) return null
  return {
    monthKey,
    subjectId: String(row.subject_id),
    subjectName: String(row.subject_name),
    subjectColor: String(row.subject_color),
    nominationName: String(row.nomination_name),
    notes: String(row.notes),
    winnerStudentId: row.winner_student_id ? String(row.winner_student_id) : null,
    winnerName: row.winner_name ? String(row.winner_name) : null,
    winnerClassName: row.winner_grade ? `${row.winner_grade}-${row.winner_section}` : null,
  }
}

export async function leagueOverview(request: Request) {
  // Everyone may read the student league; management & coordinator see detailed metrics.
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR", "TEACHER", "STUDENT"])
  if ("response" in auth) return auth.response
  const parsedMonth = monthFrom(request)
  if (!parsedMonth.success) return failure(400, "Oy formati YYYY-MM bo‘lishi kerak.", "VALIDATION_ERROR")
  const month = parsedMonth.data
  const detailed = auth.session.user.role === "ADMIN" || auth.session.user.role === "STAFF" || auth.session.user.role === "COORDINATOR"
  // Students and teachers — most of the traffic — share one ranking per month for
  // 30 seconds; management always reads live data, so an award shows at once.
  const overview = detailed ? await computeLeague(month, true) : await cached(`league:${month}`, 30_000, () => computeLeague(month, false))
  return json(overview)
}

export async function computeLeague(
  month: string,
  detailed: boolean,
  options: { includePrevious?: boolean; includeRules?: boolean } = {},
) {
  const { includePrevious = true, includeRules = true } = options
  const period = academicPeriod(month)
  const year = period.year
  const previousMonth = adjacentMonth(month, -1)
  const sql = db()
  const [leaderboard, previousLeaderboard, yearlyLeaderboard, subjectMonth, previousSubjectMonth, rules] = await Promise.all([
    sql`
      SELECT u.id, u.full_name, u.student_code, c.grade, c.section,
        COALESCE(SUM(a.xp) FILTER (WHERE a.status = 'APPROVED'), 0)::int AS total_xp,
        COALESCE(MAX(r.priority) FILTER (WHERE a.status = 'APPROVED'), 0)::int AS highest_priority,
        COALESCE(at.present_days, 0)::int AS present_days,
        COALESCE(at.unexcused_absences, 0)::int AS unexcused_absences,
        COALESCE(lib.books_read, 0)::int AS books_read,
        COALESCE(at.manual_override, FALSE) AS attendance_manual,
        COUNT(a.id) FILTER (WHERE r.category = 'TEACHER_CHOICE' AND a.status = 'APPROVED')::int AS teacher_choices,
        COUNT(a.id) FILTER (WHERE a.status = 'APPROVED')::int AS achievement_count
      FROM users u
      JOIN classes c ON c.id = COALESCE((SELECT h.class_id FROM class_enrollment_history h WHERE h.student_id=u.id AND h.academic_year=${`${academicPeriod(month).year}–${Number(academicPeriod(month).year)+1}`} LIMIT 1),u.class_id)
      LEFT JOIN student_achievements a ON a.student_id = u.id AND a.month_key = ${month}
      LEFT JOIN xp_rules r ON r.id = a.rule_id
      LEFT JOIN attendance_summaries at ON at.student_id = u.id AND at.month_key = ${month}
      LEFT JOIN library_summaries lib ON lib.student_id = u.id AND lib.month_key = ${month}
      WHERE u.role = 'STUDENT' AND (EXISTS(SELECT 1 FROM class_enrollment_history h WHERE h.student_id=u.id AND h.academic_year=${`${academicPeriod(month).year}–${Number(academicPeriod(month).year)+1}`}) OR (u.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM academic_rollovers ar WHERE ar.source_year=${`${academicPeriod(month).year}–${Number(academicPeriod(month).year)+1}`}))) AND c.grade BETWEEN 5 AND 11
      GROUP BY u.id, c.grade, c.section, at.present_days, at.unexcused_absences, at.manual_override, lib.books_read
      ORDER BY total_xp DESC, highest_priority DESC, achievement_count DESC, teacher_choices DESC, unexcused_absences ASC, books_read DESC, u.full_name ASC
      LIMIT 1000
    `,
    includePrevious
      ? sql`
      SELECT u.id, u.full_name, u.student_code, c.grade, c.section,
        COALESCE(SUM(a.xp) FILTER (WHERE a.status = 'APPROVED'), 0)::int AS total_xp,
        COALESCE(MAX(r.priority) FILTER (WHERE a.status = 'APPROVED'), 0)::int AS highest_priority,
        COALESCE(at.present_days, 0)::int AS present_days,
        COALESCE(at.unexcused_absences, 0)::int AS unexcused_absences,
        COALESCE(lib.books_read, 0)::int AS books_read,
        COALESCE(at.manual_override, FALSE) AS attendance_manual,
        COUNT(a.id) FILTER (WHERE r.category = 'TEACHER_CHOICE' AND a.status = 'APPROVED')::int AS teacher_choices,
        COUNT(a.id) FILTER (WHERE a.status = 'APPROVED')::int AS achievement_count
      FROM users u
      JOIN classes c ON c.id = COALESCE((SELECT h.class_id FROM class_enrollment_history h WHERE h.student_id=u.id AND h.academic_year=${`${academicPeriod(previousMonth).year}–${Number(academicPeriod(previousMonth).year)+1}`} LIMIT 1),u.class_id)
      LEFT JOIN student_achievements a ON a.student_id = u.id AND a.month_key = ${previousMonth}
      LEFT JOIN xp_rules r ON r.id = a.rule_id
      LEFT JOIN attendance_summaries at ON at.student_id = u.id AND at.month_key = ${previousMonth}
      LEFT JOIN library_summaries lib ON lib.student_id = u.id AND lib.month_key = ${previousMonth}
      WHERE u.role = 'STUDENT' AND (EXISTS(SELECT 1 FROM class_enrollment_history h WHERE h.student_id=u.id AND h.academic_year=${`${academicPeriod(previousMonth).year}–${Number(academicPeriod(previousMonth).year)+1}`}) OR (u.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM academic_rollovers ar WHERE ar.source_year=${`${academicPeriod(previousMonth).year}–${Number(academicPeriod(previousMonth).year)+1}`}))) AND c.grade BETWEEN 5 AND 11
      GROUP BY u.id, c.grade, c.section, at.present_days, at.unexcused_absences, at.manual_override, lib.books_read
      ORDER BY total_xp DESC, highest_priority DESC, achievement_count DESC, teacher_choices DESC, unexcused_absences ASC, books_read DESC, u.full_name ASC
      LIMIT 1000
    `
      : Promise.resolve([]),
    sql`
      SELECT u.id, u.full_name, u.student_code, c.grade, c.section,
        COALESCE(x.total_xp, 0)::int AS total_xp,
        COALESCE(x.highest_priority, 0)::int AS highest_priority,
        COALESCE(at.present_days, 0)::int AS present_days,
        COALESCE(at.unexcused_absences, 0)::int AS unexcused_absences,
        COALESCE(lib.books_read, 0)::int AS books_read,
        FALSE AS attendance_manual,
        COALESCE(x.teacher_choices, 0)::int AS teacher_choices,
        COALESCE(x.achievement_count, 0)::int AS achievement_count
      FROM users u
      JOIN classes c ON c.id = COALESCE((SELECT h.class_id FROM class_enrollment_history h WHERE h.student_id=u.id AND h.academic_year=${`${academicPeriod(month).year}–${Number(academicPeriod(month).year)+1}`} LIMIT 1),u.class_id)
      LEFT JOIN (
        SELECT a.student_id,
          SUM(a.xp) FILTER (WHERE a.status = 'APPROVED')::int AS total_xp,
          MAX(r.priority) FILTER (WHERE a.status = 'APPROVED')::int AS highest_priority,
          COUNT(a.id) FILTER (WHERE r.category = 'TEACHER_CHOICE' AND a.status = 'APPROVED')::int AS teacher_choices,
          COUNT(a.id) FILTER (WHERE a.status = 'APPROVED')::int AS achievement_count
        FROM student_achievements a
        JOIN xp_rules r ON r.id = a.rule_id
        WHERE a.month_key BETWEEN ${period.start} AND ${period.end}
        GROUP BY a.student_id
      ) x ON x.student_id = u.id
      LEFT JOIN (
        SELECT student_id, SUM(present_days)::int AS present_days, SUM(unexcused_absences)::int AS unexcused_absences
        FROM attendance_summaries WHERE month_key BETWEEN ${period.start} AND ${period.end} GROUP BY student_id
      ) at ON at.student_id = u.id
      LEFT JOIN (
        SELECT student_id, SUM(books_read)::int AS books_read
        FROM library_summaries WHERE month_key BETWEEN ${period.start} AND ${period.end} GROUP BY student_id
      ) lib ON lib.student_id = u.id
      WHERE u.role = 'STUDENT' AND (EXISTS(SELECT 1 FROM class_enrollment_history h WHERE h.student_id=u.id AND h.academic_year=${`${academicPeriod(month).year}–${Number(academicPeriod(month).year)+1}`}) OR (u.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM academic_rollovers ar WHERE ar.source_year=${`${academicPeriod(month).year}–${Number(academicPeriod(month).year)+1}`}))) AND c.grade BETWEEN 5 AND 11
      ORDER BY total_xp DESC, highest_priority DESC, achievement_count DESC, teacher_choices DESC, unexcused_absences ASC, books_read DESC, u.full_name ASC
      LIMIT 1000
    `,
    sql`
      SELECT sm.*, s.name AS subject_name, s.color AS subject_color, u.full_name AS winner_name,
             c.grade AS winner_grade, c.section AS winner_section
      FROM subject_months sm JOIN subjects s ON s.id = sm.subject_id
      LEFT JOIN users u ON u.id = sm.winner_student_id LEFT JOIN classes c ON c.id = u.class_id
      WHERE sm.month_key = ${month} LIMIT 1
    `,
    includePrevious
      ? sql`
      SELECT sm.*, s.name AS subject_name, s.color AS subject_color, u.full_name AS winner_name,
             c.grade AS winner_grade, c.section AS winner_section
      FROM subject_months sm JOIN subjects s ON s.id = sm.subject_id
      LEFT JOIN users u ON u.id = sm.winner_student_id LEFT JOIN classes c ON c.id = u.class_id
      WHERE sm.month_key = ${previousMonth} LIMIT 1
    `
      : Promise.resolve([]),
    includeRules
      ? sql`SELECT id, category, code, label, xp, priority FROM xp_rules WHERE is_active = TRUE AND category <> 'MANUAL' ORDER BY priority DESC, category, xp DESC`
      : Promise.resolve([]),
  ])

  return {
    month,
    year,
    leaderboard: mapLeaderboard(leaderboard, detailed),
    previousLeaderboard: mapLeaderboard(previousLeaderboard, detailed),
    yearlyLeaderboard: mapLeaderboard(yearlyLeaderboard, detailed),
    subjectMonth: mapSubjectMonth(subjectMonth[0], month),
    previousSubjectMonth: mapSubjectMonth(previousSubjectMonth[0], previousMonth),
    rules: rules.map((row) => ({ id: String(row.id), category: String(row.category), code: String(row.code), label: String(row.label), xp: Number(row.xp), priority: Number(row.priority) })),
  }
}

type AchievementPayloadInput = {
  awardMode: "PRESET" | "MANUAL"
  rewardKind?: (typeof MANUAL_REWARD_KINDS)[number]
  ruleId?: string | null
  xp?: number | null
  subjectId?: string | null
  title: string
  details: string
  achievementDate: string
  evidenceReference?: string | null
}

async function resolveAchievementPayload(sql: ReturnType<typeof db>, data: AchievementPayloadInput) {
  if (data.subjectId) {
    const [subject] = await sql`SELECT id FROM subjects WHERE id = ${data.subjectId} AND is_active = TRUE`
    if (!subject) return { error: failure(400, "Faol fan topilmadi.", "INVALID_SUBJECT") } as const
  }
  const [rule] = data.awardMode === "MANUAL"
    ? await sql`SELECT id, xp, category, code FROM xp_rules WHERE code = 'MANUAL_AWARD' AND is_active = TRUE`
    : await sql`SELECT id, xp, category, code FROM xp_rules WHERE id = ${data.ruleId!} AND is_active = TRUE`
  if (!rule || rule.category === "TEACHER_CHOICE" || (data.awardMode === "PRESET" && rule.category === "MANUAL")) {
    return { error: failure(400, "Ball qoidasini tekshiring.", "INVALID_RULE") } as const
  }
  // Certificate XP has one door: the certificate register, where duplicates are checked.
  // A hand-written award naming a certificate (e.g. "IELTS 7.0") would bypass it.
  if (rule.category === "CERTIFICATE" || shorthandSubject(data.title) || mentionsCertificate(`${data.title} ${data.details ?? ""}`)) {
    return { error: failure(400, "Sertifikat XP’si faqat Sertifikatlar bo‘limida tasdiqlash orqali beriladi.", "CERTIFICATE_VIA_REVIEW") } as const
  }
  if (data.awardMode === "MANUAL" && (!data.rewardKind || !data.evidenceReference || data.details.length < 10)) {
    return { error: failure(400, "Mukofot sababini tanlang, tadbir yoki ishning yagona raqamini va batafsil izohini kiriting. Sertifikat uchun Sertifikatlar bo‘limidan foydalaning.", "AWARD_PURPOSE_REQUIRED") } as const
  }
  const eventKey = data.evidenceReference ? awardIdentity(data.evidenceReference) : null
  const awardedXp = data.awardMode === "MANUAL" ? data.xp! : Number(rule.xp)
  return { rule, eventKey, awardedXp } as const
}

export async function createAchievement(request: Request, context: unknown) {
  // Reward XP is for admins and coordinators; certificates earn XP only through their own review.
  const auth = await mutationSession(request, ["ADMIN", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const parsed = achievementSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Yutuq ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const sql = db()
  const requestHash = createHash("sha256").update(JSON.stringify(parsed.data)).digest("hex")
  const receiptResponse = (receipt: Record<string, unknown>) => receipt.payload_hash === requestHash
    ? json(receipt.response, { status: 201 })
    : failure(409, "Bu yuborish identifikatori boshqa yutuq uchun ishlatilgan. Oynani qayta oching.", "REQUEST_REUSED")
  const [existing] = await sql`SELECT * FROM xp_receipts WHERE actor_id = ${auth.session.user.id} AND request_id = ${parsed.data.requestId}`
  if (existing) return receiptResponse(existing)
  const targetUserId = parsed.data.userId ?? parsed.data.studentId!
  const [user] = await sql`SELECT id, role, class_id, full_name FROM users WHERE id = ${targetUserId} AND status = 'ACTIVE' AND archived_at IS NULL`
  if (!user || user.role !== "STUDENT") return failure(400, "Faol foydalanuvchi topilmadi.", "INVALID_USER")
  const resolved = await resolveAchievementPayload(sql, parsed.data)
  if ("error" in resolved) return resolved.error
  const { rule, eventKey, awardedXp } = resolved
  const achievementId = randomUUID()
  const monthKey = parsed.data.achievementDate.slice(0, 7)
  const imageUrl = await persistDataImage(parsed.data.imageUrl, "achievements", achievementId)

  let inserted = false
  try {
    const result = await sql.begin(async (transaction) => {
      await assertLiveSession(transaction, auth.session, ["ADMIN", "COORDINATOR"])
      const [liveTarget] = await transaction`SELECT role,class_id FROM users WHERE id=${targetUserId} AND status='ACTIVE' AND archived_at IS NULL`
      if (!liveTarget || liveTarget.role !== user.role || liveTarget.class_id !== user.class_id) return failure(409, 'Foydalanuvchi holati o‘zgargan.', 'INVALID_USER')
      const [liveRule]=await transaction`SELECT xp FROM xp_rules WHERE id=${rule.id} AND is_active`
      if(!liveRule || Number(liveRule.xp)!==Number(rule.xp))return failure(409,'XP mezoni o‘zgargan. Sahifani yangilang.','INVALID_RULE')
      if(parsed.data.subjectId){
        const [liveSubject]=await transaction`SELECT 1 FROM subjects WHERE id=${parsed.data.subjectId} AND is_active`
        if(!liveSubject)return failure(409,'Fan holati o‘zgargan.','INVALID_SUBJECT')
      }
      await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${`xp:${auth.session.user.id}:${parsed.data.requestId}`}, 0))`
      const [receipt] = await transaction`SELECT * FROM xp_receipts WHERE actor_id = ${auth.session.user.id} AND request_id = ${parsed.data.requestId}`
      if (receipt) return receiptResponse(receipt)
      // Serialize all reward requests for this pupil, regardless of actor/request id.
      await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${`certificate-holder:${targetUserId}`}, 0))`
      const [duplicate] = await transaction`SELECT id FROM student_achievements
        WHERE student_id=${targetUserId} AND status='APPROVED' AND source IN ('ADMIN_REWARD','PRESET','LEGACY')
          AND ((${eventKey}::text IS NOT NULL AND lower(regexp_replace(trim(evidence_reference), '\\s+', ' ', 'g'))=${eventKey})
            OR (achievement_date=${parsed.data.achievementDate} AND subject_id IS NOT DISTINCT FROM ${parsed.data.subjectId ?? null}
              AND lower(regexp_replace(trim(title), '\\s+', ' ', 'g'))=${awardIdentity(parsed.data.title)}
              AND (${eventKey}::text IS NULL OR nullif(evidence_reference,'') IS NULL))) LIMIT 1`
      if (duplicate) return failure(409, "Bu voqea uchun XP avval berilgan. Mavjud yozuvni tekshiring.", "ACHIEVEMENT_EXISTS")
      await transaction`
        INSERT INTO student_achievements (id, student_id, rule_id, subject_id, title, details, month_key, achievement_date, xp, status, awarded_by, approved_by, evidence_reference, image_url, source, metadata)
        VALUES (${achievementId}, ${targetUserId}, ${rule.id}, ${parsed.data.subjectId ?? null}, ${parsed.data.title}, ${parsed.data.details}, ${monthKey}, ${parsed.data.achievementDate}, ${awardedXp}, 'APPROVED', ${auth.session.user.id}, ${auth.session.user.id}, ${parsed.data.evidenceReference ?? null}, ${imageUrl || null}, ${parsed.data.awardMode === "MANUAL" ? "ADMIN_REWARD" : "PRESET"}, ${transaction.json({ awardMode: parsed.data.awardMode, rewardKind: parsed.data.rewardKind ?? null, eventKey })})
      `

      await audit({
        actorId: auth.session.user.id,
        action: "XP_AWARDED",
        targetType: "ACHIEVEMENT",
        targetId: achievementId,
        ipAddress: clientIp(request, context),
        metadata: {
          userId: targetUserId,
          role: String(user.role),
          xp: awardedXp,
          awardMode: parsed.data.awardMode,
          reason: parsed.data.title,
        },
      }, transaction)
      const response = { id: achievementId, xp: awardedXp }
      await transaction`INSERT INTO xp_receipts (actor_id, request_id, payload_hash, response)
        VALUES (${auth.session.user.id}, ${parsed.data.requestId}, ${requestHash}, ${transaction.json(response)})`
      inserted = true
      return json(response, { status: 201 })
    })
    if (!inserted && imageUrl) await deleteStoredImage(imageUrl)
    if (inserted) invalidateLeagueCache()
    return result
  } catch (error) {
    if (imageUrl) await deleteStoredImage(imageUrl)
    throw error
  }

}

const revokeSchema = z.object({ reason: z.string().trim().min(MIN_REASON_LENGTH).max(1000) })

export async function revokeAchievement(request: Request, context: unknown, achievementId: string) {
  const auth = await mutationSession(request, ["ADMIN", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const parsedId = z.string().uuid().safeParse(achievementId)
  if (!parsedId.success) return failure(400, "Yutuq identifikatori noto‘g‘ri.", "VALIDATION_ERROR")
  const parsed = revokeSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, `XP’ni qaytarib olish sababini kamida ${MIN_REASON_LENGTH} belgida yozing.`, "REASON_REQUIRED")
  // The status check and the update share one locked transaction, so a double
  // click can no longer revoke twice or write two audit entries.
  const outcome = await db().begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN", "COORDINATOR"])
    return revokeXpEntry(transaction, { achievementId: parsedId.data, actor: auth.session.user, reason: parsed.data.reason, ipAddress: clientIp(request, context) })
  })
  if (outcome === "NOT_FOUND") return failure(404, "Yutuq topilmadi.", "NOT_FOUND")
  if (outcome === "ALREADY_REVOKED") return failure(409, "Bu XP allaqachon bekor qilingan.", "ALREADY_REVOKED")
  if (outcome === "LINKED_TEACHER_REWARD") {
    return failure(409, "Bu ustoz XP’si o‘quvchi natijasiga bog‘langan. Uni o‘quvchining asosiy yutug‘ini bekor qilish orqali boshqaring.", "LINKED_TEACHER_REWARD")
  }
  invalidateLeagueCache()
  return json({ message: "XP qaytarib olindi. Yozuv sababi bilan tarixda saqlanadi." })
}

export async function achievementUsers(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  // The picker used to take the first 1000 rows and say nothing when it hit
  // that ceiling, so a large school silently lost people from the list. Filter
  // on the server and report when the answer was cut short.
  const search = (new URL(request.url).searchParams.get("search") ?? "").trim().slice(0, 80)
  const limit = 500
  const rows = await db()`
    SELECT u.id, u.full_name, u.role, u.position, u.student_code, u.class_id, c.grade, c.section
    FROM users u
    LEFT JOIN classes c ON c.id = u.class_id
    WHERE u.status = 'ACTIVE' AND u.archived_at IS NULL AND u.role = 'STUDENT'
      AND (${search}::text = '' OR u.full_name ILIKE ${`%${search}%`} OR u.student_code ILIKE ${`%${search}%`})
    ORDER BY u.role, u.full_name
    LIMIT ${limit + 1}
  `
  const truncated = rows.length > limit
  return json({ truncated, users: rows.slice(0, limit).map((row) => ({
    id: String(row.id),
    fullName: String(row.full_name),
    role: String(row.role),
    classId: row.class_id ? String(row.class_id) : null,
    className: row.grade ? `${row.grade}-${row.section}` : null,
    studentCode: row.student_code ? String(row.student_code) : null,
    detail: row.grade ? `${row.grade}-${row.section}` : (row.position ? String(row.position) : ""),
  })) })
}

export async function portfolioStudents(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  if (auth.session.user.role === "STUDENT") return json({ students: [] })

  const teacherClasses = auth.session.user.role === "TEACHER"
    ? await db()`SELECT DISTINCT class_id FROM timetable_entries WHERE teacher_id = ${auth.session.user.id} OR co_teacher_id = ${auth.session.user.id}`
    : []
  const allowedClassIds = teacherClasses.map((row) => String(row.class_id))
  const rows = auth.session.user.role === "TEACHER" ? await db()`
    SELECT u.id, u.full_name, u.student_code, u.class_id, c.grade, c.section
    FROM users u JOIN classes c ON c.id = u.class_id
    WHERE u.role = 'STUDENT' AND u.status = 'ACTIVE' AND c.is_active = TRUE
      AND u.class_id = ANY(${allowedClassIds ?? []}::uuid[])
    ORDER BY c.grade, c.section, u.full_name LIMIT 1000
  ` : await db()`
    SELECT u.id, u.full_name, u.student_code, u.class_id, c.grade, c.section
    FROM users u
    JOIN classes c ON c.id = u.class_id
    WHERE u.role = 'STUDENT' AND u.status = 'ACTIVE' AND c.is_active = TRUE
      AND c.grade BETWEEN 8 AND 11
    ORDER BY c.grade, c.section, u.full_name
      LIMIT 1000
  `
  return json({ truncated: rows.length >= 1000, students: rows.map((row) => ({
    studentId: String(row.id),
    fullName: String(row.full_name),
    studentCode: String(row.student_code),
    classId: String(row.class_id),
    className: `${row.grade}-${row.section}`,
  })) })
}

/**
 * A person's XP ledger. year=YYYY limits the list to one academic year;
 * year=ALL returns the whole history. Every row says what it was for, where it
 * came from, who entered and approved it, and — if taken back — who, when and why.
 * The owner sees their revoked rows too; nothing is silently hidden.
 */
export async function userAchievements(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR", "STUDENT"])
  if ("response" in auth) return auth.response
  const url = new URL(request.url)
  const requestedId = url.searchParams.get("userId") || auth.session.user.id
  const parsedUserId = z.string().uuid().safeParse(requestedId)
  const yearParam = url.searchParams.get("year") ?? schoolYearStart().toString()
  const allYears = yearParam === "ALL"
  const parsedYear = yearSchema.safeParse(allYears ? schoolYearStart().toString() : yearParam)
  if (!parsedUserId.success || !parsedYear.success) return failure(400, "Foydalanuvchi yoki yil noto‘g‘ri.", "VALIDATION_ERROR")
  if (!canViewPersonalResults(auth.session.user, requestedId)) return failure(403, "Faqat o‘z yutuqlaringizni ko‘rishingiz mumkin.", "FORBIDDEN")

  const sql = db()
  const [user] = await sql`
    SELECT u.id, u.full_name, u.role, u.position, u.student_code, c.grade, c.section
    FROM users u LEFT JOIN classes c ON c.id = u.class_id
    WHERE u.id = ${requestedId} AND u.archived_at IS NULL LIMIT 1
  `
  if (!user || user.role !== "STUDENT") return failure(404, "Foydalanuvchi topilmadi.", "NOT_FOUND")

  const academicYearStart = allYears ? "0000-01" : `${parsedYear.data}-09`
  const academicYearEnd = allYears ? "9999-12" : `${Number(parsedYear.data) + 1}-08`
  // September opens an academic year: 2026-09 … 2027-08 belong to 2026.
  const academicYearOf = sql`(CASE WHEN substring(month_key, 6, 2)::int >= 9 THEN substring(month_key, 1, 4)::int ELSE substring(month_key, 1, 4)::int - 1 END)`

  const statusFilter = auth.session.user.role === "ADMIN" || auth.session.user.role === "COORDINATOR"
    ? sql`a.status IN ('APPROVED', 'REVOKED', 'REJECTED')`
    : sql`a.status = 'APPROVED'`

  const [achievements, monthly, totals, rules, years] = await Promise.all([
    sql`
      SELECT a.id, a.rule_id, a.subject_id, a.metadata, a.title, a.details, a.month_key, a.achievement_date, a.xp, a.status, a.evidence_reference, a.image_url,
        a.source, a.certificate_id, a.created_at, a.revoked_at, a.revoke_reason,
        r.category, r.label AS rule_label, s.name AS subject_name,
        awarder.full_name AS awarded_by_name, approver.full_name AS approved_by_name, revoker.full_name AS revoked_by_name
      FROM student_achievements a
      JOIN xp_rules r ON r.id = a.rule_id
      LEFT JOIN subjects s ON s.id = a.subject_id
      JOIN users awarder ON awarder.id = a.awarded_by
      LEFT JOIN users approver ON approver.id = a.approved_by
      LEFT JOIN users revoker ON revoker.id = a.revoked_by
      WHERE a.student_id = ${requestedId}
        AND ${statusFilter}
        AND a.month_key BETWEEN ${academicYearStart} AND ${academicYearEnd}
      ORDER BY a.achievement_date DESC, a.created_at DESC
      LIMIT 1000
    `,
    sql`
      SELECT month_key, SUM(xp)::int AS xp, COUNT(*)::int AS achievement_count
      FROM student_achievements
      WHERE student_id = ${requestedId} AND status = 'APPROVED' AND month_key BETWEEN ${academicYearStart} AND ${academicYearEnd}
      GROUP BY month_key ORDER BY month_key
    `,
    sql`
      SELECT
        COALESCE(SUM(a.xp), 0)::int AS lifetime_xp,
        COALESCE(SUM(a.xp) FILTER (WHERE a.month_key BETWEEN ${allYears ? `${parsedYear.data}-09` : academicYearStart} AND ${allYears ? `${Number(parsedYear.data) + 1}-08` : academicYearEnd}), 0)::int AS yearly_xp,
        COUNT(*)::int AS lifetime_count,
        COUNT(*) FILTER (WHERE r.category = 'CERTIFICATE')::int AS certificate_count
      FROM student_achievements a
      JOIN xp_rules r ON r.id = a.rule_id
      WHERE a.student_id = ${requestedId} AND a.status = 'APPROVED'
    `,
    sql`SELECT id, category, label, xp FROM xp_rules WHERE is_active = TRUE AND category NOT IN ('TEACHER_CHOICE', 'MANUAL', 'CERTIFICATE') ORDER BY CASE category WHEN 'CERTIFICATE' THEN 1 WHEN 'OLYMPIAD' THEN 2 WHEN 'ZAKOVAT' THEN 3 WHEN 'CHARACTER' THEN 4 ELSE 5 END, priority, xp DESC`,
    sql`
      SELECT ${academicYearOf} AS year, SUM(xp)::int AS xp, COUNT(*)::int AS achievement_count
      FROM student_achievements
      WHERE student_id = ${requestedId} AND status = 'APPROVED'
      GROUP BY 1 ORDER BY 1 DESC
    `,
  ])
  return json({
    year: allYears ? "ALL" : parsedYear.data,
    user: {
      id: String(user.id), fullName: String(user.full_name), role: String(user.role),
      detail: user.grade ? `${user.grade}-${user.section}` : (user.position ? String(user.position) : ""),
      studentCode: user.student_code ? String(user.student_code) : null,
      yearlyXp: Number(totals[0].yearly_xp), lifetimeXp: Number(totals[0].lifetime_xp), achievementCount: Number(totals[0].lifetime_count), certificateCount: Number(totals[0].certificate_count),
    },
    yearlyXp: years.map((row) => ({ year: String(row.year), xp: Number(row.xp), achievementCount: Number(row.achievement_count) })),
    monthlyXp: monthly.map((row) => ({ monthKey: String(row.month_key), xp: Number(row.xp), achievementCount: Number(row.achievement_count) })),
    achievements: achievements.map((row) => {
      const meta = (row.metadata ?? {}) as Record<string, unknown>
      return {
        id: String(row.id), title: String(row.title), details: String(row.details), monthKey: String(row.month_key),
        achievementDate: dateOnly(row.achievement_date), xp: Number(row.xp), status: String(row.status), category: String(row.category),
        source: String(row.source), certificateId: row.certificate_id ? String(row.certificate_id) : null,
        ruleId: String(row.rule_id), subjectId: row.subject_id ? String(row.subject_id) : null,
        rewardKind: typeof meta.rewardKind === "string" ? meta.rewardKind : null,
        ruleLabel: String(row.rule_label), subjectName: row.subject_name ? String(row.subject_name) : null,
        awardedByName: String(row.awarded_by_name), approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
        recordedAt: new Date(String(row.created_at)).toISOString(),
        revokedByName: row.revoked_by_name ? String(row.revoked_by_name) : null,
        revokedAt: row.revoked_at ? new Date(String(row.revoked_at)).toISOString() : null,
        revokeReason: String(row.revoke_reason ?? ""),
        evidenceReference: row.evidence_reference ? String(row.evidence_reference) : null,
        imageUrl: publicMediaPath(row.image_url ? String(row.image_url) : ""),
      }
    }),
    rules: rules.map((row) => ({ id: String(row.id), category: String(row.category), label: String(row.label), xp: Number(row.xp) })),
  })
}

const TEACHER_CHOICE_ROLES: Role[] = ["ADMIN", "COORDINATOR", "TEACHER"]
const canSelectTeacherForChoice = (role: Role) => role === "ADMIN" || role === "COORDINATOR"

export async function teacherChoiceOptions(request: Request) {
  const auth = await requireSession(request, TEACHER_CHOICE_ROLES)
  if ("response" in auth) return auth.response
  const params = new URL(request.url).searchParams
  const parsed = teacherChoiceSchema.omit({ studentId: true }).safeParse({ teacherId: params.get("teacherId") || undefined, monthKey: params.get("monthKey") || schoolMonth() })
  if (!parsed.success) return failure(400, "Tanlov ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const canSelectTeacher = canSelectTeacherForChoice(auth.session.user.role)
  if (!canSelectTeacher && parsed.data.teacherId && parsed.data.teacherId !== auth.session.user.id) return failure(403, "Ruxsat yo‘q.", "FORBIDDEN")
  const teacherId = canSelectTeacher ? parsed.data.teacherId : auth.session.user.id
  const sql = db()
  const teachers = canSelectTeacher ? await sql`SELECT id, full_name AS "fullName" FROM users WHERE role='TEACHER' AND status='ACTIVE' AND archived_at IS NULL ORDER BY full_name, id` : []
  if (!teacherId) return json({ teachers, students: [], choices: [], teacherId: null })
  const [teacher] = await sql`SELECT id FROM users WHERE id=${teacherId} AND role='TEACHER' AND status='ACTIVE' AND archived_at IS NULL`
  if (!teacher) return failure(400, "Faol ustozni tanlang.", "INVALID_TEACHER")
  const [students, choices] = await Promise.all([
    sql`SELECT u.id AS "studentId", u.full_name AS "fullName", c.id AS "classId", c.grade || '-' || c.section AS "className"
      FROM users u JOIN classes c ON c.id=u.class_id
      WHERE u.role='STUDENT' AND u.status='ACTIVE' AND u.archived_at IS NULL AND c.is_active AND c.grade BETWEEN 8 AND 11
        AND EXISTS (SELECT 1 FROM timetable_entries t WHERE t.class_id=c.id AND (t.teacher_id=${teacherId} OR t.co_teacher_id=${teacherId}))
      ORDER BY c.grade, c.section, u.full_name, u.id`,
    sql`SELECT tc.student_id AS "studentId", tc.class_id AS "classId", u.full_name AS "fullName", c.grade || '-' || c.section AS "className", a.xp
      FROM teacher_choices tc JOIN users u ON u.id=tc.student_id JOIN classes c ON c.id=tc.class_id
      JOIN student_achievements a ON a.id=tc.achievement_id
      WHERE tc.teacher_id=${teacherId} AND tc.month_key=${parsed.data.monthKey} ORDER BY c.grade, c.section, u.full_name`,
  ])
  return json({ teachers, students, choices, teacherId })
}

export async function createTeacherChoice(request: Request, context: unknown) {
  const auth = await mutationSession(request, TEACHER_CHOICE_ROLES)
  if ("response" in auth) return auth.response
  const parsed = teacherChoiceSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Tanlov ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const canSelectTeacher = canSelectTeacherForChoice(auth.session.user.role)
  const teacherId = canSelectTeacher ? parsed.data.teacherId : auth.session.user.id
  if (!teacherId) return failure(400, "Faol ustozni tanlang.", "INVALID_TEACHER")
  if (!canSelectTeacher && parsed.data.teacherId && parsed.data.teacherId !== teacherId) return failure(403, "Ruxsat yo‘q.", "FORBIDDEN")
  const sql = db()
  const [student] = await sql`
    SELECT u.id, u.full_name, u.class_id, c.grade, c.section FROM users u JOIN classes c ON c.id = u.class_id
    WHERE u.id = ${parsed.data.studentId} AND u.role = 'STUDENT' AND u.status = 'ACTIVE'
  `
  if (!student || Number(student.grade) < 8 || Number(student.grade) > 11) return failure(400, "Mos o‘quvchi topilmadi.", "INVALID_STUDENT")
  const [teachesClass] = await sql`SELECT 1 FROM timetable_entries WHERE (teacher_id = ${teacherId} OR co_teacher_id = ${teacherId}) AND class_id = ${student.class_id} LIMIT 1`
  if (!teachesClass) return failure(403, "Faqat o‘zingiz dars beradigan sinfdan tanlashingiz mumkin.", "FORBIDDEN")
  const achievementId = randomUUID()
  let awardedXp = 0
  try {
    await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, TEACHER_CHOICE_ROLES)
      const [teacher] = await transaction`SELECT full_name FROM users WHERE id=${teacherId} AND role='TEACHER' AND status='ACTIVE' AND archived_at IS NULL FOR SHARE`
      if (!teacher) throw new AccessError(400, 'INVALID_TEACHER', 'Faol ustozni tanlang.')
      const [assigned]=await transaction`SELECT 1 FROM users u JOIN classes c ON c.id=u.class_id
        JOIN timetable_entries t ON t.class_id=c.id WHERE u.id=${parsed.data.studentId}
        AND u.role='STUDENT' AND u.status='ACTIVE' AND u.archived_at IS NULL AND c.is_active AND c.grade BETWEEN 8 AND 11
        AND u.class_id=${student.class_id} AND (t.teacher_id=${teacherId} OR t.co_teacher_id=${teacherId}) LIMIT 1`
      if(!assigned)throw new AccessError(403,'FORBIDDEN','Sinf yoki dars biriktirishingiz o‘zgargan.')
      // The limit check and insert share one lock, so parallel requests cannot
      // award a fourth choice before either request sees the other's row.
      await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${`${teacherId}:${student.class_id}:${parsed.data.monthKey}`}, 0))`
      const [count] = await transaction`SELECT COUNT(*)::int AS count FROM teacher_choices WHERE teacher_id = ${teacherId} AND class_id = ${student.class_id} AND month_key = ${parsed.data.monthKey}`
      if (Number(count.count) >= 3) throw new Error("CHOICE_LIMIT")
      const [rule] = await transaction`SELECT id, xp FROM xp_rules WHERE code = 'TEACHER_CHOICE' AND is_active = TRUE`
      if (!rule) throw new Error("RULE_NOT_CONFIGURED")
      awardedXp = Number(rule.xp)
      await transaction`
        INSERT INTO student_achievements (id, student_id, rule_id, title, details, month_key, achievement_date, xp, status, awarded_by, approved_by, source)
        VALUES (${achievementId}, ${parsed.data.studentId}, ${rule.id}, ${"Teacher’s Choice — " + teacher.full_name}, 'Darsdagi faollik va mehnat uchun', ${parsed.data.monthKey}, ${`${parsed.data.monthKey}-01`}, ${awardedXp}, 'APPROVED', ${auth.session.user.id}, ${auth.session.user.id}, 'TEACHER_CHOICE')
      `
      await transaction`
        INSERT INTO teacher_choices (id, teacher_id, student_id, class_id, month_key, achievement_id)
        VALUES (${randomUUID()}, ${teacherId}, ${parsed.data.studentId}, ${student.class_id}, ${parsed.data.monthKey}, ${achievementId})
      `
    await audit({ actorId: auth.session.user.id, action: "TEACHER_CHOICE_CREATED", targetType: "ACHIEVEMENT", targetId: achievementId, ipAddress: clientIp(request, context), metadata: { teacherId, studentId: parsed.data.studentId, monthKey: parsed.data.monthKey } }, transaction)
    })
  } catch (error) {
    if ((error as Error).message === "CHOICE_LIMIT") return failure(409, "Bu sinf uchun oylik 3 ta Teacher’s Choice limiti to‘lgan.", "CHOICE_LIMIT")
    if ((error as Error).message === "RULE_NOT_CONFIGURED") return failure(409, "Teacher’s Choice XP qoidasi faol emas. Admin sozlamalarni tekshirsin.", "RULE_NOT_CONFIGURED")
    if (isUniqueViolation(error)) return failure(409, "Bu o‘quvchi shu oyda allaqachon tanlangan.", "DUPLICATE_CHOICE")
    throw error
  }
  
  return json({ id: achievementId, xp: awardedXp }, { status: 201 })
}

export async function updateLeagueSummary(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const parsed = summarySchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Ko‘rsatkichlarni tekshiring.", "VALIDATION_ERROR")
  const sql = db()
  const [student] = await sql`
    SELECT id FROM users
    WHERE id = ${parsed.data.studentId} AND role = 'STUDENT' AND status = 'ACTIVE'
    LIMIT 1
  `
  if (!student) return failure(400, "Faol o‘quvchi topilmadi.", "INVALID_STUDENT")
  await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN", "STAFF", "COORDINATOR"])
    // Flagged as a deliberate correction so the per-lesson recount leaves it
    // alone instead of silently replacing it on the next attendance save.
    await transaction`
      INSERT INTO attendance_summaries (student_id, month_key, present_days, unexcused_absences, updated_by, manual_override)
      VALUES (${parsed.data.studentId}, ${parsed.data.monthKey}, ${parsed.data.presentDays}, ${parsed.data.unexcusedAbsences}, ${auth.session.user.id}, ${parsed.data.manualOverride})
      ON CONFLICT (student_id, month_key) DO UPDATE SET present_days = EXCLUDED.present_days, unexcused_absences = EXCLUDED.unexcused_absences, updated_by = EXCLUDED.updated_by, manual_override = EXCLUDED.manual_override, updated_at = NOW()
    `
    if (!parsed.data.manualOverride) await recountAttendance(transaction, parsed.data.studentId, parsed.data.monthKey, auth.session.user.id)
    await transaction`
      INSERT INTO library_summaries (student_id, month_key, books_read, updated_by)
      VALUES (${parsed.data.studentId}, ${parsed.data.monthKey}, ${parsed.data.booksRead}, ${auth.session.user.id})
      ON CONFLICT (student_id, month_key) DO UPDATE SET books_read = EXCLUDED.books_read, updated_by = EXCLUDED.updated_by, updated_at = NOW()
    `
  await audit({ actorId: auth.session.user.id, action: "LEAGUE_SUMMARY_UPDATED", targetType: "USER", targetId: parsed.data.studentId, ipAddress: clientIp(request, context), metadata: { monthKey: parsed.data.monthKey, manualOverride: parsed.data.manualOverride } }, transaction)
    })
  invalidateLeagueCache()
  
  return json({ message: parsed.data.manualOverride
    ? "Oylik ko‘rsatkichlar qo‘lda kiritilgan deb saqlandi; kunlik davomat uni o‘zgartirmaydi."
    : "Saqlandi. Bu oy endi kunlik davomatdan avtomatik hisoblanadi." })
}

export async function updateSubjectMonth(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const parsed = subjectMonthSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Oy fani va oldingi oy g‘olibi ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const sql = db()
  const [subject] = await sql`SELECT id FROM subjects WHERE id = ${parsed.data.subjectId} AND is_active = TRUE LIMIT 1`
  if (!subject) return failure(400, "Yangi oy uchun faol fan tanlang.", "INVALID_SUBJECT")

  const previousMonth = adjacentMonth(parsed.data.monthKey, -1)
  const [previousSubject] = await sql`SELECT id, winner_student_id FROM subject_months WHERE month_key = ${previousMonth} LIMIT 1`
  if (previousSubject && !previousSubject.winner_student_id && !parsed.data.previousWinner) {
    return failure(400, "Yangi oy fanini e’lon qilishdan oldin oldingi oy g‘olibini tanlang.", "PREVIOUS_WINNER_REQUIRED")
  }
  if (!previousSubject && parsed.data.previousWinner) {
    return failure(400, "Oldingi oy fani topilmadi; unga g‘olib biriktirib bo‘lmaydi.", "PREVIOUS_SUBJECT_NOT_FOUND")
  }
  if (parsed.data.previousWinner) {
    const [winner] = await sql`
      SELECT id FROM users
      WHERE id = ${parsed.data.previousWinner.studentId} AND role = 'STUDENT' AND status = 'ACTIVE'
      LIMIT 1
    `
    if (!winner) return failure(400, "Oldingi oy uchun faol o‘quvchi tanlang.", "INVALID_WINNER")
  }

  const changed = await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN", "STAFF", "COORDINATOR"])
    await transaction`SELECT pg_advisory_xact_lock(360003)`
    const [current] = await transaction`SELECT subject_id, winner_student_id FROM subject_months WHERE month_key = ${parsed.data.monthKey} FOR UPDATE`
    if (current?.winner_student_id && String(current.subject_id) !== parsed.data.subjectId) return false
    if (parsed.data.previousWinner) {
      await transaction`
        UPDATE subject_months
        SET winner_student_id = ${parsed.data.previousWinner.studentId},
            nomination_name = ${parsed.data.previousWinner.nominationName},
            notes = ${parsed.data.previousWinner.notes},
            chosen_by = ${auth.session.user.id}, updated_at = NOW()
        WHERE month_key = ${previousMonth}
      `
    }
    await transaction`
      INSERT INTO subject_months (id, month_key, subject_id, winner_student_id, nomination_name, notes, chosen_by)
      VALUES (${randomUUID()}, ${parsed.data.monthKey}, ${parsed.data.subjectId}, NULL, 'G‘olib keyingi oyda e’lon qilinadi', '', ${auth.session.user.id})
      ON CONFLICT (month_key) DO UPDATE SET
        subject_id = EXCLUDED.subject_id,
        chosen_by = EXCLUDED.chosen_by,
        updated_at = NOW()
    `
    await audit({
    actorId: auth.session.user.id,
    action: "SUBJECT_MONTH_UPDATED",
    targetType: "SUBJECT_MONTH",
    targetId: parsed.data.monthKey,
    ipAddress: clientIp(request, context),
    metadata: { previousMonth, previousWinnerId: parsed.data.previousWinner?.studentId ?? null },
  }, transaction)
    return true
  })
  if (!changed) return failure(409, "G‘olibi e’lon qilingan oyning fanini almashtirib bo‘lmaydi.", "FINALIZED_SUBJECT_MONTH")
  invalidateLeagueCache()
  
  return json({ message: previousSubject ? "Oldingi oy g‘olibi va yangi oy fani e’lon qilindi." : "Yangi oy fani e’lon qilindi." })
}

async function loadPortfolioData(sql: ReturnType<typeof db>, studentId: string) {
  const [student] = await sql`
    SELECT u.id, u.full_name, u.student_code, u.bio, u.future_goal, u.public_profile_enabled, c.grade, c.section, c.track
    FROM users u JOIN classes c ON c.id = u.class_id WHERE u.id = ${studentId} AND u.role = 'STUDENT' AND u.archived_at IS NULL LIMIT 1
  `
  if (!student) return null
  const [achievements, totals, achievementStats, subjectWins] = await Promise.all([
    sql`
      SELECT a.id, a.title, a.details, a.month_key, a.achievement_date, a.xp, a.evidence_reference, a.image_url, a.source,
             r.category, r.code AS rule_code, r.label AS rule_label, r.metadata AS rule_metadata,
             s.name AS subject_name, awarder.full_name AS awarded_by_name, approver.full_name AS approved_by_name
      FROM student_achievements a JOIN xp_rules r ON r.id = a.rule_id
      LEFT JOIN subjects s ON s.id = a.subject_id JOIN users awarder ON awarder.id = a.awarded_by
      LEFT JOIN users approver ON approver.id = a.approved_by
      WHERE a.student_id = ${studentId} AND a.status = 'APPROVED' ORDER BY a.achievement_date DESC, a.created_at DESC
    `,
    sql`SELECT COALESCE(SUM(xp), 0)::int AS total_xp, COUNT(*)::int AS count FROM student_achievements WHERE student_id = ${studentId} AND status = 'APPROVED'`,
    sql`
      SELECT
        COUNT(*) FILTER (WHERE r.metadata->>'rank' = '1')::int AS first_place_count,
        COUNT(*) FILTER (WHERE r.metadata->>'rank' = '2')::int AS second_place_count,
        COUNT(*) FILTER (WHERE r.metadata->>'rank' = '3')::int AS third_place_count,
        COUNT(*) FILTER (WHERE r.category = 'CERTIFICATE')::int AS certificate_count
      FROM student_achievements a
      JOIN xp_rules r ON r.id = a.rule_id
      WHERE a.student_id = ${studentId} AND a.status = 'APPROVED'
    `,
    sql`
      SELECT sm.month_key, sm.nomination_name, sm.notes, sm.updated_at,
             s.id AS subject_id, s.name AS subject_name, s.color AS subject_color,
             chooser.full_name AS chosen_by_name
      FROM subject_months sm
      JOIN subjects s ON s.id = sm.subject_id
      LEFT JOIN users chooser ON chooser.id = sm.chosen_by
      WHERE sm.winner_student_id = ${studentId}
      ORDER BY sm.month_key DESC
    `,
  ])
  const stats = achievementStats[0]
  const certificates = await certificatesReady()
    ? await sql`${certificateSelect(sql)} WHERE c.holder_id = ${studentId} AND c.status = 'VERIFIED' ORDER BY c.issued_on DESC`
    : []
  return {
    student: { id: String(student.id), fullName: String(student.full_name), studentCode: String(student.student_code), className: `${student.grade}-${student.section}`, track: String(student.track), bio: String(student.bio), futureGoal: String(student.future_goal), publicProfileEnabled: Boolean(student.public_profile_enabled), totalXp: Number(totals[0].total_xp), achievementCount: Number(totals[0].count) },
    stats: {
      firstPlaceCount: Number(stats.first_place_count),
      secondPlaceCount: Number(stats.second_place_count),
      thirdPlaceCount: Number(stats.third_place_count),
      subjectWinnerCount: subjectWins.length,
      certificateCount: Number(stats.certificate_count),
    },
    subjectWins: subjectWins.map((row) => ({
      monthKey: String(row.month_key),
      subjectId: String(row.subject_id),
      subjectName: String(row.subject_name),
      subjectColor: String(row.subject_color),
      nominationName: String(row.nomination_name),
      notes: String(row.notes),
      chosenByName: row.chosen_by_name ? String(row.chosen_by_name) : null,
      awardedAt: dateOnly(row.updated_at),
    })),
    achievements: achievements.map((row) => {
      const metadata = (row.rule_metadata ?? {}) as Record<string, unknown>
      const parsedRank = Number(metadata.rank)
      return {
        id: String(row.id), title: String(row.title), details: String(row.details), monthKey: String(row.month_key),
        achievementDate: dateOnly(row.achievement_date), xp: Number(row.xp), category: String(row.category),
        ruleCode: String(row.rule_code), ruleLabel: String(row.rule_label),
        rank: [1, 2, 3].includes(parsedRank) ? parsedRank : null,
        stage: typeof metadata.stage === "string" ? metadata.stage : null,
        subjectName: row.subject_name ? String(row.subject_name) : null,
        source: String(row.source),
        awardedByName: String(row.awarded_by_name),
        approvedByName: row.approved_by_name ? String(row.approved_by_name) : null,
        evidenceReference: row.evidence_reference ? String(row.evidence_reference) : null,
        imageUrl: publicMediaPath(row.image_url ? String(row.image_url) : ""),
      }
    }),
    // Verified certificates only; an expired one stays listed and keeps its XP.
    certificates: certificates.map(mapCertificate),
  }
}

async function authorizePortfolioRead(sql: ReturnType<typeof db>, user: { id: string; role: Role }, studentId: string) {
  if (user.role === "STUDENT" && studentId !== user.id) return failure(403, "Faqat o‘z portfolioingizni ko‘rishingiz mumkin.", "FORBIDDEN")
  if (user.role === "TEACHER") {
    const [allowed] = await sql`
      SELECT 1 FROM users u
      WHERE u.id = ${studentId} AND (
        EXISTS (SELECT 1 FROM classes c WHERE c.id = u.class_id AND c.homeroom_teacher_id = ${user.id})
        OR EXISTS (SELECT 1 FROM timetable_entries te WHERE te.class_id = u.class_id
          AND (te.teacher_id = ${user.id} OR te.co_teacher_id = ${user.id})))
      LIMIT 1
    `
    if (!allowed) return failure(403, "Faqat o‘zingiz dars beradigan sinf o‘quvchilarini ko‘rishingiz mumkin.", "FORBIDDEN")
  }
  return null
}

export async function portfolio(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const requestedId = new URL(request.url).searchParams.get("studentId")
  const studentId = requestedId ?? (auth.session.user.role === "STUDENT" ? auth.session.user.id : "")
  if (!z.string().uuid().safeParse(studentId).success) return failure(400, "O‘quvchini tanlang.", "STUDENT_REQUIRED")
  const sql = db()
  const denied = await authorizePortfolioRead(sql, auth.session.user, studentId)
  if (denied) return denied
  const data = await loadPortfolioData(sql, studentId)
  if (!data) return failure(404, "O‘quvchi topilmadi.", "NOT_FOUND")
  return json(data)
}

export async function updatePortfolio(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const parsed = profileSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Portfolio ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const targetId = parsed.data.studentId
  if (!targetId) return failure(400, "O‘quvchini tanlang.", "STUDENT_REQUIRED")
  return db().begin(async sql => {
    await assertLiveSession(sql, auth.session, ["ADMIN", "COORDINATOR"])

  const rows = await sql`UPDATE users SET bio = ${parsed.data.bio}, future_goal = ${parsed.data.futureGoal}, public_profile_enabled = ${parsed.data.publicProfileEnabled}, updated_at = NOW() WHERE id = ${targetId} AND role = 'STUDENT' AND archived_at IS NULL RETURNING id`
  if (rows.length === 0) return failure(404, "O‘quvchi topilmadi.", "NOT_FOUND")
  await audit({ actorId: auth.session.user.id, action: "PORTFOLIO_UPDATED", targetType: "USER", targetId, ipAddress: clientIp(request, context) }, sql)
  return json({ message: "Portfolio yangilandi." })

  })
}

const updateAchievementSchema = z.object({
  awardMode: z.enum(["PRESET", "MANUAL"]).default("PRESET"),
  rewardKind: z.enum(MANUAL_REWARD_KINDS).optional(),
  ruleId: z.string().uuid().nullable().optional(),
  xp: z.coerce.number().int().min(1).max(1000).nullable().optional(),
  subjectId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(160),
  details: z.string().trim().min(3).max(1000),
  achievementDate: z.string().date(),
  evidenceReference: z.string().trim().max(500).nullable().optional(),
  imageUrl: z.union([
    z.literal(""),
    z.string().trim().max(1_800_000).refine(
      (value) => /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value),
      "Yutuq rasmi formati noto‘g‘ri.",
    ),
  ]).optional(),
}).superRefine((value, context) => {
  if (value.awardMode === "PRESET" && !value.ruleId) context.addIssue({ code: "custom", path: ["ruleId"], message: "XP qoidasi tanlanmagan." })
  if (value.awardMode === "MANUAL" && value.xp == null) context.addIssue({ code: "custom", path: ["xp"], message: "XP miqdori kiritilmagan." })
  if (value.achievementDate > schoolDate()) context.addIssue({ code: "custom", path: ["achievementDate"], message: "Kelajak sanasiga XP berib bo‘lmaydi." })
})

/** Edits a manual/preset student achievement (olympiad/diploma/XP) for admins and coordinators. */
export async function updateAchievement(request: Request, context: unknown, achievementId: string) {
  const auth = await mutationSession(request, ["ADMIN", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const parsed = updateAchievementSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Yutuq ma’lumotlarini tekshiring.", "VALIDATION_ERROR")

  const sql = db()
  const [existing] = await sql`SELECT id, student_id, status, source, certificate_id, image_url FROM student_achievements WHERE id = ${achievementId}`
  if (!existing) return failure(404, "Yutuq topilmadi.", "NOT_FOUND")
  if (existing.certificate_id || existing.source === "CERTIFICATE") {
    return failure(409, "Sertifikatga bog‘langan yutuqni «Sertifikatlar» bo‘limidan tahrirlang.", "CERTIFICATE_LINKED")
  }
  if (existing.source === "TEACHER_FROM_STUDENT") {
    return failure(409, "O‘qituvchi mukofotini alohida tahrirlab bo‘lmaydi.", "LINKED_TEACHER_REWARD")
  }
  if (existing.status !== "APPROVED") {
    return failure(409, "Faqat faol yutuqni tahrirlash mumkin.", "NOT_EDITABLE")
  }

  const resolved = await resolveAchievementPayload(sql, parsed.data)
  if ("error" in resolved) return resolved.error
  const { rule, eventKey, awardedXp } = resolved
  const monthKey = parsed.data.achievementDate.slice(0, 7)

  const newImage = typeof parsed.data.imageUrl === "string" && parsed.data.imageUrl.length > 0
    ? await persistDataImage(parsed.data.imageUrl, "achievements", randomUUID())
    : ""

  let oldImageToDelete = ""
  let committed = false
  try {
    const result = await sql.begin(async (tx) => {
      await assertLiveSession(tx, auth.session, ["ADMIN", "COORDINATOR"])
      const [locked] = await tx`SELECT id, student_id, status, source, certificate_id, image_url FROM student_achievements WHERE id = ${achievementId} FOR UPDATE`
      if (!locked) return failure(404, "Yutuq topilmadi.", "NOT_FOUND")
      if (locked.certificate_id || locked.source === "CERTIFICATE") return failure(409, "Sertifikatga bog‘langan yutuqni «Sertifikatlar» bo‘limidan tahrirlang.", "CERTIFICATE_LINKED")
      if (locked.status !== "APPROVED") return failure(409, "Faqat faol yutuqni tahrirlash mumkin.", "NOT_EDITABLE")

      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`certificate-holder:${locked.student_id}`}, 0))`
      const [liveRule] = await tx`SELECT xp FROM xp_rules WHERE id = ${rule.id} AND is_active`
      if (!liveRule || Number(liveRule.xp) !== Number(rule.xp)) return failure(409, "XP mezoni o‘zgargan. Sahifani yangilang.", "INVALID_RULE")
      if (parsed.data.subjectId) {
        const [liveSubject] = await tx`SELECT 1 FROM subjects WHERE id = ${parsed.data.subjectId} AND is_active`
        if (!liveSubject) return failure(409, "Fan holati o‘zgargan.", "INVALID_SUBJECT")
      }

      const [duplicate] = await tx`SELECT id FROM student_achievements
        WHERE id <> ${achievementId} AND student_id = ${locked.student_id} AND status = 'APPROVED' AND source IN ('ADMIN_REWARD','PRESET','LEGACY')
          AND ((${eventKey}::text IS NOT NULL AND lower(regexp_replace(trim(evidence_reference), '\\s+', ' ', 'g')) = ${eventKey})
            OR (achievement_date = ${parsed.data.achievementDate} AND subject_id IS NOT DISTINCT FROM ${parsed.data.subjectId ?? null}
              AND lower(regexp_replace(trim(title), '\\s+', ' ', 'g')) = ${awardIdentity(parsed.data.title)}
              AND (${eventKey}::text IS NULL OR nullif(evidence_reference, '') IS NULL))) LIMIT 1`
      if (duplicate) return failure(409, "Bu voqea uchun boshqa yozuv mavjud.", "ACHIEVEMENT_EXISTS")

      const nextImage = parsed.data.imageUrl === undefined
        ? (locked.image_url ? String(locked.image_url) : null)
        : (parsed.data.imageUrl === "" ? null : newImage)
      if (parsed.data.imageUrl !== undefined && locked.image_url && String(locked.image_url).startsWith("media/achievements/") && String(locked.image_url) !== nextImage) {
        oldImageToDelete = String(locked.image_url)
      }

      const nextSource = parsed.data.awardMode === "MANUAL"
        ? "ADMIN_REWARD"
        : (locked.source === "REQUEST" ? "REQUEST" : "PRESET")

      await tx`
        UPDATE student_achievements SET
          rule_id = ${rule.id}, subject_id = ${parsed.data.subjectId ?? null}, title = ${parsed.data.title}, details = ${parsed.data.details},
          month_key = ${monthKey}, achievement_date = ${parsed.data.achievementDate}, xp = ${awardedXp},
          evidence_reference = ${parsed.data.evidenceReference ?? null}, image_url = ${nextImage}, source = ${nextSource},
          metadata = ${tx.json({ awardMode: parsed.data.awardMode, rewardKind: parsed.data.rewardKind ?? null, eventKey })},
          updated_at = NOW()
        WHERE id = ${achievementId}`

      await audit({
        actorId: auth.session.user.id,
        action: "ACHIEVEMENT_UPDATED",
        targetType: "ACHIEVEMENT",
        targetId: achievementId,
        ipAddress: clientIp(request, context),
        metadata: { userId: String(locked.student_id), xp: awardedXp, title: parsed.data.title, awardMode: parsed.data.awardMode },
      }, tx)
      committed = true
      return json({ id: achievementId, xp: awardedXp, message: "Yutuq ma’lumotlari yangilandi." })
    })
    if (committed && oldImageToDelete) await deleteStoredImage(oldImageToDelete)
    if (committed) invalidateLeagueCache()
    return result
  } catch (error) {
    if (newImage) await deleteStoredImage(newImage)
    throw error
  } finally {
    if (!committed && newImage) await deleteStoredImage(newImage)
  }
}

/** Permanently deletes an achievement entry and cleans up linked requests/choices. */
export async function deleteAchievement(request: Request, context: unknown, achievementId: string) {
  const auth = await mutationSession(request, ["ADMIN", "COORDINATOR"])
  if ("response" in auth) return auth.response
  let imageToDelete = ""
  const outcome = await db().begin(async (tx) => {
    await assertLiveSession(tx, auth.session, ["ADMIN", "COORDINATOR"])
    const [entry] = await tx`SELECT id, student_id, title, xp, status, source, certificate_id, image_url FROM student_achievements WHERE id = ${achievementId} FOR UPDATE`
    if (!entry) return "NOT_FOUND"
    if (entry.certificate_id || entry.source === "CERTIFICATE") return "CERTIFICATE_LINKED"
    if (entry.source === "TEACHER_FROM_STUDENT") return "LINKED_TEACHER_REWARD"
    imageToDelete = entry.image_url && String(entry.image_url).startsWith("media/achievements/") ? String(entry.image_url) : ""
    await tx`UPDATE school_requests SET achievement_id = NULL WHERE achievement_id = ${achievementId}`
    await tx`DELETE FROM teacher_choices WHERE achievement_id = ${achievementId}`
    await tx`DELETE FROM student_achievements WHERE source = 'TEACHER_FROM_STUDENT' AND metadata->>'sourceAchievementId' = ${achievementId}`
    await tx`DELETE FROM student_achievements WHERE id = ${achievementId}`
    await audit({
      actorId: auth.session.user.id,
      action: "ACHIEVEMENT_DELETED",
      targetType: "ACHIEVEMENT",
      targetId: achievementId,
      ipAddress: clientIp(request, context),
      metadata: {
        userId: String(entry.student_id),
        title: String(entry.title),
        xp: Number(entry.xp),
        status: String(entry.status),
        source: String(entry.source),
      },
    }, tx)
    return "DELETED"
  })
  if (outcome === "NOT_FOUND") return failure(404, "Yutuq topilmadi.", "NOT_FOUND")
  if (outcome === "CERTIFICATE_LINKED") return failure(409, "Bu yutuq sertifikatga bog‘langan. Uni o‘chirish uchun avval sertifikatni «Sertifikatlar» bo‘limidan o‘chiring.", "CERTIFICATE_LINKED")
  if (outcome === "LINKED_TEACHER_REWARD") return failure(409, "O‘qituvchi mukofotini alohida o‘chirib bo‘lmaydi.", "LINKED_TEACHER_REWARD")
  if (imageToDelete) await deleteStoredImage(imageToDelete)
  invalidateLeagueCache()
  return json({ id: achievementId, message: "Yutuq yozuvi o‘chirildi." })
}

/** Downloads filtered student achievements as Excel-compatible CSV or JSON. */
export async function exportAchievements(request: Request, context: unknown) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR", "STUDENT"])
  if ("response" in auth) return auth.response
  const url = new URL(request.url)
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase()
  const rawUserId = url.searchParams.get("userId")
  const targetUserId = auth.session.user.role === "STUDENT" ? auth.session.user.id : rawUserId
  const yearParam = url.searchParams.get("year") ?? schoolYearStart().toString()
  const allYears = yearParam === "ALL"
  const parsedYear = yearSchema.safeParse(allYears ? schoolYearStart().toString() : yearParam)
  if (format !== "csv" && format !== "json") return failure(400, "Eksport formati csv yoki json bo‘lishi kerak.", "VALIDATION_ERROR")
  if (targetUserId && !z.string().uuid().safeParse(targetUserId).success) return failure(400, "Foydalanuvchi noto‘g‘ri.", "VALIDATION_ERROR")
  if (!parsedYear.success) return failure(400, "O‘quv yili noto‘g‘ri.", "VALIDATION_ERROR")
  if (targetUserId && !canViewPersonalResults(auth.session.user, targetUserId)) {
    return failure(403, "Faqat o‘z yutuqlaringizni yuklab olishingiz mumkin.", "FORBIDDEN")
  }

  const academicYearStart = allYears ? "0000-01" : `${parsedYear.data}-09`
  const academicYearEnd = allYears ? "9999-12" : `${Number(parsedYear.data) + 1}-08`
  const sql = db()
  const statusFilter = auth.session.user.role === "ADMIN" || auth.session.user.role === "COORDINATOR"
    ? sql`a.status IN ('APPROVED', 'REVOKED', 'REJECTED')`
    : sql`a.status = 'APPROVED'`

  const rows = await sql`
    SELECT a.id, u.full_name AS student_name, u.student_code, c.grade, c.section,
      a.title, a.details, a.month_key, a.achievement_date, a.xp, a.status, a.source,
      r.category, r.label AS rule_label, s.name AS subject_name, a.evidence_reference,
      awarder.full_name AS awarded_by_name, approver.full_name AS approved_by_name, a.revoke_reason
    FROM student_achievements a
    JOIN users u ON u.id = a.student_id
    LEFT JOIN classes c ON c.id = u.class_id
    JOIN xp_rules r ON r.id = a.rule_id
    LEFT JOIN subjects s ON s.id = a.subject_id
    JOIN users awarder ON awarder.id = a.awarded_by
    LEFT JOIN users approver ON approver.id = a.approved_by
    WHERE u.role = 'STUDENT' AND u.archived_at IS NULL
      AND (NULLIF(${targetUserId ?? ""}::text, '')::uuid IS NULL OR a.student_id = NULLIF(${targetUserId ?? ""}::text, '')::uuid)
      AND ${statusFilter}
      AND a.month_key BETWEEN ${academicYearStart} AND ${academicYearEnd}
    ORDER BY a.achievement_date DESC, a.created_at DESC
    LIMIT 5000
  `
  const items = rows.map((row) => ({
    id: String(row.id),
    studentName: String(row.student_name),
    studentCode: row.student_code ? String(row.student_code) : "",
    className: row.grade ? `${row.grade}-${row.section}` : "",
    title: String(row.title),
    category: String(row.category),
    ruleLabel: String(row.rule_label),
    subjectName: row.subject_name ? String(row.subject_name) : "",
    xp: Number(row.xp),
    achievementDate: dateOnly(row.achievement_date),
    monthKey: String(row.month_key),
    status: String(row.status),
    source: String(row.source),
    evidenceReference: row.evidence_reference ? String(row.evidence_reference) : "",
    details: String(row.details),
    awardedByName: String(row.awarded_by_name),
    approvedByName: row.approved_by_name ? String(row.approved_by_name) : "",
    revokeReason: row.revoke_reason ? String(row.revoke_reason) : "",
  }))
  const today = schoolDate()
  await audit({
    actorId: auth.session.user.id,
    action: "ACHIEVEMENTS_EXPORTED",
    targetType: targetUserId ? "USER" : "ACHIEVEMENT",
    targetId: targetUserId ?? undefined,
    ipAddress: clientIp(request, context),
    metadata: { format, year: allYears ? "ALL" : parsedYear.data, count: items.length },
  }, sql)

  if (format === "json") {
    return jsonDownloadResponse(`yutuqlar-${today}.json`, { exportedAt: new Date().toISOString(), year: allYears ? "ALL" : parsedYear.data, count: items.length, achievements: items })
  }
  return csvResponse(
    `yutuqlar-${today}.csv`,
    ["ID", "O‘quvchi", "O‘quvchi kodi", "Sinf", "Yutuq nomi", "Kategoriya", "Mezon", "Fan", "XP", "Sana", "Oy", "Holat", "Manba", "Dalil", "Tafsilot", "Kiritgan", "Tasdiqlagan", "Bekor qilish sababi"],
    items.map((item) => [
      item.id, item.studentName, item.studentCode, item.className, item.title, item.category, item.ruleLabel,
      item.subjectName, item.xp, item.achievementDate, item.monthKey, item.status, item.source,
      item.evidenceReference, item.details, item.awardedByName, item.approvedByName, item.revokeReason,
    ]),
  )
}

/** Downloads monthly or yearly student league standings as CSV or JSON. */
export async function exportLeague(request: Request, context: unknown) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const url = new URL(request.url)
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase()
  const scope = (url.searchParams.get("scope") ?? "month").toLowerCase()
  const parsedMonth = monthFrom(request)
  if (!parsedMonth.success) return failure(400, "Oy formati YYYY-MM bo‘lishi kerak.", "VALIDATION_ERROR")
  if (format !== "csv" && format !== "json") return failure(400, "Eksport formati csv yoki json bo‘lishi kerak.", "VALIDATION_ERROR")
  if (scope !== "month" && scope !== "year") return failure(400, "Davr scope=month yoki scope=year bo‘lishi kerak.", "VALIDATION_ERROR")

  const overview = await computeLeague(parsedMonth.data, true)
  const board = (scope === "year" ? overview.yearlyLeaderboard : overview.leaderboard) as ReturnType<typeof mapFullLeaderboard>
  const periodLabel = scope === "year" ? overview.year : overview.month
  await audit({
    actorId: auth.session.user.id,
    action: "LEAGUE_EXPORTED",
    targetType: "LEAGUE",
    targetId: periodLabel,
    ipAddress: clientIp(request, context),
    metadata: { format, scope, month: overview.month, count: board.length },
  }, db())

  if (format === "json") {
    return jsonDownloadResponse(`liga-${scope}-${periodLabel}.json`, {
      exportedAt: new Date().toISOString(),
      scope,
      month: overview.month,
      year: overview.year,
      subjectMonth: overview.subjectMonth,
      leaderboard: board,
    })
  }
  return csvResponse(
    `liga-${scope}-${periodLabel}.csv`,
    ["O‘rin", "O‘quvchi", "O‘quvchi kodi", "Sinf", "Jami XP", "Yutuqlar soni", "Teacher's Choice", "Qatnagan kunlar", "Sababsiz dars qoldirish", "O‘qilgan kitoblar"],
    board.map((row) => [
      row.rank, row.fullName, row.studentCode ?? "", row.className, row.totalXp, row.achievementCount,
      row.teacherChoices, row.presentDays ?? 0, row.unexcusedAbsences ?? 0, row.booksRead ?? 0,
    ]),
  )
}

/** Downloads a complete student portfolio as CSV or JSON. */
export async function exportPortfolio(request: Request, context: unknown) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const url = new URL(request.url)
  const format = (url.searchParams.get("format") ?? "json").toLowerCase()
  const requestedId = url.searchParams.get("studentId")
  const studentId = requestedId ?? (auth.session.user.role === "STUDENT" ? auth.session.user.id : "")
  if (format !== "csv" && format !== "json") return failure(400, "Eksport formati csv yoki json bo‘lishi kerak.", "VALIDATION_ERROR")
  if (!z.string().uuid().safeParse(studentId).success) return failure(400, "O‘quvchini tanlang.", "STUDENT_REQUIRED")

  const sql = db()
  const denied = await authorizePortfolioRead(sql, auth.session.user, studentId)
  if (denied) return denied
  const data = await loadPortfolioData(sql, studentId)
  if (!data) return failure(404, "O‘quvchi topilmadi.", "NOT_FOUND")

  await audit({
    actorId: auth.session.user.id,
    action: "PORTFOLIO_EXPORTED",
    targetType: "USER",
    targetId: studentId,
    ipAddress: clientIp(request, context),
    metadata: { format },
  }, sql)

  const code = data.student.studentCode || studentId.slice(0, 8)
  if (format === "json") {
    return jsonDownloadResponse(`portfolio-${code}.json`, { exportedAt: new Date().toISOString(), ...data })
  }
  const rows: unknown[][] = [
    ["PROFIL", data.student.fullName, data.student.className, data.student.studentCode, `${data.student.totalXp} XP`, "", data.student.bio || data.student.futureGoal || "", "Tasdiqlangan"],
    ...data.achievements.map((item) => ["YUTUQ", item.title, item.subjectName ?? "", item.ruleLabel, item.xp, item.achievementDate, item.details, "APPROVED"]),
    ...data.certificates.map((cert) => ["SERTIFIKAT", cert.title, cert.subjectName ?? cert.typeName, cert.result || cert.credentialId, cert.xpAwarded ?? 0, cert.issuedOn, cert.issuer, cert.status]),
    ...data.subjectWins.map((win) => ["OY_FANI", win.nominationName, win.subjectName, win.chosenByName ?? "", "", win.monthKey, win.notes, "WINNER"]),
  ]
  return csvResponse(
    `portfolio-${code}.csv`,
    ["Bo‘lim", "Nomi", "Fan / Sinf", "Natija / Mezon", "XP / Kod", "Sana / Oy", "Tafsilot", "Holat"],
    rows,
  )
}
