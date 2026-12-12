import { currentSchool } from "./school-scope"
import { AccessError, assertLiveSession } from './server'
import { visibleUser } from './server'
import { normalizeAcademicYear, validAcademicYear } from '../../shared/school-date'
import { strongPasswordSchema } from "./password-schema"
import { createCipheriv, createDecipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto"
import { profileDiff } from './operations-common'

import bcrypt from "bcryptjs"
import type { TransactionSql } from "postgres"
import { z } from "zod"
import { accountError, lockAccountChange } from "./account-policy"
import { schoolDate } from "../../shared/school-date"
import { CLASS_SECTIONS, LOGIN_PREFIX_REGEX } from "../../shared/school-codes"
import { invalidateCache, invalidateLeagueCache } from "./response-cache"
import { hasTable } from "./schema-probe"
import { reauthenticateUser } from "./reauth-policy"
import { listDumps, recentEnough, runBackupScript, selfHostedBackupDir } from "./self-hosted-backup"
import { loginPrefixTaken, usernameTakenAcrossSchools } from "./username-uniqueness"

import {
  audit,
  clientIp,
  db,
  failure,
  isForeignKeyViolation,
  isUniqueViolation,
  json,
  normalizeUsername,
  requireSession,
  printablePassword,
  temporaryPassword,
  verifyCsrf,
  type Role,
} from "./server"

const roleSchema = z.enum(["ADMIN", "STAFF", "COORDINATOR", "TEACHER", "STUDENT"])

const userSchema = z.object({
  username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/),
  fullName: z.string().trim().min(3).max(120),
  birthDate: z.union([z.string().date().refine((v) => v <= schoolDate()), z.literal("")]).optional(),
  pinfl: z.union([z.string().regex(/^\d{14}$/), z.literal("")]).optional(),
  country: z.string().trim().max(80).optional(),
  region: z.string().trim().max(80).optional(),
  district: z.string().trim().max(80).optional(),
  address: z.string().trim().max(240).optional(),
  institutionName: z.string().trim().max(160).optional(),
  bio: z.string().trim().max(1000).optional(),
  futureGoal: z.string().trim().max(500).optional(),
  role: roleSchema,
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
  classId: z.string().uuid().nullable().optional(),
  studentCode: z.string().trim().min(2).max(40).nullable().optional(),
  position: z.string().trim().min(2).max(100).refine((value) => value !== "__CUSTOM__").nullable().optional(),
  phone: z.string().trim().max(40).default(""),
  email: z.union([z.string().trim().email(), z.literal("")]).default(""),
  subjectIds: z.array(z.string().uuid()).max(30).default([]).transform(ids => [...new Set(ids)]),
  password: strongPasswordSchema.optional(),
})

async function writeProfileFields(sql: TransactionSql, id: string, data: z.infer<typeof userSchema>) {
  const [first = "", last = "", ...middle] = data.fullName.split(/\s+/)
  await sql`UPDATE users SET first_name = ${first}, last_name = ${last}, middle_name = ${middle.join(" ")},
    birth_date = COALESCE(${data.birthDate ?? null}, birth_date), pinfl = COALESCE(${data.pinfl ?? null}, pinfl),
    country = COALESCE(${data.country ?? null}, country), region = COALESCE(${data.region ?? null}, region),
    district = COALESCE(${data.district ?? null}, district), address = COALESCE(${data.address ?? null}, address),
    institution_name = COALESCE(${data.institutionName ?? null}, institution_name),
    bio = COALESCE(${data.bio ?? null}, bio), future_goal = COALESCE(${data.futureGoal ?? null}, future_goal)
    WHERE id = ${id}`
}

const schoolSchema = z.object({
  name: z.string().trim().min(3).max(160),
  shortName: z.string().trim().min(2).max(80),
  loginPrefix: z.string().trim().max(16).transform((value) => value.toLowerCase()).refine((value) => value === "" || LOGIN_PREFIX_REGEX.test(value)).optional(),
  region: z.string().trim().max(80).optional(),
  address: z.string().trim().max(240),
  phone: z.string().trim().max(40),
  email: z.union([z.string().trim().email(), z.literal("")]),
  academicYear: z.string().transform(normalizeAcademicYear).refine(validAcademicYear),
  directorName: z.string().trim().max(120),
  saturdayLessonsEnabled: z.boolean().default(false),
})

const classSchema = z.object({
  grade: z.coerce.number().int().min(1).max(11),
  section: z.enum(CLASS_SECTIONS),
  track: z.enum(["EXACT", "NATURAL"]),
  academicYear: z.string().transform(normalizeAcademicYear).refine(validAcademicYear),
  room: z.string().trim().max(40).default(""),
  isActive: z.boolean().default(true),
})

const subjectSchema = z.object({
  name: z.string().trim().min(2).max(100),
  shortName: z.string().trim().min(2).max(12),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  isActive: z.boolean().default(true),
})

const quickSubjectSchema = z.object({
  name: z.string().trim().min(2).max(100),
  teacherId: z.string().uuid(),
})

const resetPasswordSchema = z.object({
  password: strongPasswordSchema,
})


const subjectColors = ["#2563eb", "#7c3aed", "#0891b2", "#16a34a", "#ea580c", "#db2777", "#0f766e", "#a16207"]

function subjectShortName(name: string) {
  const words = name.normalize("NFKD").replace(/\p{Diacritic}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? []
  const shortName = words.length > 1 ? words.map((word) => word[0]).join("") : (words[0] ?? name).slice(0, 6)
  return shortName.toLocaleUpperCase("uz-UZ").slice(0, 12)
}

function subjectColor(name: string) {
  const index = Array.from(name).reduce((total, character) => total + (character.codePointAt(0) ?? 0), 0) % subjectColors.length
  return subjectColors[index]
}

async function parseBody(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

async function mutationSession(request: Request, roles: Role[]) {
  const auth = await requireSession(request, roles)
  if ("response" in auth) return auth
  if (!verifyCsrf(request, auth.session)) {
    return { response: failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF") } as const
  }
  return auth
}

function mapClass(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    grade: Number(row.grade),
    section: String(row.section),
    name: `${row.grade}-${row.section}`,
    track: String(row.track),
    academicYear: String(row.academic_year),
    room: String(row.room ?? ""),
    isActive: Boolean(row.is_active),
    studentCount: Number(row.student_count ?? 0),
    homeroomTeacherId: row.homeroom_teacher_id ? String(row.homeroom_teacher_id) : null,
    homeroomTeacherName: row.homeroom_teacher_name ? String(row.homeroom_teacher_name) : null,
  }
}

function mapSubject(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    name: String(row.name),
    shortName: String(row.short_name),
    color: String(row.color),
    isActive: Boolean(row.is_active),
  }
}

function validateRoleFields(data: z.infer<typeof userSchema>) {
  if (data.role === "STUDENT" && (!data.classId || !data.studentCode)) {
    return "O‘quvchi uchun sinf va o‘quvchi kodi majburiy."
  }
  if (data.role === "STAFF" && !data.position) {
    return "Ma’muriyat xodimi uchun lavozim majburiy."
  }
  if (data.role === "TEACHER" && data.subjectIds.length === 0) {
    return "O‘qituvchi uchun kamida bitta fan majburiy."
  }
  return null
}

async function validateActiveUserReferences(data: z.infer<typeof userSchema>, sql: TransactionSql | ReturnType<typeof db> = db()) {
  if (data.role === "STUDENT") {
    const [selectedClass] = await sql`SELECT id FROM classes WHERE id = ${data.classId ?? null} AND is_active = TRUE`
    if (!selectedClass) return "Tanlangan sinf faol emas yoki mavjud emas."
  }
  if ((data.role === "TEACHER" || data.role === "STAFF") && data.subjectIds.length > 0) {
    const [state] = await sql`
      SELECT COUNT(*)::int AS count
      FROM subjects
      WHERE id = ANY(${data.subjectIds}::uuid[]) AND is_active = TRUE
    `
    if (Number(state.count) !== data.subjectIds.length) return "Tanlangan fanlardan biri faol emas yoki mavjud emas."
  }
  return null
}

export async function dashboard(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const sql = db()
  const canSeeOperationalMetrics = auth.session.user.role === "ADMIN" || auth.session.user.role === "STAFF" || auth.session.user.role === "COORDINATOR"
  const summaryQuery = canSeeOperationalMetrics ? sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'ACTIVE' AND archived_at IS NULL)::int AS active_users,
      COUNT(*) FILTER (WHERE role = 'STUDENT' AND status = 'ACTIVE' AND archived_at IS NULL)::int AS students,
      COUNT(*) FILTER (WHERE role = 'TEACHER' AND status = 'ACTIVE' AND archived_at IS NULL)::int AS teachers,
      COUNT(*) FILTER (WHERE role = 'STAFF' AND status = 'ACTIVE' AND archived_at IS NULL)::int AS staff,
      COUNT(*) FILTER (WHERE role = 'ADMIN' AND status = 'ACTIVE' AND archived_at IS NULL)::int AS admins,
      (SELECT COUNT(*)::int FROM classes WHERE is_active = TRUE) AS classes,
      EXTRACT(ISODOW FROM NOW() AT TIME ZONE 'Asia/Tashkent')::int AS weekday,
      TO_CHAR(NOW() AT TIME ZONE 'Asia/Tashkent', 'HH24:MI') AS local_time
    FROM users
  ` : sql`
    SELECT
      EXTRACT(ISODOW FROM NOW() AT TIME ZONE 'Asia/Tashkent')::int AS weekday,
      TO_CHAR(NOW() AT TIME ZONE 'Asia/Tashkent', 'HH24:MI') AS local_time
  `

  // Fetch the role-scoped dashboard pieces concurrently. Operational totals
  // are never selected or serialized for non-administrators.
  const [[summary], lessons] = await Promise.all([summaryQuery, sql`
    WITH local_clock AS (
      SELECT
        EXTRACT(ISODOW FROM NOW() AT TIME ZONE 'Asia/Tashkent')::int AS weekday,
        (NOW() AT TIME ZONE 'Asia/Tashkent')::time AS current_time
    )
    SELECT
      c.id AS class_id, c.grade, c.section,
      next_lesson.id AS lesson_id, next_lesson.weekday, next_lesson.period_number,
      next_lesson.start_time, next_lesson.end_time, next_lesson.subject_name,
      next_lesson.teacher_name, next_lesson.co_teacher_name, next_lesson.room,
      next_lesson.lesson_status
    FROM classes c
    CROSS JOIN local_clock clock
    LEFT JOIN LATERAL (
      SELECT
        te.id, te.weekday, ts.period_number,
        COALESCE(te.custom_start_time, ts.start_time) AS start_time,
        COALESCE(te.custom_end_time, ts.end_time) AS end_time,
        s.name AS subject_name, primary_teacher.full_name AS teacher_name,
        secondary_teacher.full_name AS co_teacher_name, te.room,
        CASE
          WHEN te.weekday = clock.weekday
            AND COALESCE(te.custom_start_time, ts.start_time) <= clock.current_time
            AND COALESCE(te.custom_end_time, ts.end_time) > clock.current_time
          THEN 'CURRENT'
          ELSE 'NEXT'
        END AS lesson_status
      FROM timetable_entries te
      JOIN time_slots ts ON ts.id = te.time_slot_id
      JOIN subjects s ON s.id = te.subject_id
      JOIN users primary_teacher ON primary_teacher.id = te.teacher_id
      LEFT JOIN users secondary_teacher ON secondary_teacher.id = te.co_teacher_id
      WHERE te.class_id = c.id
      ORDER BY
        CASE
          WHEN te.weekday = clock.weekday AND COALESCE(te.custom_end_time, ts.end_time) >= clock.current_time THEN 0
          WHEN te.weekday > clock.weekday THEN te.weekday - clock.weekday
          ELSE te.weekday + 7 - clock.weekday
        END,
        CASE
          WHEN te.weekday = clock.weekday
            AND COALESCE(te.custom_start_time, ts.start_time) <= clock.current_time
            AND COALESCE(te.custom_end_time, ts.end_time) > clock.current_time
          THEN 0
          ELSE 1
        END,
        COALESCE(te.custom_start_time, ts.start_time), ts.period_number
      LIMIT 1
    ) next_lesson ON TRUE
    WHERE c.is_active = TRUE
      AND (
        ${auth.session.user.role}::text IN ('ADMIN', 'STAFF', 'COORDINATOR')
        OR (${auth.session.user.role}::text = 'STUDENT' AND c.id = ${auth.session.user.classId ?? null})
        OR (
          ${auth.session.user.role}::text = 'TEACHER'
          AND EXISTS (
            SELECT 1 FROM timetable_entries visible_entry
            WHERE visible_entry.class_id = c.id
              AND (visible_entry.teacher_id = ${auth.session.user.id} OR visible_entry.co_teacher_id = ${auth.session.user.id})
          )
        )
      )
    ORDER BY c.grade, c.section
  `])

  return json({
    metrics: canSeeOperationalMetrics ? {
      activeUsers: Number(summary.active_users),
      students: Number(summary.students),
      teachers: Number(summary.teachers),
      staff: Number(summary.staff),
      admins: Number(summary.admins),
      classes: Number(summary.classes),
    } : null,
    clock: {
      timeZone: "Asia/Tashkent",
      weekday: Number(summary.weekday),
      localTime: String(summary.local_time),
    },
    lessons: lessons.map((row) => ({
      id: row.lesson_id ? String(row.lesson_id) : null,
      weekday: row.weekday == null ? null : Number(row.weekday),
      periodNumber: row.period_number == null ? null : Number(row.period_number),
      startTime: row.start_time ? String(row.start_time).slice(0, 5) : null,
      endTime: row.end_time ? String(row.end_time).slice(0, 5) : null,
      subjectName: row.subject_name ? String(row.subject_name) : null,
      teacherName: row.teacher_name ? String(row.teacher_name) : null,
      coTeacherName: row.co_teacher_name ? String(row.co_teacher_name) : null,
      room: row.room ? String(row.room) : "",
      status: row.lesson_status ? String(row.lesson_status) : "NO_SCHEDULE",
      className: `${row.grade}-${row.section}`,
    })),
  })
}

export async function references(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const sql = db()
  const classesQuery = auth.session.user.role === "STUDENT" ? sql`
      SELECT c.*, COUNT(u.id)::int AS student_count
      FROM classes c LEFT JOIN users u ON u.class_id = c.id AND u.role = 'STUDENT' AND u.status = 'ACTIVE'
      WHERE c.id = ${auth.session.user.classId ?? null}
      GROUP BY c.id ORDER BY c.grade, c.section
    ` : auth.session.user.role === "TEACHER" ? sql`
      SELECT c.*, COUNT(u.id)::int AS student_count
      FROM classes c LEFT JOIN users u ON u.class_id = c.id AND u.role = 'STUDENT' AND u.status = 'ACTIVE'
      WHERE c.id IN (SELECT DISTINCT class_id FROM timetable_entries WHERE teacher_id = ${auth.session.user.id} OR co_teacher_id = ${auth.session.user.id})
      GROUP BY c.id ORDER BY c.grade, c.section
    ` : sql`
      SELECT c.*, COUNT(u.id)::int AS student_count
      FROM classes c LEFT JOIN users u ON u.class_id = c.id AND u.role = 'STUDENT' AND u.status = 'ACTIVE'
      GROUP BY c.id ORDER BY c.grade, c.section
    `
  const [classes, subjects, teachers, timeSlots, schoolSettings, historicalTeachers] = await Promise.all([
    classesQuery,
    sql`SELECT * FROM subjects ORDER BY name`,
    auth.session.user.role === "ADMIN" || auth.session.user.role === "STAFF" || auth.session.user.role === "COORDINATOR" ? sql`
      SELECT u.id, u.full_name,
        COALESCE(ARRAY_AGG(ts.subject_id) FILTER (WHERE ts.subject_id IS NOT NULL), '{}') AS subject_ids
      FROM users u
      LEFT JOIN teacher_subjects ts ON ts.teacher_id = u.id
      WHERE u.status = 'ACTIVE' AND u.archived_at IS NULL
        AND (u.role = 'TEACHER' OR (u.role = 'STAFF' AND EXISTS (SELECT 1 FROM teacher_subjects tsub WHERE tsub.teacher_id = u.id)))
      GROUP BY u.id
      ORDER BY u.full_name
    ` : sql`SELECT NULL::uuid AS id, ''::text AS full_name, '{}'::uuid[] AS subject_ids WHERE FALSE`,
    sql`SELECT id, period_number, start_time, end_time FROM time_slots WHERE period_number BETWEEN 1 AND 12 ORDER BY period_number`,
    sql`SELECT saturday_lessons_enabled FROM schools LIMIT 1`,
    auth.session.user.role === "ADMIN" || auth.session.user.role === "STAFF" || auth.session.user.role === "COORDINATOR"
      ? sql`SELECT id, full_name FROM users WHERE archived_at IS NULL AND (role = 'TEACHER' OR (role = 'STAFF' AND EXISTS (SELECT 1 FROM teacher_subjects ts WHERE ts.teacher_id = users.id))) ORDER BY full_name`
      : Promise.resolve([]),
  ])
  return json({
    xpRules: await sql`SELECT id,label,xp FROM xp_rules WHERE is_active AND category NOT IN ('MANUAL','TEACHER_CHOICE') ORDER BY priority DESC`,
    classes: classes.map(mapClass),
    historicalTeachers: historicalTeachers.map((row) => ({ id: String(row.id), fullName: String(row.full_name) })),
    subjects: subjects.map(mapSubject),
    teachers: teachers.map((row) => ({
      id: String(row.id),
      fullName: String(row.full_name),
      subjectIds: (row.subject_ids as string[]).map(String),
    })),
    timeSlots: timeSlots.map((row) => ({
      id: String(row.id),
      periodNumber: Number(row.period_number),
      startTime: String(row.start_time).slice(0, 5),
      endTime: String(row.end_time).slice(0, 5),
    })),
    saturdayLessonsEnabled: Boolean(schoolSettings[0]?.saturday_lessons_enabled),
  })
}

export async function listUsers(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const url = new URL(request.url)
  const search = (url.searchParams.get("search") ?? "").trim().slice(0, 80)
  const role = url.searchParams.get("role") ?? ""
  const classId = url.searchParams.get("classId") ?? ""
  if (classId && !z.string().uuid().safeParse(classId).success) {
    return failure(400, "Sinf identifikatori noto‘g‘ri.", "VALIDATION_ERROR")
  }
  // Deep link from the "temporary password" notification.
  const temporaryOnly = url.searchParams.get("temporary") === "1"
  const page = Math.max(1, Math.min(10_000, Number(url.searchParams.get("page") ?? 1) || 1))
  const pageSize = 100
  const offset = (page - 1) * pageSize
  // Management may not probe logins through search either.
  const isAdmin = auth.session.user.role === "ADMIN"
  const sql = db()
  const [rows, countRows] = await Promise.all([sql`
    SELECT u.*, c.grade, c.section,
      COALESCE(ARRAY_AGG(ts.subject_id) FILTER (WHERE ts.subject_id IS NOT NULL), '{}') AS subject_ids
    FROM users u
    LEFT JOIN classes c ON c.id = u.class_id
    LEFT JOIN teacher_subjects ts ON ts.teacher_id = u.id
    WHERE u.archived_at IS NULL
      AND (${search}::text = '' OR u.full_name ILIKE ${`%${search}%`} OR (${isAdmin} AND u.username ILIKE ${`%${search}%`}) OR u.student_code ILIKE ${`%${search}%`})
      AND (${role}::text = '' OR u.role = ${role})
      AND (NULLIF(${classId}::text, '')::uuid IS NULL OR u.class_id = NULLIF(${classId}::text, '')::uuid)
      AND (${temporaryOnly}::boolean = FALSE OR (u.must_change_password AND u.status = 'ACTIVE'))
    GROUP BY u.id, c.grade, c.section
    ORDER BY
      CASE WHEN u.role = 'STUDENT' THEN 1 ELSE 0 END,
      CASE u.role WHEN 'ADMIN' THEN 1 WHEN 'STAFF' THEN 2 WHEN 'COORDINATOR' THEN 3 WHEN 'TEACHER' THEN 4 ELSE 5 END,
      c.grade NULLS FIRST, c.section NULLS FIRST, LOWER(u.full_name), u.created_at
    LIMIT ${pageSize} OFFSET ${offset}
  `, sql`
    SELECT COUNT(*)::int AS total FROM users u
    WHERE u.archived_at IS NULL
      AND (${search}::text = '' OR u.full_name ILIKE ${`%${search}%`} OR (${isAdmin} AND u.username ILIKE ${`%${search}%`}) OR u.student_code ILIKE ${`%${search}%`})
      AND (${role}::text = '' OR u.role = ${role})
      AND (NULLIF(${classId}::text, '')::uuid IS NULL OR u.class_id = NULLIF(${classId}::text, '')::uuid)
      AND (${temporaryOnly}::boolean = FALSE OR (u.must_change_password AND u.status = 'ACTIVE'))
  `])
  return json({
    users: rows.map((row) => ({
      ...visibleUser(row, auth.session.user),
      subjectIds: (row.subject_ids as string[]).map(String),
      createdAt: row.created_at,
      lastLoginAt: isAdmin ? row.last_login_at : null,
    })),
    page,
    pageSize,
    total: Number(countRows[0].total),
  })
}

export async function getUser(request: Request, userId: string) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const [user] = await db()`
    SELECT u.*, c.grade, c.section,
      COALESCE(ARRAY_AGG(ts.subject_id) FILTER (WHERE ts.subject_id IS NOT NULL), '{}') AS subject_ids
    FROM users u
    LEFT JOIN classes c ON c.id = u.class_id
    LEFT JOIN teacher_subjects ts ON ts.teacher_id = u.id
    WHERE u.id = ${userId} AND u.archived_at IS NULL
    GROUP BY u.id, c.grade, c.section
    LIMIT 1
  `
  if (!user) return failure(404, "Foydalanuvchi topilmadi.", "NOT_FOUND")
  return json({
    user: {
      ...visibleUser(user, auth.session.user),
      subjectIds: (user.subject_ids as string[]).map(String),
      createdAt: user.created_at,
      lastLoginAt: auth.session.user.role === "ADMIN" ? user.last_login_at : null,
    },
  })
}

export async function createUser(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = userSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Foydalanuvchi ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const roleError = validateRoleFields(parsed.data)
  if (roleError) return failure(400, roleError, "VALIDATION_ERROR")
  if (parsed.data.role === "ADMIN" && !auth.session.user.isSuperAdmin) {
    return failure(403, "Yangi administratorni faqat super admin yarata oladi.", "SUPER_ADMIN_REQUIRED")
  }
  if (normalizeUsername(parsed.data.username) === "admin") return failure(409, "admin logini bosh administrator uchun band.", "RESERVED_USERNAME")
  const referenceError = await validateActiveUserReferences(parsed.data)
  if (referenceError) return failure(400, referenceError, "INVALID_REFERENCE")

  const generatedPassword = parsed.data.password ?? temporaryPassword()
  const passwordHash = await bcrypt.hash(generatedPassword, 12)
  const userId = randomUUID()
  const sql = db()
  try {
    await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN"])
      if (parsed.data.role === "ADMIN") {
        const [actor] = await transaction`SELECT is_super_admin FROM users WHERE id = ${auth.session.user.id}`
        if (!actor?.is_super_admin) {
          throw new AccessError(403, "SUPER_ADMIN_REQUIRED", "Yangi administratorni faqat super admin yarata oladi.")
        }
      }
      const invalid=await validateActiveUserReferences(parsed.data,transaction)
      if(invalid)throw new AccessError(409,'INVALID_REFERENCE',invalid)
      const normalized = normalizeUsername(parsed.data.username)
      if (await usernameTakenAcrossSchools(transaction, normalized, currentSchool().schema)) {
        throw new AccessError(409, "DUPLICATE_USER", "Bu login tizimdagi boshqa akkaunt yoki maktabda allaqachon band.")
      }
      const rolePosition = parsed.data.role === "STAFF"
        ? (parsed.data.position ?? null)
        : parsed.data.role === "COORDINATOR"
          ? (parsed.data.position?.trim() || "Yutuq va sertifikat koordinatori")
          : null
      await transaction`
        INSERT INTO users (
          id, username, full_name, role, status, password_hash, must_change_password,
          class_id, student_code, position, phone, email, created_by
        ) VALUES (
          ${userId}, ${normalized}, ${parsed.data.fullName}, ${parsed.data.role}, ${parsed.data.status},
          ${passwordHash}, TRUE,
          ${parsed.data.role === "STUDENT" ? (parsed.data.classId ?? null) : null},
          ${parsed.data.role === "STUDENT" ? (parsed.data.studentCode ?? null) : null},
          ${rolePosition},
          ${parsed.data.phone}, ${parsed.data.email}, ${auth.session.user.id}
        )
      `
      await writeProfileFields(transaction, userId, parsed.data)
      if (parsed.data.role === "TEACHER" || parsed.data.role === "STAFF") {
        for (const subjectId of parsed.data.subjectIds) {
          await transaction`INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (${userId}, ${subjectId})`
        }
      }
    await audit({
    actorId: auth.session.user.id,
    action: parsed.data.role === "ADMIN" ? "ADMIN_CREATED" : "USER_CREATED",
    targetType: "USER",
    targetId: userId,
    ipAddress: clientIp(request, context),
    metadata: { role: parsed.data.role },
  }, transaction)
    })
  } catch (error) {
    if (error instanceof AccessError) return failure(error.status, error.message, error.code)
    const denied = accountError(error)
    if (denied) return denied
    if (isUniqueViolation(error)) return failure(409, "Bu login yoki o‘quvchi kodi allaqachon mavjud.", "DUPLICATE_USER")
    if (isForeignKeyViolation(error)) return failure(400, "Tanlangan sinf yoki fan topilmadi.", "INVALID_REFERENCE")
    throw error
  }
  
  invalidateCache("public-site")
  return json({ userId, temporaryPassword: generatedPassword }, { status: 201 })
}

export async function updateUser(request: Request, context: unknown, userId: string) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = userSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Foydalanuvchi ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const roleError = validateRoleFields(parsed.data)
  if (roleError) return failure(400, roleError, "VALIDATION_ERROR")
  const referenceError = await validateActiveUserReferences(parsed.data)
  if (referenceError) return failure(400, referenceError, "INVALID_REFERENCE")

  const sql = db()
  const [existing] = await sql`SELECT id, role, status FROM users WHERE id = ${userId} AND archived_at IS NULL`
  if (!existing) return failure(404, "Foydalanuvchi topilmadi.", "NOT_FOUND")
  if (parsed.data.role === "ADMIN" && existing.role !== "ADMIN" && !auth.session.user.isSuperAdmin) {
    return failure(403, "Yangi administratorni faqat super admin tayinlay oladi.", "SUPER_ADMIN_REQUIRED")
  }
  if (existing.role === "ADMIN" && existing.status === "ACTIVE" && (parsed.data.role !== "ADMIN" || parsed.data.status !== "ACTIVE")) {
    const [state] = await sql`SELECT COUNT(*)::int AS count FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'`
    if (Number(state.count) <= 1) return failure(409, "Oxirgi faol administratorni o‘chirib yoki rolini pasaytirib bo‘lmaydi.", "LAST_ADMIN")
  }

  const [scheduleState] = await sql`
    SELECT
      COUNT(*)::int AS lesson_count,
      COUNT(*) FILTER (WHERE NOT (te.subject_id = ANY(${parsed.data.subjectIds}::uuid[])))::int AS unassigned_subject_count,
      (SELECT COUNT(*)::int FROM club_schedule_entries WHERE teacher_id = ${userId} AND is_active) AS club_count
    FROM timetable_entries te
    WHERE te.teacher_id = ${userId} OR te.co_teacher_id = ${userId}
  `
  if ((Number(scheduleState.lesson_count) > 0 || Number(scheduleState.club_count) > 0) && ((parsed.data.role !== "TEACHER" && parsed.data.role !== "STAFF") || parsed.data.status !== "ACTIVE")) {
    return failure(409, "Bu o‘qituvchi dars yoki to‘garak jadvalida ishlatilgan. Avval mashg‘ulotlarni boshqa o‘qituvchiga o‘tkazing.", "TEACHER_IN_SCHEDULE")
  }
  if ((parsed.data.role === "TEACHER" || parsed.data.role === "STAFF") && Number(scheduleState.unassigned_subject_count) > 0) {
    return failure(409, "Jadvalda ishlatilayotgan fanlarni o‘qituvchidan olib tashlab bo‘lmaydi.", "TEACHER_SUBJECT_IN_TIMETABLE")
  }

  const newPasswordHash = parsed.data.password ? await bcrypt.hash(parsed.data.password, 12) : null

  try {
    await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN"])
      const locked = await lockAccountChange(transaction, auth.session.user.id, userId)
      const invalid=await validateActiveUserReferences(parsed.data,transaction)
      if(invalid)throw new AccessError(409,'INVALID_REFERENCE',invalid)
      const normalized = normalizeUsername(parsed.data.username)
      if (await usernameTakenAcrossSchools(transaction, normalized, currentSchool().schema, userId)) {
        throw new AccessError(409, "DUPLICATE_USER", "Bu login tizimdagi boshqa akkaunt yoki maktabda allaqachon band.")
      }
      const [liveSchedule] = await transaction`SELECT
        EXISTS (SELECT 1 FROM timetable_entries WHERE teacher_id = ${userId} OR co_teacher_id = ${userId})
        OR EXISTS (SELECT 1 FROM club_schedule_entries WHERE teacher_id = ${userId} AND is_active) AS used,
        EXISTS (SELECT 1 FROM timetable_entries WHERE (teacher_id = ${userId} OR co_teacher_id = ${userId})
          AND NOT (subject_id = ANY(${parsed.data.subjectIds}::uuid[]))) AS missing_subject`
      if (liveSchedule.used && ((parsed.data.role !== "TEACHER" && parsed.data.role !== "STAFF") || parsed.data.status !== "ACTIVE")) throw new Error("TEACHER_IN_SCHEDULE")
      if ((parsed.data.role === "TEACHER" || parsed.data.role === "STAFF") && liveSchedule.missing_subject) throw new Error("TEACHER_SUBJECT_IN_TIMETABLE")
      if (locked.username === "admin" && (normalized !== "admin" || parsed.data.role !== "ADMIN" || parsed.data.status !== "ACTIVE")) throw new Error("SUPER_ADMIN_PROTECTED")
      if (!locked.is_super_admin && normalized === "admin") throw new Error("SUPER_ADMIN_PROTECTED")
      if (!auth.session.user.isSuperAdmin && locked.role === "ADMIN" && (parsed.data.role !== locked.role || parsed.data.status !== "ACTIVE")) throw new Error("ACCOUNT_FORBIDDEN")
      if (parsed.data.role === "ADMIN" && locked.role !== parsed.data.role) {
        const [actor] = await transaction`SELECT is_super_admin FROM users WHERE id = ${auth.session.user.id}`
        if (!actor?.is_super_admin) {
          throw new AccessError(403, "SUPER_ADMIN_REQUIRED", "Yangi administratorni faqat super admin tayinlay oladi.")
        }
      }
      if (existing.role === "ADMIN" && existing.status === "ACTIVE" && (parsed.data.role !== "ADMIN" || parsed.data.status !== "ACTIVE")) {
        await transaction`SELECT pg_advisory_xact_lock(360002)`
        const [state] = await transaction`SELECT COUNT(*)::int AS count FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'`
        if (Number(state.count) <= 1) throw new Error("LAST_ADMIN")
      }
      const rolePosition = parsed.data.role === "STAFF"
        ? (parsed.data.position ?? null)
        : parsed.data.role === "COORDINATOR"
          ? (parsed.data.position?.trim() || "Yutuq va sertifikat koordinatori")
          : null
      await transaction`
        UPDATE users SET
          username = ${normalized},
          full_name = ${parsed.data.fullName},
          role = ${parsed.data.role},
          status = ${parsed.data.status},
          class_id = ${parsed.data.role === "STUDENT" ? (parsed.data.classId ?? null) : null},
          student_code = ${parsed.data.role === "STUDENT" ? (parsed.data.studentCode ?? null) : null},
          position = ${rolePosition},
          phone = ${parsed.data.phone},
          email = ${parsed.data.email},
          updated_at = NOW()
        WHERE id = ${userId}
      `
      await writeProfileFields(transaction, userId, parsed.data)
      if (newPasswordHash) {
        await transaction`
          UPDATE users SET password_hash = ${newPasswordHash}, must_change_password = TRUE, updated_at = NOW()
          WHERE id = ${userId}
        `
      }
      await transaction`DELETE FROM teacher_subjects WHERE teacher_id = ${userId}`
      if (parsed.data.role === "TEACHER" || parsed.data.role === "STAFF") {
        for (const subjectId of parsed.data.subjectIds) {
          await transaction`INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (${userId}, ${subjectId})`
        }
      }
      if (locked.role !== parsed.data.role || locked.status !== parsed.data.status || locked.username !== normalizeUsername(parsed.data.username) || locked.class_id !== (parsed.data.role === 'STUDENT' ? parsed.data.classId : null) || newPasswordHash) {
        await transaction`DELETE FROM sessions WHERE user_id = ${userId}`
      }
      const [after] = await transaction`SELECT * FROM users WHERE id=${userId}`
      await audit({ actorId: auth.session.user.id, action: 'USER_PROFILE_CHANGED', targetType: 'USER', targetId: userId, metadata: { changes: profileDiff(locked, after) } }, transaction)
    await audit({ actorId: auth.session.user.id, action: "USER_UPDATED", targetType: "USER", targetId: userId, ipAddress: clientIp(request, context), metadata: { role: parsed.data.role, status: parsed.data.status, passwordChanged: Boolean(newPasswordHash) } }, transaction)
    })
  } catch (error) {
    if (error instanceof AccessError) return failure(error.status, error.message, error.code)
    const denied = accountError(error)
    if (denied) return denied
    if ((error as Error).message === "LAST_ADMIN") return failure(409, "Oxirgi faol administratorni o‘chirib yoki rolini pasaytirib bo‘lmaydi.", "LAST_ADMIN")
    if (isUniqueViolation(error)) return failure(409, "Bu login yoki o‘quvchi kodi allaqachon mavjud.", "DUPLICATE_USER")
    if (isForeignKeyViolation(error)) return failure(409, "Bu foydalanuvchi jadvalda ishlatilgan; avval bog‘lanishlarni yangilang.", "USER_IN_USE")
    throw error
  }
  
  invalidateCache("public-site")
  invalidateLeagueCache()
  return json({ message: "Foydalanuvchi yangilandi." })
}

export async function resetUserPassword(request: Request, context: unknown, userId: string) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = resetPasswordSchema.safeParse(await parseBody(request))
  if (!parsed.success) {
    return failure(400, "Parol kamida 12 belgidan iborat bo‘lib, katta-kichik harf, raqam va maxsus belgi saqlashi kerak.", "WEAK_PASSWORD")
  }
  const sql = db()
  const [user] = await sql`SELECT id FROM users WHERE id = ${userId} AND archived_at IS NULL`
  if (!user) return failure(404, "Foydalanuvchi topilmadi.", "NOT_FOUND")
  const passwordHash = await bcrypt.hash(parsed.data.password, 12)
  try { await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN"])
    await lockAccountChange(transaction, auth.session.user.id, userId)
    await transaction`UPDATE users SET password_hash = ${passwordHash}, must_change_password = TRUE, updated_at = NOW() WHERE id = ${userId}`
    await transaction`DELETE FROM sessions WHERE user_id = ${userId}`
  await audit({ actorId: auth.session.user.id, action: "PASSWORD_RESET", targetType: "USER", targetId: userId, ipAddress: clientIp(request, context), metadata: { setByAdmin: true } }, transaction)
    }) } catch (error) { const denied = accountError(error); if (denied) return denied; throw error }
  
  return json({ message: "Yangi parol o‘rnatildi." })
}

export async function deleteUser(request: Request, context: unknown, userId: string) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (userId === auth.session.user.id) return failure(409, "O‘z akkauntingizni o‘chira olmaysiz.", "CANNOT_DELETE_SELF")

  const sql = db()
  const [target] = await sql`SELECT id, role, status, archived_at FROM users WHERE id = ${userId} LIMIT 1`
  if (!target || target.archived_at) return failure(404, "Foydalanuvchi topilmadi.", "NOT_FOUND")
  if (target.role === "ADMIN" && target.status === "ACTIVE") {
    const [state] = await sql`SELECT COUNT(*)::int AS total FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' AND archived_at IS NULL`
    if (Number(state.total) <= 1) return failure(409, "Tizimdagi oxirgi faol administratorni o‘chirib bo‘lmaydi.", "LAST_ADMIN_PROTECTED")
  }

  try { await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN"])
    await lockAccountChange(transaction, auth.session.user.id, userId, true)
    const [schedule] = await transaction`SELECT
      EXISTS (SELECT 1 FROM timetable_entries WHERE teacher_id = ${userId} OR co_teacher_id = ${userId})
      OR EXISTS (SELECT 1 FROM club_schedule_entries WHERE teacher_id = ${userId} AND is_active = TRUE) OR EXISTS(SELECT 1 FROM lesson_substitutions WHERE teacher_id=${userId} AND lesson_date >= (NOW() AT TIME ZONE 'Asia/Tashkent')::date) AS assigned`
    if (schedule.assigned) throw new Error("TEACHER_IN_SCHEDULE")
    await transaction`DELETE FROM sessions WHERE user_id = ${userId}`
    await transaction`
      UPDATE users SET
        username = ${`deleted.${userId}`}, status = 'INACTIVE', archived_at = NOW(), is_super_admin=FALSE,
        phone = '', email = '', updated_at = NOW()
      WHERE id = ${userId}
    `
  await audit({ actorId: auth.session.user.id, action: "USER_DELETED", targetType: "USER", targetId: userId, ipAddress: clientIp(request, context) }, transaction)
    }) } catch (error) { const denied = accountError(error); if (denied) return denied; throw error }
  
  invalidateCache("public-site")
  invalidateLeagueCache()
  return json({ message: "Foydalanuvchi o‘chirildi. Tarixiy jadval va natijalar yaxlitligi saqlandi." })
}

export async function getSchool(request: Request) {
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const sql = db()
  const [school] = await sql`SELECT * FROM schools LIMIT 1`
  if (!school) return failure(404, "Maktab ma’lumotlari topilmadi.", "NOT_FOUND")
  return json({
    school: {
      id: String(school.id),
      name: String(school.name),
      shortName: String(school.short_name),
      loginPrefix: String(school.login_prefix ?? ""),
      region: String(school.region ?? ""),
      address: String(school.address),
      phone: String(school.phone),
      email: String(school.email),
      academicYear: String(school.academic_year),
      directorName: String(school.director_name),
      saturdayLessonsEnabled: Boolean(school.saturday_lessons_enabled),
      updatedAt: school.updated_at,
    },
  })
}

export async function updateSchool(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = schoolSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Maktab ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const sql = db()
  const outcome = await sql.begin(async (sql) => {
    await assertLiveSession(sql, auth.session, ["ADMIN"])
    await sql`SELECT pg_advisory_xact_lock(360002)`
    if (!parsed.data.saturdayLessonsEnabled) {
      const [state] = await sql`SELECT (SELECT COUNT(*) FROM timetable_entries WHERE weekday = 6)
        + (SELECT COUNT(*) FROM club_schedule_entries WHERE weekday = 6 AND is_active) AS total`
      if (Number(state.total) > 0) return "SATURDAY_HAS_LESSONS" as const
    }
    if (parsed.data.loginPrefix !== undefined && await loginPrefixTaken(sql, parsed.data.loginPrefix, currentSchool().id)) {
      return "PREFIX_TAKEN" as const
    }
    const nextRegion = parsed.data.region !== undefined ? parsed.data.region : null
    const nextPrefix = parsed.data.loginPrefix !== undefined ? parsed.data.loginPrefix : null
    await sql`
      UPDATE schools SET
        name = ${parsed.data.name}, short_name = ${parsed.data.shortName},
        login_prefix = COALESCE(${nextPrefix}::text, login_prefix),
        region = COALESCE(${nextRegion}::text, region),
        address = ${parsed.data.address},
        phone = ${parsed.data.phone}, email = ${parsed.data.email}, academic_year = ${parsed.data.academicYear},
        director_name = ${parsed.data.directorName}, saturday_lessons_enabled = ${parsed.data.saturdayLessonsEnabled},
        updated_by = ${auth.session.user.id}, updated_at = NOW()
    `
    const [registry] = await sql`SELECT to_regclass('public.school_registry') IS NOT NULL AS ready`
    if (registry.ready) {
      await sql`UPDATE public.school_registry SET name=${parsed.data.name}, region=COALESCE(${nextRegion}::text, region), login_prefix=COALESCE(${nextPrefix}::text, login_prefix) WHERE id=${currentSchool().id}`
    }
    await audit({ actorId: auth.session.user.id, action: "SCHOOL_UPDATED", targetType: "SCHOOL", ipAddress: clientIp(request, context) }, sql)
    return "OK" as const
  })
  if (outcome === "SATURDAY_HAS_LESSONS") return failure(409, "Shanba jadvalida dars yoki faol to‘garak mavjud. Avval ularni yangilang.", "SATURDAY_HAS_LESSONS")
  if (outcome === "PREFIX_TAKEN") return failure(409, "Bu login prefiksi boshqa maktabga biriktirilgan.", "LOGIN_PREFIX_TAKEN")

  invalidateCache("public-site")
  invalidateCache("public-timetable")
  return json({ message: "Maktab ma’lumotlari saqlandi." })
}

export async function listClasses(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const sql = db()
  const rows = await sql`
    SELECT c.*, homeroom.full_name AS homeroom_teacher_name, COUNT(u.id)::int AS student_count
    FROM classes c
    LEFT JOIN users homeroom ON homeroom.id = c.homeroom_teacher_id
    LEFT JOIN users u ON u.class_id = c.id AND u.role = 'STUDENT' AND u.status = 'ACTIVE'
    GROUP BY c.id, homeroom.full_name ORDER BY c.grade, c.section
  `
  return json({ classes: rows.map(mapClass) })
}

const classTeacherSchema = z.object({ teacherId: z.string().uuid().nullable() })

/*
 * Bulk temporary passwords (a class sheet, the staff list) change many accounts
 * before the list reaches the admin. If that response is lost, issuing again
 * would reset everyone a second time. So each issue carries an operation id; the
 * list is kept for BATCH_MINUTES in credential_batches, encrypted with a key
 * derived from the admin's own password (which every call re-checks), and a
 * repeated call with the same id returns that list instead of new passwords.
 */
const BATCH_MINUTES = 15
const credentialBase = { currentPassword: z.string().min(1).max(256), operationId: z.string().uuid() }

function sealBatch(password: string, data: unknown) {
  const salt = randomBytes(16), iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", scryptSync(password, salt, 32), iv)
  const body = Buffer.concat([cipher.update(JSON.stringify(data), "utf8"), cipher.final()])
  return Buffer.concat([salt, iv, cipher.getAuthTag(), body])
}

function openBatch(password: string, sealed: Buffer): unknown {
  try {
    const decipher = createDecipheriv("aes-256-gcm", scryptSync(password, sealed.subarray(0, 16), 32), sealed.subarray(16, 28))
    decipher.setAuthTag(sealed.subarray(28, 44))
    return JSON.parse(Buffer.concat([decipher.update(sealed.subarray(44)), decipher.final()]).toString("utf8"))
  } catch {
    return null
  }
}

/** A list already issued under this operation id, or null when there is none. */
async function issuedBatch(actorId: string, operationId: string, scope: string, password: string) {
  await db()`UPDATE credential_batches SET payload=NULL WHERE expires_at < NOW() AND payload IS NOT NULL`
  const [saved] = await db()`SELECT scope, payload, expires_at <= NOW() AS expired FROM credential_batches WHERE id = ${operationId} AND actor_id = ${actorId}`
  if (!saved) return null
  if (saved.expired || saved.payload == null) return failure(409, "Ro‘yxatni qayta olish muddati tugagan. Parollar qayta almashtirilmadi. Yangi ro‘yxat kerak bo‘lsa, yangi amalni alohida boshlang.", "OPERATION_EXPIRED")
  const data = saved.scope === scope ? openBatch(password, Buffer.from(saved.payload)) : null
  return data ? json(data) : failure(409, "Bu amal identifikatori boshqa ro‘yxat uchun ishlatilgan. Oynani qayta oching.", "OPERATION_REUSED")
}

type IssuedAccount = { id: string; role: string; hash: string }

/**
 * Writes the new passwords, ends the accounts' sessions and stores the sealed list, all
 * in one transaction. A concurrent call with the same id loses the insert and gets the
 * stored list back instead.
 */
async function commitBatch(input: {
  auth: { session: Parameters<typeof assertLiveSession>[1] }; operationId: string; scope: string; password: string
  accounts: IssuedAccount[]; result: unknown; audit: Parameters<typeof audit>[0]
}) {
  try {
    await db().begin(async (transaction) => {
      await assertLiveSession(transaction, input.auth.session, ["ADMIN"])
      await transaction`INSERT INTO credential_batches (id, actor_id, scope, payload, expires_at)
        VALUES (${input.operationId}, ${input.auth.session.user.id}, ${input.scope}, ${sealBatch(input.password, input.result)},
          NOW() + make_interval(mins => ${BATCH_MINUTES}))`
      for (const account of input.accounts) {
        await transaction`UPDATE users SET password_hash = ${account.hash}, must_change_password = TRUE, updated_at = NOW()
          WHERE id = ${account.id} AND role = ${account.role} AND status = 'ACTIVE' AND archived_at IS NULL AND NOT is_super_admin`
        await transaction`DELETE FROM sessions WHERE user_id = ${account.id}`
      }
      await audit(input.audit, transaction)
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      return await issuedBatch(input.auth.session.user.id, input.operationId, input.scope, input.password)
        ?? failure(409, "Ro‘yxat tayyorlanmadi. Qayta urinib ko‘ring.", "OPERATION_CONFLICT")
    }
    const denied = accountError(error)
    if (denied) return denied
    throw error
  }
  return json(input.result)
}

// Cost 10, not 12: these passwords must be replaced at first sign-in, and at cost 12
// a whole staff list took longer than the browser waited.
const hashTemporary = (password: string) => bcrypt.hash(password, 10)

const classCredentialsSchema = z.object(credentialBase)

/**
 * Hands the admin a printable list of sign-in details for one class.
 * Stored passwords cannot be read back, so each pupil gets a fresh temporary one
 * and must change it at first sign-in; their open sessions end straight away.
 */
export async function classCredentials(request: Request, context: unknown, classId: string) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = classCredentialsSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Tasdiqlash uchun parolingizni kiriting.", "VALIDATION_ERROR")
  if (!await reauthenticateUser(auth.session.user.id, parsed.data.currentPassword)) {
    return failure(403, "Amaldagi parolingiz noto‘g‘ri.", "INVALID_CURRENT_PASSWORD")
  }
  const scope = `class:${classId}`
  const repeated = await issuedBatch(auth.session.user.id, parsed.data.operationId, scope, parsed.data.currentPassword)
  if (repeated) return repeated
  const sql = db()
  const [classRecord] = await sql`SELECT id, grade, section FROM classes WHERE id = ${classId}`
  if (!classRecord) return failure(404, "Sinf topilmadi.", "NOT_FOUND")
  const students = await sql`SELECT id, full_name, username FROM users
    WHERE class_id = ${classId} AND role = 'STUDENT' AND status = 'ACTIVE' AND archived_at IS NULL
    ORDER BY full_name`
  if (students.length === 0) return failure(409, "Bu sinfda faol o‘quvchi yo‘q.", "EMPTY_CLASS")

  const issued = await Promise.all(students.map(async (student) => {
    const password = printablePassword()
    return { id: String(student.id), role: "STUDENT", fullName: String(student.full_name), username: String(student.username), password, hash: await hashTemporary(password) }
  }))
  return commitBatch({
    auth, operationId: parsed.data.operationId, scope, password: parsed.data.currentPassword, accounts: issued,
    result: {
      className: `${classRecord.grade}-${classRecord.section}`,
      issuedAt: new Date().toISOString(),
      students: issued.map(({ fullName, username, password }) => ({ fullName, username, password })),
    },
    audit: {
      actorId: auth.session.user.id, action: "CLASS_CREDENTIALS_ISSUED", targetType: "CLASS", targetId: classId,
      ipAddress: clientIp(request, context), metadata: { students: issued.length, operationId: parsed.data.operationId },
    },
  })
}

const staffCredentialsSchema = z.object({
  ...credentialBase,
  roles: z.array(z.enum(["TEACHER", "STAFF"])).min(1).max(2).transform((roles) => [...new Set(roles)].sort()),
})

/**
 * One printable list of sign-in details for every teacher and/or school
 * management account. Stored passwords cannot be read back, so each person
 * gets a fresh temporary one, must change it at first sign-in, and their open
 * sessions end. Administrators (and the caller) are never included; the admin
 * confirms with their own password first.
 */
export async function staffCredentials(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = staffCredentialsSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Kimlar uchun ekanini tanlang va parolingizni kiriting.", "VALIDATION_ERROR")
  if (!await reauthenticateUser(auth.session.user.id, parsed.data.currentPassword)) {
    return failure(403, "Amaldagi parolingiz noto‘g‘ri.", "INVALID_CURRENT_PASSWORD")
  }
  const scope = `staff:${parsed.data.roles.join(",")}`
  const repeated = await issuedBatch(auth.session.user.id, parsed.data.operationId, scope, parsed.data.currentPassword)
  if (repeated) return repeated
  const sql = db()
  const people = await sql`SELECT id, full_name, username, role, position FROM users
    WHERE role = ANY(${parsed.data.roles}::text[]) AND status = 'ACTIVE' AND archived_at IS NULL
      AND NOT is_super_admin AND id <> ${auth.session.user.id}
    ORDER BY CASE role WHEN 'STAFF' THEN 0 ELSE 1 END, full_name`
  if (people.length === 0) return failure(409, "Tanlangan guruhda faol akkaunt yo‘q.", "EMPTY_GROUP")

  const issued = await Promise.all(people.map(async (person) => {
    const password = printablePassword()
    return {
      id: String(person.id), fullName: String(person.full_name), username: String(person.username), role: String(person.role),
      position: person.position ? String(person.position) : "", password, hash: await hashTemporary(password),
    }
  }))
  return commitBatch({
    auth, operationId: parsed.data.operationId, scope, password: parsed.data.currentPassword, accounts: issued,
    result: {
      issuedAt: new Date().toISOString(),
      people: issued.map(({ fullName, username, role, position, password }) => ({ fullName, username, role, position, password })),
    },
    audit: {
      actorId: auth.session.user.id, action: "STAFF_CREDENTIALS_ISSUED", targetType: "SYSTEM", targetId: parsed.data.roles.join(","),
      ipAddress: clientIp(request, context), metadata: { roles: parsed.data.roles, accounts: issued.length, operationId: parsed.data.operationId },
    },
  })
}

/** Management assigns (or clears) the class teacher who enters the class’s certificates. */
export async function setClassTeacher(request: Request, context: unknown, classId: string) {
  const auth = await mutationSession(request, ["ADMIN", "STAFF"])
  if ("response" in auth) return auth.response
  const parsed = classTeacherSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Sinf rahbarini tanlang.", "VALIDATION_ERROR")
  const teacherId = parsed.data.teacherId
  return db().begin(async (sql) => {
    await assertLiveSession(sql, auth.session, ["ADMIN", "STAFF"])
    const [current] = await sql`SELECT homeroom_teacher_id, grade, section FROM classes WHERE id = ${classId} AND is_active FOR UPDATE`
    if (!current) return failure(404, "Faol sinf topilmadi.", "NOT_FOUND")
    if (teacherId) {
      const [teacher] = await sql`SELECT 1 FROM users WHERE id = ${teacherId} AND role = 'TEACHER' AND status = 'ACTIVE' AND archived_at IS NULL`
      if (!teacher) return failure(400, "Sinf rahbari faol ustoz bo‘lishi kerak.", "INVALID_TEACHER")
    }
    await sql`UPDATE classes SET homeroom_teacher_id = ${teacherId}, updated_at = NOW() WHERE id = ${classId}`
    await audit({
      actorId: auth.session.user.id, action: "CLASS_TEACHER_ASSIGNED", targetType: "CLASS", targetId: classId, ipAddress: clientIp(request, context),
      metadata: { className: `${current.grade}-${current.section}`, previousTeacherId: current.homeroom_teacher_id ?? null, teacherId },
    }, sql)
    return json({ id: classId, homeroomTeacherId: teacherId, message: teacherId ? "Sinf rahbari biriktirildi." : "Sinf rahbari olib tashlandi." })
  })
}

export async function createClass(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = classSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Sinf ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const id = randomUUID()
  const track = parsed.data.track
  return db().begin(async sql => {
    await assertLiveSession(sql, auth.session, ['ADMIN'])

  try {
    await sql`
      INSERT INTO classes (id, grade, section, track, academic_year, room, is_active)
      VALUES (${id}, ${parsed.data.grade}, ${parsed.data.section}, ${track}, ${parsed.data.academicYear}, ${parsed.data.room}, ${parsed.data.isActive})
    `
  } catch (error) {
    if (isUniqueViolation(error)) return failure(409, "Bu sinf ushbu o‘quv yilida allaqachon mavjud.", "DUPLICATE_CLASS")
    throw error
  }
  await audit({ actorId: auth.session.user.id, action: "CLASS_CREATED", targetType: "CLASS", targetId: id, ipAddress: clientIp(request, context) }, sql)
  invalidateCache("public-site")
  invalidateCache("public-timetable")
  return json({ id }, { status: 201 })

  })
}

export async function updateClass(request: Request, context: unknown, classId: string) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = classSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Sinf ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const track = parsed.data.track
  return db().begin(async sql => {
    await assertLiveSession(sql, auth.session, ['ADMIN'])

  const [existing] = await sql`SELECT grade, section, academic_year, is_active FROM classes WHERE id = ${classId} LIMIT 1`
  if (!existing) return failure(404, "Sinf topilmadi.", "NOT_FOUND")
  const [usage] = await sql`
    SELECT
      COUNT(*) FILTER (WHERE u.role = 'STUDENT' AND u.status = 'ACTIVE')::int AS active_students,
      COUNT(*) FILTER (WHERE u.role = 'STUDENT')::int AS all_students,
      (SELECT COUNT(*)::int FROM class_enrollment_history WHERE class_id = ${classId}) AS historical_students,
      (SELECT COUNT(*)::int FROM timetable_entries WHERE class_id = ${classId}) AS lesson_count,
      (SELECT COUNT(*)::int FROM club_schedule_entries WHERE class_id = ${classId}) AS club_count
    FROM users u WHERE u.class_id = ${classId}
  `
  const identityChanged = Number(existing.grade) !== parsed.data.grade
    || String(existing.section) !== parsed.data.section
    || String(existing.academic_year) !== parsed.data.academicYear
  if (identityChanged && (Number(usage.all_students) > 0 || Number(usage.historical_students) > 0 || Number(usage.lesson_count) > 0 || Number(usage.club_count) > 0)) {
    return failure(409, "Tarix saqlanishi uchun band sinfning yil yoki nomini o‘zgartirib bo‘lmaydi. Yangi o‘quv yili uchun yangi sinf yarating.", "CLASS_HISTORY_PROTECTED")
  }
  if (!parsed.data.isActive && Number(usage.active_students) > 0) {
    return failure(409, "Faol o‘quvchilari bor sinfni nofaol qilib bo‘lmaydi. Avval o‘quvchilarni boshqa sinfga o‘tkazing.", "CLASS_HAS_ACTIVE_STUDENTS")
  }
  try {
    const result = await sql`
      UPDATE classes SET grade = ${parsed.data.grade}, section = ${parsed.data.section}, track = ${track},
        academic_year = ${parsed.data.academicYear}, room = ${parsed.data.room}, is_active = ${parsed.data.isActive}, updated_at = NOW()
      WHERE id = ${classId} RETURNING id
    `
    if (result.length === 0) return failure(404, "Sinf topilmadi.", "NOT_FOUND")
  } catch (error) {
    if (isUniqueViolation(error)) return failure(409, "Bu sinf ushbu o‘quv yilida allaqachon mavjud.", "DUPLICATE_CLASS")
    throw error
  }
  await audit({ actorId: auth.session.user.id, action: "CLASS_UPDATED", targetType: "CLASS", targetId: classId, ipAddress: clientIp(request, context) }, sql)
  invalidateCache("public-site")
  invalidateCache("public-timetable")
  invalidateLeagueCache()
  return json({ message: "Sinf yangilandi." })

  })
}

export async function listSubjects(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  const rows = await db()`SELECT * FROM subjects ORDER BY name`
  return json({ subjects: rows.map(mapSubject) })
}

export async function createSubject(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = subjectSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Fan ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const id = randomUUID()
  return db().begin(async sql => {
    await assertLiveSession(sql, auth.session, ['ADMIN'])
try {
    await sql`INSERT INTO subjects (id, name, short_name, color, is_active) VALUES (${id}, ${parsed.data.name}, ${parsed.data.shortName}, ${parsed.data.color}, ${parsed.data.isActive})`
  } catch (error) {
    if (isUniqueViolation(error)) return failure(409, "Bu fan allaqachon mavjud.", "DUPLICATE_SUBJECT")
    throw error
  }
  await audit({ actorId: auth.session.user.id, action: "SUBJECT_CREATED", targetType: "SUBJECT", targetId: id, ipAddress: clientIp(request, context) }, sql)
  invalidateCache("public-site")
  return json({ id }, { status: 201 })

  })
}

export async function createQuickSubject(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN", "STAFF"])
  if ("response" in auth) return auth.response
  const parsed = quickSubjectSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Fan nomi va o‘qituvchini tekshiring.", "VALIDATION_ERROR")

  const sql = db()
  const [teacher] = await sql`
    SELECT id FROM users
    WHERE id = ${parsed.data.teacherId}
      AND (role = 'TEACHER' OR (role = 'STAFF' AND EXISTS (SELECT 1 FROM teacher_subjects ts WHERE ts.teacher_id = users.id)))
      AND status = 'ACTIVE' AND archived_at IS NULL
  `
  if (!teacher) return failure(404, "Tanlangan o‘qituvchi topilmadi yoki faol emas.", "TEACHER_NOT_FOUND")

  let created = false
  const subject = await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN", "STAFF"])
    let [row] = await transaction`
      SELECT * FROM subjects
      WHERE LOWER(name) = LOWER(${parsed.data.name})
      LIMIT 1
    `
    if (!row) {
      const id = randomUUID()
      ;[row] = await transaction`
        INSERT INTO subjects (id, name, short_name, color, is_active)
        VALUES (${id}, ${parsed.data.name}, ${subjectShortName(parsed.data.name)}, ${subjectColor(parsed.data.name)}, TRUE)
        ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
        RETURNING *
      `
      created = true
    }
    if (!row.is_active) throw new Error('INACTIVE_SUBJECT')
    await transaction`
      INSERT INTO teacher_subjects (teacher_id, subject_id)
      VALUES (${parsed.data.teacherId}, ${row.id})
      ON CONFLICT (teacher_id, subject_id) DO NOTHING
    `
    await audit({
    actorId: auth.session.user.id,
    action: created ? "SUBJECT_QUICK_CREATED" : "SUBJECT_ASSIGNED_TO_TEACHER",
    targetType: "SUBJECT",
    targetId: String(row.id),
    ipAddress: clientIp(request, context),
    metadata: { teacherId: parsed.data.teacherId },
  }, transaction)
    return row
  })

  
  invalidateCache("public-site")
  return json({ subject: mapSubject(subject), created }, { status: created ? 201 : 200 })
}

export async function updateSubject(request: Request, context: unknown, subjectId: string) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const parsed = subjectSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Fan ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  return db().begin(async sql => {
    await assertLiveSession(sql, auth.session, ['ADMIN'])
try {
    const rows = await sql`
      UPDATE subjects SET name = ${parsed.data.name}, short_name = ${parsed.data.shortName}, color = ${parsed.data.color},
        is_active = ${parsed.data.isActive}, updated_at = NOW()
      WHERE id = ${subjectId} RETURNING id
    `
    if (rows.length === 0) return failure(404, "Fan topilmadi.", "NOT_FOUND")
  } catch (error) {
    if (isUniqueViolation(error)) return failure(409, "Bu fan allaqachon mavjud.", "DUPLICATE_SUBJECT")
    throw error
  }
  await audit({ actorId: auth.session.user.id, action: "SUBJECT_UPDATED", targetType: "SUBJECT", targetId: subjectId, ipAddress: clientIp(request, context) }, sql)
  invalidateCache("public-site")
  invalidateCache("public-timetable")
  return json({ message: "Fan yangilandi." })

  })
}

export async function listBackups(request: Request) {
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const rows = await db()`
    SELECT b.*, u.username AS requested_by_username
    FROM backups b JOIN users u ON u.id = b.requested_by
    ORDER BY b.created_at DESC LIMIT 50
  `
  const backupDir = auth.session.user.isGlobalAdmin && currentSchool().schema === "public" ? selfHostedBackupDir() : undefined
  const dumps = backupDir ? await listDumps(backupDir) : []
  return json({
    mode: backupDir ? "SERVER" : "NETLIFY",
    automaticBackups: backupDir ? recentEnough(dumps[0]) : process.env.NETLIFY_DATABASE_AUTOMATED_BACKUPS === "true",
    latestCopy: dumps[0] ?? null,
    copies: dumps,
    backups: rows.map((row) => ({
      id: String(row.id),
      status: String(row.status),
      requestedBy: String(row.requested_by_username),
      providerReference: row.provider_reference ? String(row.provider_reference) : null,
      message: String(row.message),
      createdAt: row.created_at,
      completedAt: row.completed_at,
    })),
  })
}

export async function createBackup(request: Request, context: unknown) {
  const auth = await mutationSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!auth.session.user.isGlobalAdmin || currentSchool().schema !== "public") return failure(403, "Bu amal uchun ruxsatingiz yo‘q.", "FORBIDDEN")
  const sql = db()
  const id = randomUUID()
  const siteId = process.env.NETLIFY_SITE_ID
  const token = process.env.NETLIFY_API_TOKEN
  await sql`INSERT INTO backups (id, requested_by, status) VALUES (${id}, ${auth.session.user.id}, 'REQUESTED')`

  if (selfHostedBackupDir()) {
    const result = await runBackupScript()
    if (!result.ok) {
      // The answer only says "check the server log", so the reason has to be there.
      console.error("INTILSCHOOL backup failed", { message: result.message })
      await sql`UPDATE backups SET status = 'FAILED', message = ${result.message.slice(0, 500)}, completed_at = NOW() WHERE id = ${id}`
      await audit({ actorId: auth.session.user.id, action: "BACKUP_CREATED", targetType: "BACKUP", targetId: id, result: "FAILURE", ipAddress: clientIp(request, context) })
      return failure(502, "Zaxira nusxa olinmadi. Server jurnalini tekshiring.", "BACKUP_FAILED")
    }
    await sql`UPDATE backups SET status = 'COMPLETED', provider_reference = ${result.file}, message = 'Zaxira nusxa serverga saqlandi.', completed_at = NOW() WHERE id = ${id}`
    await audit({ actorId: auth.session.user.id, action: "BACKUP_CREATED", targetType: "BACKUP", targetId: id, ipAddress: clientIp(request, context), metadata: { file: result.file, size: result.size } })
    return json({ id, status: "COMPLETED", message: "Zaxira nusxa serverga saqlandi." }, { status: 201 })
  }

  if (!siteId || !token) {
    const message = "Manual snapshot uchun NETLIFY_API_TOKEN sozlanmagan. Operatsion JSON eksportdan foydalaning yoki provider backup rejasini alohida yoqing."
    await sql`UPDATE backups SET status = 'NEEDS_CONFIGURATION', message = ${message}, completed_at = NOW() WHERE id = ${id}`
    await audit({ actorId: auth.session.user.id, action: "BACKUP_REQUESTED", targetType: "BACKUP", targetId: id, result: "FAILURE", ipAddress: clientIp(request, context), metadata: { reason: "missing_configuration" } })
    return json({ id, status: "NEEDS_CONFIGURATION", message })
  }

  try {
    const response = await fetch(`https://api.netlify.com/api/v1/sites/${encodeURIComponent(siteId)}/database/snapshot`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: "{}",
    })
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>
    if (!response.ok) throw new Error(String(payload.message ?? `Netlify API ${response.status}`))
    const providerReference = String(payload.id ?? payload.snapshot_id ?? "")
    await sql`UPDATE backups SET status = 'COMPLETED', provider_reference = ${providerReference}, message = 'Snapshot yaratildi.', completed_at = NOW() WHERE id = ${id}`
    await audit({ actorId: auth.session.user.id, action: "BACKUP_CREATED", targetType: "BACKUP", targetId: id, ipAddress: clientIp(request, context), metadata: { providerReference } })
    return json({ id, status: "COMPLETED", message: "Xavfsiz snapshot yaratildi." }, { status: 201 })
  } catch (error) {
    const message = (error as Error).message.slice(0, 500)
    await sql`UPDATE backups SET status = 'FAILED', message = ${message}, completed_at = NOW() WHERE id = ${id}`
    await audit({ actorId: auth.session.user.id, action: "BACKUP_CREATED", targetType: "BACKUP", targetId: id, result: "FAILURE", ipAddress: clientIp(request, context) })
    return failure(502, "Netlify snapshot yaratilmadi. Sozlamalarni tekshiring.", "BACKUP_FAILED")
  }
}

async function exportOptionalRows(sql: ReturnType<typeof db>, table: string) {
  if (!await hasTable(table, sql)) return []
  return sql.unsafe(`SELECT * FROM ${table}`)
}

/** Conduct nomination tables arrive with migration 0026. */
async function exportConductTables(sql: ReturnType<typeof db>) {
  if (!await hasTable("conduct_nominations")) return [[], []] as const
  return [sql`SELECT * FROM conduct_nominators`, sql`SELECT * FROM conduct_nominations`] as const
}

/** Skills tables arrive with migration 0024; an older database exports them as empty lists. */
async function exportSkillTables(sql: ReturnType<typeof db>) {
  if (!await hasTable("certificates")) return [[], [], [], [], []] as const
  const [holderColumn] = await sql`SELECT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'certificates' AND column_name = 'holder_id') AS present`
  const holder = holderColumn?.present ? sql`holder_id, xp_suggested, xp_awarded, xp_note, achievement_id, revoked_by, revoked_at, revoke_reason,` : sql`student_id AS holder_id,`
  return [
    sql`SELECT * FROM skill_domains`,
    sql`SELECT * FROM skills`,
    sql`SELECT * FROM certificate_types`,
    sql`SELECT id, ${holder} type_id, title, issuer, result, credential_id, issued_on, expires_on, status, review_note, submitted_by, reviewed_by, reviewed_at, created_at, updated_at FROM certificates`,
    sql`SELECT * FROM skill_assessments`,
  ] as const
}

export async function exportData(request: Request, context: unknown) {
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const sql = db()
  const [
    school, users, classes, subjects, teacherSubjects, timeSlots, bellScheduleSettings, timetable, clubSchedule,
    xpRules, achievements, teacherChoices, teacherAwards, attendance, library, subjectMonths,
    podcastEpisodes, newsPosts, teamMembers,
    schoolVacations, publicSiteSettings, publicTeacherProfiles, schoolRequests,
    lessonSubstitutions, lessonAttendance, academicRollovers, enrollmentHistory, lessonOccurrences, xpReceipts,
    skillDomains, skills, certificateTypes, certificates, skillAssessments,
    conductNominators, conductNominations,
  ] = await Promise.all([
    sql`SELECT id, name, short_name, address, phone, email, academic_year, director_name, saturday_lessons_enabled, updated_at FROM schools`,
    sql`SELECT id, username, full_name, role, status, class_id, student_code, position, phone, email, created_at, updated_at FROM users`,
    sql`SELECT * FROM classes`,
    sql`SELECT * FROM subjects`,
    sql`SELECT * FROM teacher_subjects`,
    sql`SELECT * FROM time_slots`,
    sql`SELECT * FROM bell_schedule_settings`,
    sql`SELECT id, class_id, subject_id, teacher_id, co_teacher_id, weekday, time_slot_id, custom_start_time, custom_end_time, room, created_at, updated_at FROM timetable_entries`,
    sql`SELECT * FROM club_schedule_entries`,
    sql`SELECT * FROM xp_rules`,
    sql`SELECT id, student_id, rule_id, subject_id, title, details, month_key, achievement_date, xp, status, awarded_by, approved_by, evidence_reference, image_url, metadata, created_at, updated_at FROM student_achievements`,
    sql`SELECT * FROM teacher_choices`,
    sql`SELECT * FROM teacher_awards`,
    sql`SELECT * FROM attendance_summaries`,
    sql`SELECT * FROM library_summaries`,
    sql`SELECT * FROM subject_months`,
    sql`SELECT * FROM podcast_episodes`,
    sql`SELECT * FROM news_posts`,
    sql`SELECT * FROM team_members`,
    exportOptionalRows(sql, "school_vacations"),
    exportOptionalRows(sql, "public_site_settings"),
    exportOptionalRows(sql, "public_teacher_profiles"),
    exportOptionalRows(sql, "school_requests"),
    exportOptionalRows(sql, "lesson_substitutions"),
    exportOptionalRows(sql, "lesson_attendance"),
    exportOptionalRows(sql, "academic_rollovers"),
    exportOptionalRows(sql, "class_enrollment_history"),
    exportOptionalRows(sql, "lesson_occurrences"),
    exportOptionalRows(sql, "xp_receipts"),
    ...(await exportSkillTables(sql)),
    ...(await exportConductTables(sql)),
  ])
  await audit({ actorId: auth.session.user.id, action: "DATA_EXPORTED", targetType: "BACKUP", ipAddress: clientIp(request, context) })
  const backup = {
    format: "intilschool-operational-export",
    schemaVersion: 8,
    exportedAt: new Date().toISOString(),
    notice: "Parol hashlar, sessiyalar va xavfsizlik tokenlari eksportga kiritilmagan.",
    data: {
      school, users, classes, subjects, teacherSubjects, timeSlots, bellScheduleSettings, timetable, clubSchedule,
      xpRules, achievements, teacherChoices, teacherAwards, attendance, library, subjectMonths,
      podcastEpisodes, newsPosts, teamMembers,
      schoolVacations, publicSiteSettings, publicTeacherProfiles, schoolRequests,
      lessonSubstitutions, lessonAttendance, academicRollovers, enrollmentHistory, lessonOccurrences, xpReceipts,
      skillDomains, skills, certificateTypes, certificates, skillAssessments,
      conductNominators, conductNominations,
    },
  }
  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="intilschool-export-${new Date().toISOString().slice(0, 10)}.json"`,
      "Cache-Control": "no-store",
    },
  })
}
