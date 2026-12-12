import { assertLiveSession } from './server'
import { z } from "zod"

import { getMaintenanceState, setMaintenanceState } from "./maintenance"
import { audit, clientIp, db, failure, json, requireSession, verifyCsrf } from "./server"

const maintenanceSchema = z.object({
  enabled: z.boolean(),
  global: z.boolean().default(false),
  message: z.string().trim().min(10).max(300),
})

function asNumber(value: unknown) {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

export async function adminOverview(request: Request) {
  // System health, maintenance and backups are the administrator’s alone.
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response

  const sql = db()
  const summaryRows = await sql`
    SELECT
      (SELECT COUNT(*) FROM users WHERE archived_at IS NULL) AS total_users,
      (SELECT COUNT(*) FROM users WHERE status = 'ACTIVE' AND archived_at IS NULL) AS active_users,
      (SELECT COUNT(*) FROM users WHERE status = 'INACTIVE' AND archived_at IS NULL) AS inactive_users,
      (SELECT COUNT(*) FROM classes WHERE is_active = TRUE) AS active_classes,
      (SELECT COUNT(*) FROM subjects WHERE is_active = TRUE) AS active_subjects,
      (SELECT COUNT(*) FROM timetable_entries) AS timetable_lessons,
      (SELECT COUNT(*) FROM club_schedule_entries WHERE is_active = TRUE) AS active_clubs,
      (SELECT COUNT(*) FROM news_posts WHERE status = 'PUBLISHED') AS published_news,
      (SELECT COUNT(*) FROM news_posts WHERE status = 'DRAFT') AS draft_news,
      (SELECT COUNT(*) FROM podcast_episodes WHERE status = 'PUBLISHED') AS published_podcasts,
      (SELECT COUNT(*) FROM student_achievements WHERE status = 'APPROVED') AS approved_achievements,
      (SELECT COALESCE(SUM(xp), 0) FROM student_achievements WHERE status = 'APPROVED') AS awarded_xp
  `
  const roleRows = await sql`
    SELECT role, COUNT(*) AS total, COUNT(*) FILTER (WHERE status = 'ACTIVE') AS active
    FROM users
    WHERE archived_at IS NULL
    GROUP BY role
  `
  const securityRows = await sql`
    SELECT
      (SELECT COUNT(*) FROM sessions WHERE expires_at > NOW() AND idle_expires_at > NOW()) AS active_sessions,
      (SELECT COUNT(*) FROM login_attempts WHERE succeeded = FALSE AND attempted_at >= NOW() - INTERVAL '24 hours') AS failed_logins_24h,
      (SELECT COUNT(*) FROM audit_logs WHERE result = 'FAILURE' AND created_at >= NOW() - INTERVAL '24 hours') AS failed_actions_24h,
      (SELECT COUNT(*) FROM users WHERE status = 'ACTIVE' AND must_change_password = TRUE) AS pending_password_changes,
      (SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE') AS active_admins
  `
  const qualityRows = await sql`
    SELECT
      (
        SELECT COUNT(*) FROM users teacher
        WHERE teacher.role = 'TEACHER' AND teacher.status = 'ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM teacher_subjects assignment WHERE assignment.teacher_id = teacher.id)
      ) AS teachers_without_subjects,
      (
        SELECT COUNT(*) FROM classes class_group
        WHERE class_group.is_active = TRUE
          AND NOT EXISTS (
            SELECT 1 FROM users student
            WHERE student.class_id = class_group.id AND student.role = 'STUDENT' AND student.status = 'ACTIVE'
          )
      ) AS empty_classes,
      (
        SELECT COUNT(*) FROM classes class_group
        WHERE class_group.is_active = TRUE
          AND NOT EXISTS (SELECT 1 FROM timetable_entries lesson WHERE lesson.class_id = class_group.id)
      ) AS classes_without_timetable
  `
  const backupRows = await sql`
    SELECT b.id, b.status, b.message, b.created_at, b.completed_at, u.username AS requested_by
    FROM backups b
    JOIN users u ON u.id = b.requested_by
    ORDER BY b.created_at DESC
    LIMIT 1
  `
  const activityRows = await sql`
    SELECT log.id, log.action, log.target_type, log.target_id, log.result, log.created_at,
      COALESCE(actor.username, 'system') AS actor_name, actor.role AS actor_role
    FROM audit_logs log
    LEFT JOIN users actor ON actor.id = log.actor_id
    ORDER BY log.created_at DESC
    LIMIT 16
  `

  const summary = summaryRows[0] ?? {}
  const security = securityRows[0] ?? {}
  const quality = qualityRows[0] ?? {}
  const roleMap = new Map(roleRows.map((row) => [String(row.role), row]))
  const maintenance = await getMaintenanceState()

  return json({
    generatedAt: new Date().toISOString(),
    automaticBackups: process.env.NETLIFY_DATABASE_AUTOMATED_BACKUPS === "true",
    maintenance,
    summary: {
      totalUsers: asNumber(summary.total_users),
      activeUsers: asNumber(summary.active_users),
      inactiveUsers: asNumber(summary.inactive_users),
      activeClasses: asNumber(summary.active_classes),
      activeSubjects: asNumber(summary.active_subjects),
      timetableLessons: asNumber(summary.timetable_lessons),
      activeClubs: asNumber(summary.active_clubs),
      publishedNews: asNumber(summary.published_news),
      draftNews: asNumber(summary.draft_news),
      publishedPodcasts: asNumber(summary.published_podcasts),
      approvedAchievements: asNumber(summary.approved_achievements),
      awardedXp: asNumber(summary.awarded_xp),
    },
    roles: (["ADMIN", "STAFF", "COORDINATOR", "TEACHER", "STUDENT"] as const).map((role) => ({
      role,
      total: asNumber(roleMap.get(role)?.total),
      active: asNumber(roleMap.get(role)?.active),
    })),
    security: {
      activeSessions: asNumber(security.active_sessions),
      failedLogins24h: asNumber(security.failed_logins_24h),
      failedActions24h: asNumber(security.failed_actions_24h),
      pendingPasswordChanges: asNumber(security.pending_password_changes),
      activeAdmins: asNumber(security.active_admins),
    },
    dataQuality: {
      teachersWithoutSubjects: asNumber(quality.teachers_without_subjects),
      emptyClasses: asNumber(quality.empty_classes),
      classesWithoutTimetable: asNumber(quality.classes_without_timetable),
    },
    lastBackup: backupRows[0] ? {
      id: String(backupRows[0].id),
      status: String(backupRows[0].status),
      message: String(backupRows[0].message ?? ""),
      requestedBy: String(backupRows[0].requested_by),
      createdAt: backupRows[0].created_at,
      completedAt: backupRows[0].completed_at,
    } : null,
    recentActivity: activityRows.map((row) => ({
      id: String(row.id),
      action: String(row.action),
      targetType: String(row.target_type),
      targetId: row.target_id ? String(row.target_id) : null,
      result: String(row.result),
      actorName: String(row.actor_name),
      actorRole: row.actor_role ? String(row.actor_role) : null,
      createdAt: row.created_at,
    })),
  })
}

export async function updateMaintenanceMode(request: Request, context: unknown) {
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) {
    return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")
  }

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return failure(400, "So‘rov ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  }
  const parsed = maintenanceSchema.safeParse(payload)
  if (!parsed.success) {
    return failure(400, "Texnik ishlar izohi 10–300 belgi bo‘lishi kerak.", "VALIDATION_ERROR")
  }

  if (parsed.data.global && !auth.session.user.isGlobalAdmin) return failure(403, "Bu amal uchun ruxsatingiz yo‘q.", "FORBIDDEN")
  const previous = await getMaintenanceState({ fresh: true })
  await db().begin(async tx=>{
  await assertLiveSession(tx,auth.session,['ADMIN'])
  if (parsed.data.global) {
    await tx`UPDATE public.global_platform_settings SET maintenance_enabled=${parsed.data.enabled}, maintenance_message=${parsed.data.message}, maintenance_started_at=${parsed.data.enabled ? new Date() : null}, updated_at=NOW() WHERE singleton=TRUE`
  } else await setMaintenanceState({
    enabled: parsed.data.enabled,
    message: parsed.data.message,
    actorId: auth.session.user.id,
  },tx)
  await audit({
    actorId: auth.session.user.id,
    action: parsed.data.enabled ? "MAINTENANCE_ENABLED" : "MAINTENANCE_DISABLED",
    targetType: "PLATFORM",
    targetId: "intilschool",
    ipAddress: clientIp(request, context),
    metadata: { previousEnabled: previous.enabled },
  },tx)
  })
  const maintenance = await getMaintenanceState({fresh:true})

  return json({
    maintenance,
    message: parsed.data.enabled
      ? "Platforma texnik ishlar rejimiga o‘tkazildi. Administrator kirishi ochiq qoldi."
      : "Platforma barcha faol foydalanuvchilar uchun qayta ishga tushirildi.",
  })
}
