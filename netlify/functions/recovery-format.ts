import { z } from "zod"

export const recoveryTables = {
  school: 'schools', classes: 'classes', subjects: 'subjects', timeSlots: 'time_slots', users: 'users', bellScheduleSettings: 'bell_schedule_settings',
  teacherSubjects: 'teacher_subjects', timetable: 'timetable_entries', clubSchedule: 'club_schedule_entries',
  xpRules: 'xp_rules', achievements: 'student_achievements', teacherChoices: 'teacher_choices', teacherAwards: 'teacher_awards',
  attendance: 'attendance_summaries', library: 'library_summaries', subjectMonths: 'subject_months',
  podcastEpisodes: 'podcast_episodes', newsPosts: 'news_posts', teamMembers: 'team_members',
  platformSettings: 'platform_settings',
  publicSiteSettings:'public_site_settings', publicTeacherProfiles:'public_teacher_profiles',
  schoolRequests:'school_requests', lessonSubstitutions:'lesson_substitutions', lessonAttendance:'lesson_attendance',
  academicRollovers:'academic_rollovers', enrollmentHistory:'class_enrollment_history', adminMfa:'admin_mfa', xpReceipts:'xp_receipts', lessonOccurrences:'lesson_occurrences',
  // Restore order follows this list: each table after the ones it references.
  skillDomains: 'skill_domains', skills: 'skills', certificateTypes: 'certificate_types', certificates: 'certificates', skillAssessments: 'skill_assessments',
  conductNominators: 'conduct_nominators', conductNominations: 'conduct_nominations',
  schoolVacations: 'school_vacations',
} as const
// The school assesses skills, not marks: grade tables from old backups are ignored.
export type RecoveryData = Record<keyof typeof recoveryTables, Record<string, unknown>[]>
export const MAX_RECOVERY_BYTES = 128 * 1024 * 1024
export const CHUNK_BYTES = 512 * 1024
const rows = z.array(z.record(z.string(), z.unknown()))
export const recoverySchema = z.object({
  format: z.literal('intilschool-recovery-backup'),
  schemaVersion: z.union([z.literal(1), z.literal(2)]),
  exportedAt: z.string().datetime(),
  schoolId: z.string().uuid().optional(),
  data: z.object(Object.fromEntries(Object.keys(recoveryTables).map((name) => [name,
    ['publicSiteSettings','publicTeacherProfiles','bellScheduleSettings','teamMembers', 'clubSchedule', 'teacherAwards', 'platformSettings','schoolRequests','lessonSubstitutions','lessonAttendance','academicRollovers','enrollmentHistory','adminMfa','xpReceipts','lessonOccurrences','skillDomains','skills','certificateTypes','certificates','skillAssessments','conductNominators','conductNominations','schoolVacations'].includes(name) ? rows.default([]) : rows,
  ]))),
  media: z.record(z.string(), z.object({ data: z.string(), contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']) })).default({}),
})

export function normalizeRecoveryUsers(users: Record<string, unknown>[]) {
  return users.map((user) => ({ ...user, archived_at: user.archived_at ?? null,
    is_super_admin: (user.username === 'admin' || user.is_super_admin === true) && user.role === 'ADMIN' && user.status === 'ACTIVE' && !user.archived_at }))
}

export function hasRecoveryAdmin(users: Record<string, unknown>[]) {
  if (users.some((user) => typeof user.password_hash !== 'string'
    || !/^\$2[aby]\$(?:0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$/.test(user.password_hash))) return false
  return users.filter((user) => user.username === 'admin' && user.role === 'ADMIN' && user.status === 'ACTIVE'
    && !user.archived_at && typeof user.password_hash === 'string'
    && /^\$2[aby]\$(?:0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$/.test(user.password_hash)).length === 1
}

export function mediaReferences(data: RecoveryData) {
  const keys = new Set<string>()
  for (const [table, field] of [['newsPosts', 'cover_image_url'], ['podcastEpisodes', 'cover_image'], ['teamMembers', 'photo'], ['achievements', 'image_url'], ['schoolRequests', 'image_data'], ['certificates', 'image_url']] as const) {
    for (const row of data[table]) {
      const value = row[field]
      if (typeof value === 'string' && value.startsWith('media/')) keys.add(value)
    }
  }
  return keys
}

export function replaceMedia(data: RecoveryData, replacements: Map<string, string>) {
  for (const table of Object.keys(data) as (keyof RecoveryData)[]) {
    data[table] = data[table].map((row) => Object.fromEntries(Object.entries(row).map(([key, value]) =>
      [key, typeof value === 'string' && replacements.has(value) ? replacements.get(value)! : value])))
  }
}
