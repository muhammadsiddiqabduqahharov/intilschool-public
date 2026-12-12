import { schoolDate, schoolMonth } from "../../shared/school-date"
import { EXPIRING_WINDOW_DAYS, addDays } from "../../shared/skills"
import { db, json, requireSession, type Role } from "./server"

export type AttentionCode = "PENDING_REQUESTS" | "TEMPORARY_PASSWORDS" | "EMPTY_TIMETABLE" | "STUDENTS_WITHOUT_CLASS"
  | "PENDING_CERTIFICATES" | "EXPIRING_CERTIFICATES"

/**
 * Where each notification takes the reader: the exact place the problem is
 * fixed, not merely the module that contains it. Only pages the role can open.
 */
export function attentionHref(code: AttentionCode, role: Role, firstEmptyClassId: string | null) {
  switch (code) {
    case "PENDING_REQUESTS": return "/operations?tab=requests"
    case "TEMPORARY_PASSWORDS": return "/users?temporary=1"
    case "EMPTY_TIMETABLE": return firstEmptyClassId ? `/timetable?classId=${firstEmptyClassId}` : "/timetable"
    case "STUDENTS_WITHOUT_CLASS": return role === "ADMIN" ? "/operations?tab=admin" : "/users?role=STUDENT"
    case "PENDING_CERTIFICATES": return "/skills?tab=certificates&status=PENDING"
    case "EXPIRING_CERTIFICATES": return "/skills?tab=certificates&status=EXPIRING"
  }
}

// Sign-in noise would push every meaningful change out of a short feed.
const QUIET_AUDIT_ACTIONS = ["LOGIN", "LOGOUT", "LOGIN_BLOCKED_BY_MAINTENANCE"]

export function previousMonth(month: string) {
  const [year, number] = month.split("-").map(Number)
  return number === 1 ? `${year - 1}-12` : `${year}-${String(number - 1).padStart(2, "0")}`
}

export function attendanceRate(present: number, total: number) {
  return total > 0 ? Math.round((present / total) * 1000) / 10 : null
}

/**
 * Lightweight companion to /dashboard for the portal home, the header bell and
 * the attention panel. Every figure is computed from existing tables; tables
 * added by optional migrations are probed first so an older database still
 * answers instead of failing the whole home page.
 */
export async function dashboardInsights(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const { user } = auth.session
  const management = user.role === "ADMIN" || user.role === "STAFF" || user.role === "COORDINATOR"
  const sql = db()
  const thisMonth = schoolMonth()
  const lastMonth = previousMonth(thisMonth)

  const [[personal], [tables]] = await Promise.all([
    sql`SELECT
        COALESCE(SUM(xp) FILTER (WHERE month_key = ${thisMonth}), 0)::int AS this_month,
        COALESCE(SUM(xp) FILTER (WHERE month_key = ${lastMonth}), 0)::int AS last_month
      FROM student_achievements
      WHERE student_id = ${user.id} AND status = 'APPROVED' AND month_key IN (${thisMonth}, ${lastMonth})`,
    sql`SELECT to_regclass('school_requests') IS NOT NULL AS requests,
        to_regclass('lesson_attendance') IS NOT NULL AS attendance,
        EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'certificates' AND column_name = 'holder_id') AS certificates`,
  ])

  const personalXp = { thisMonth: Number(personal.this_month), lastMonth: Number(personal.last_month) }
  if (!management) return json({ personalXp, management: null, attention: [], activity: null })

  const today = schoolDate()
  const [[totals], requestRows, attendanceRows, activityRows, certificateRows] = await Promise.all([
    sql`SELECT
        (SELECT COUNT(*)::int FROM users WHERE role = 'STUDENT' AND status = 'ACTIVE' AND archived_at IS NULL
          AND created_at >= (date_trunc('month', NOW() AT TIME ZONE 'Asia/Tashkent') AT TIME ZONE 'Asia/Tashkent')) AS new_students,
        (SELECT COUNT(*)::int FROM users WHERE must_change_password AND status = 'ACTIVE' AND archived_at IS NULL) AS temporary_passwords,
        (SELECT COUNT(*)::int FROM classes c WHERE c.is_active
          AND NOT EXISTS (SELECT 1 FROM timetable_entries t WHERE t.class_id = c.id)) AS empty_timetables,
        (SELECT c.id::text FROM classes c WHERE c.is_active
          AND NOT EXISTS (SELECT 1 FROM timetable_entries t WHERE t.class_id = c.id)
          ORDER BY c.grade, c.section LIMIT 1) AS first_empty_class,
        (SELECT COUNT(*)::int FROM users u LEFT JOIN classes c ON c.id = u.class_id
          WHERE u.role = 'STUDENT' AND u.status = 'ACTIVE' AND u.archived_at IS NULL AND (c.id IS NULL OR NOT c.is_active)) AS students_without_class,
        (SELECT COALESCE(SUM(xp), 0)::int FROM student_achievements WHERE status = 'APPROVED' AND month_key = ${thisMonth}) AS xp_this,
        (SELECT COALESCE(SUM(xp), 0)::int FROM student_achievements WHERE status = 'APPROVED' AND month_key = ${lastMonth}) AS xp_last`,
    tables.requests
      ? sql`SELECT COUNT(*)::int AS pending FROM school_requests WHERE status = 'PENDING'`
      : Promise.resolve([]),
    tables.attendance
      ? sql`SELECT to_char(lesson_date, 'YYYY-MM') AS month_key, COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE status IN ('PRESENT', 'LATE'))::int AS present
          FROM lesson_attendance WHERE lesson_date >= ${`${lastMonth}-01`}::date GROUP BY 1`
      : Promise.resolve([]),
    user.role === "ADMIN"
      ? sql`SELECT a.id::text AS id, a.action, a.result, a.created_at, COALESCE(u.full_name, 'Tizim') AS actor
          FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
          WHERE a.action <> ALL(${QUIET_AUDIT_ACTIONS}) ORDER BY a.id DESC LIMIT 8`
      : Promise.resolve([]),
    tables.certificates
      // Count only what this reviewer may approve: STAFF reviews students' certificates, ADMIN/COORDINATOR also teachers'.
      ? sql`SELECT COUNT(*) FILTER (WHERE c.status = 'PENDING' AND (${user.role === "ADMIN" || user.role === "COORDINATOR"} OR h.role = 'STUDENT')
            AND c.submitted_by <> ${user.id} AND c.holder_id <> ${user.id})::int AS pending,
          COUNT(*) FILTER (WHERE c.status = 'VERIFIED' AND c.expires_on BETWEEN ${today}::date AND ${addDays(today, EXPIRING_WINDOW_DAYS)}::date)::int AS expiring
        FROM certificates c JOIN users h ON h.id = c.holder_id`
      : Promise.resolve([]),
  ])

  const pendingRequests = tables.requests ? Number(requestRows[0]?.pending ?? 0) : null
  const monthRate = (month: string) => {
    const row = attendanceRows.find((candidate) => candidate.month_key === month)
    return row ? attendanceRate(Number(row.present), Number(row.total)) : null
  }

  const isCoordinator = user.role === "COORDINATOR"
  const counts: Array<[AttentionCode, number]> = [
    ["PENDING_REQUESTS", pendingRequests ?? 0],
    ...(isCoordinator ? [] : [
      ["TEMPORARY_PASSWORDS", Number(totals.temporary_passwords)] as [AttentionCode, number],
      ["EMPTY_TIMETABLE", Number(totals.empty_timetables)] as [AttentionCode, number],
      ["STUDENTS_WITHOUT_CLASS", Number(totals.students_without_class)] as [AttentionCode, number],
    ]),
    ["PENDING_CERTIFICATES", Number(certificateRows[0]?.pending ?? 0)],
    ["EXPIRING_CERTIFICATES", Number(certificateRows[0]?.expiring ?? 0)],
  ]

  return json({
    personalXp,
    management: {
      newStudentsThisMonth: Number(totals.new_students),
      xp: { thisMonth: Number(totals.xp_this), lastMonth: Number(totals.xp_last) },
      attendance: { thisMonth: monthRate(thisMonth), lastMonth: monthRate(lastMonth) },
      pendingRequests,
    },
    attention: counts.filter(([, count]) => count > 0).map(([code, count]) => ({
      code,
      count,
      href: attentionHref(code, user.role, totals.first_empty_class ? String(totals.first_empty_class) : null),
    })),
    activity: user.role === "ADMIN"
      ? activityRows.map((row) => ({
          id: String(row.id),
          action: String(row.action),
          result: String(row.result),
          actor: String(row.actor),
          createdAt: new Date(String(row.created_at)).toISOString(),
        }))
      : null,
  })
}
