import { z } from "zod"

import { dateOnly, schoolDate } from "../../shared/school-date"
import { EXPIRING_WINDOW_DAYS, MANUAL_ASSESSMENT_SOURCES, MAX_ASSESSMENT_AGE_DAYS, addDays, daysBetween } from "../../shared/skills"
import { certificateSelect, mapCertificate } from "./certificate-handlers"
import { boundedBody, operationsAuth } from "./operations-common"
import { cached } from "./response-cache"
import { hasTable } from "./schema-probe"
import { assertLiveSession, audit, clientIp, db, failure, json, type SessionUser } from "./server"

type Sql = ReturnType<typeof db>

const isManagement = (user: SessionUser) => user.role === "ADMIN" || user.role === "STAFF" || user.role === "COORDINATOR"

export async function skillsReady() {
  for (const table of ["skill_domains", "skills", "certificate_types", "certificates", "skill_assessments"]) {
    if (!await hasTable(table)) return false
  }
  return true
}

const notReady = () => failure(503, "Ko‘nikmalar va sertifikatlar bo‘limi uchun 0024 migratsiyasini qo‘llash kerak.", "MIGRATION_REQUIRED")

/**
 * Management sees every student, a teacher the students of classes they
 * teach or lead as class teacher, a student only themself. Anything else answers "not found" so the
 * API never confirms that a student exists to someone who may not see them.
 */
export async function canViewStudent(sql: Sql, viewer: SessionUser, studentId: string) {
  if (isManagement(viewer)) return true
  if (viewer.role === "STUDENT") return viewer.id === studentId
  if (viewer.role !== "TEACHER") return false
  const [row] = await sql`SELECT 1 FROM users student
    WHERE student.id = ${studentId} AND student.role = 'STUDENT' AND (
      EXISTS (SELECT 1 FROM classes c WHERE c.id = student.class_id AND c.homeroom_teacher_id = ${viewer.id})
      OR EXISTS (SELECT 1 FROM timetable_entries lesson WHERE lesson.class_id = student.class_id
        AND (lesson.teacher_id = ${viewer.id} OR lesson.co_teacher_id = ${viewer.id})))
    LIMIT 1`
  return Boolean(row)
}

export async function skillsFramework(request: Request) {
  const auth = await operationsAuth(request)
  if ("response" in auth) return auth.response
  if (!await skillsReady()) return notReady()
  // Reference data that changes only with a migration: one query per process every five minutes.
  return json(await cached("skills:framework", 5 * 60_000, loadFramework))
}

async function loadFramework() {
  const sql = db()
  const [domains, skills, types] = await Promise.all([
    sql`SELECT id, code, name, description, color FROM skill_domains WHERE is_active ORDER BY sort_order, name`,
    sql`SELECT id, domain_id, code, name, description FROM skills WHERE is_active ORDER BY sort_order, name`,
    sql`SELECT t.id, t.code, t.name, t.category, t.level_hint, t.validity_months, t.skill_id, s.name AS skill_name, t.default_xp, t.audience, t.xp_scale
      FROM certificate_types t LEFT JOIN skills s ON s.id = t.skill_id WHERE t.is_active ORDER BY t.sort_order, t.name`,
  ])
  return {
    domains: domains.map((domain) => ({
      id: String(domain.id), code: String(domain.code), name: String(domain.name),
      description: String(domain.description), color: String(domain.color),
      skills: skills.filter((skill) => String(skill.domain_id) === String(domain.id)).map((skill) => ({
        id: String(skill.id), code: String(skill.code), name: String(skill.name), description: String(skill.description),
      })),
    })),
    certificateTypes: types.map((type) => ({
      id: String(type.id), code: String(type.code), name: String(type.name), category: String(type.category),
      levelHint: String(type.level_hint), validityMonths: type.validity_months == null ? null : Number(type.validity_months),
      skillId: type.skill_id ? String(type.skill_id) : null, skillName: type.skill_name ? String(type.skill_name) : null,
      defaultXp: Number(type.default_xp ?? 0), audience: String(type.audience ?? "ALL"),
      xpScale: type.xp_scale ?? null,
    })),
  }
}

export async function skillsRoster(request: Request) {
  const auth = await operationsAuth(request)
  if ("response" in auth) return auth.response
  if (!await skillsReady()) return notReady()
  const viewer = auth.session.user
  if (viewer.role === "STUDENT") return failure(403, "Bu ro‘yxat ustoz va ma’muriyat uchun.", "FORBIDDEN")
  const sql = db()
  const classes = isManagement(viewer)
    ? await sql`SELECT id, grade, section, homeroom_teacher_id FROM classes WHERE is_active ORDER BY grade, section`
    : await sql`SELECT c.id, c.grade, c.section, c.homeroom_teacher_id FROM classes c
        WHERE c.is_active AND (c.homeroom_teacher_id = ${viewer.id} OR EXISTS (SELECT 1 FROM timetable_entries lesson
          WHERE lesson.class_id = c.id AND (lesson.teacher_id = ${viewer.id} OR lesson.co_teacher_id = ${viewer.id})))
        ORDER BY c.grade, c.section`
  const requested = new URL(request.url).searchParams.get("classId") ?? ""
  const selected = classes.find((item) => String(item.id) === requested) ?? classes[0]
  const students = selected ? await sql`
    SELECT u.id, u.full_name, u.student_code,
      (SELECT COUNT(DISTINCT a.skill_id)::int FROM skill_assessments a WHERE a.student_id = u.id) AS assessed_skills,
      (SELECT MAX(a.assessed_on) FROM skill_assessments a WHERE a.student_id = u.id) AS last_assessed_on,
      (SELECT COUNT(*)::int FROM certificates c WHERE c.holder_id = u.id AND c.status = 'VERIFIED') AS verified_certificates
    FROM users u
    WHERE u.role = 'STUDENT' AND u.status = 'ACTIVE' AND u.archived_at IS NULL AND u.class_id = ${selected.id}
    ORDER BY u.full_name` : []
  return json({
    classes: classes.map((item) => ({ id: String(item.id), name: `${item.grade}-${item.section}`, isHomeroom: String(item.homeroom_teacher_id ?? "") === viewer.id })),
    classId: selected ? String(selected.id) : null,
    // Class teachers, admins and coordinators enter certificates; staff only reviews them.
    canEnterCertificates: viewer.role === "ADMIN" || viewer.role === "COORDINATOR" || (selected != null && String(selected.homeroom_teacher_id ?? "") === viewer.id),
    students: students.map((student) => ({
      id: String(student.id), fullName: String(student.full_name),
      studentCode: student.student_code ? String(student.student_code) : null,
      assessedSkills: Number(student.assessed_skills),
      lastAssessedOn: student.last_assessed_on ? dateOnly(student.last_assessed_on) : null,
      verifiedCertificates: Number(student.verified_certificates),
    })),
  })
}

export async function skillProfile(request: Request) {
  const auth = await operationsAuth(request)
  if ("response" in auth) return auth.response
  if (!await skillsReady()) return notReady()
  const viewer = auth.session.user
  const studentId = viewer.role === "STUDENT" ? viewer.id : new URL(request.url).searchParams.get("studentId") ?? ""
  if (!z.string().uuid().safeParse(studentId).success) return failure(400, "O‘quvchini tanlang.", "VALIDATION_ERROR")
  const sql = db()
  const [student] = await sql`SELECT u.id, u.full_name, u.student_code, c.grade, c.section
    FROM users u LEFT JOIN classes c ON c.id = u.class_id
    WHERE u.id = ${studentId} AND u.role = 'STUDENT' AND u.archived_at IS NULL`
  if (!student || !await canViewStudent(sql, viewer, studentId)) return failure(404, "O‘quvchi topilmadi.", "NOT_FOUND")

  const [current, history, certificates] = await Promise.all([
    sql`SELECT DISTINCT ON (a.skill_id) a.skill_id, a.level, a.assessed_on
      FROM skill_assessments a WHERE a.student_id = ${studentId}
      ORDER BY a.skill_id, a.assessed_on DESC, a.created_at DESC`,
    sql`SELECT a.id, a.skill_id, s.name AS skill_name, d.name AS domain_name, a.level, a.evidence, a.source,
        a.assessed_on, assessor.full_name AS assessor_name, a.certificate_id
      FROM skill_assessments a
      JOIN skills s ON s.id = a.skill_id
      JOIN skill_domains d ON d.id = s.domain_id
      JOIN users assessor ON assessor.id = a.assessed_by
      WHERE a.student_id = ${studentId}
      ORDER BY a.assessed_on DESC, a.created_at DESC LIMIT 100`,
    // A certificate reaches the profile only once verified.
    sql`${certificateSelect(sql)} WHERE c.holder_id = ${studentId} AND c.status = 'VERIFIED' ORDER BY c.issued_on DESC, c.created_at DESC`,
  ])

  return json({
    student: {
      id: String(student.id), fullName: String(student.full_name),
      studentCode: student.student_code ? String(student.student_code) : null,
      className: student.grade ? `${student.grade}-${student.section}` : null,
    },
    currentLevels: current.map((row) => ({ skillId: String(row.skill_id), level: Number(row.level), assessedOn: dateOnly(row.assessed_on) })),
    history: history.map((row) => ({
      id: String(row.id), skillId: String(row.skill_id), skillName: String(row.skill_name), domainName: String(row.domain_name),
      level: Number(row.level), evidence: String(row.evidence), source: String(row.source), assessedOn: dateOnly(row.assessed_on),
      assessorName: String(row.assessor_name), certificateId: row.certificate_id ? String(row.certificate_id) : null,
    })),
    certificates: certificates.map(mapCertificate),
  })
}

const assessmentInput = z.object({
  id: z.string().uuid(),
  studentId: z.string().uuid(),
  skillId: z.string().uuid(),
  level: z.number().int().min(1).max(5),
  source: z.enum(MANUAL_ASSESSMENT_SOURCES),
  evidence: z.string().trim().min(10).max(1000),
  assessedOn: z.string().date(),
})

export async function createSkillAssessment(request: Request, context: unknown) {
  const auth = await operationsAuth(request)
  if ("response" in auth) return auth.response
  if (!await skillsReady()) return notReady()
  const viewer = auth.session.user
  if (viewer.role === "STUDENT") return failure(403, "Ko‘nikmani ustoz yoki ma’muriyat tasdiqlaydi.", "FORBIDDEN")
  const parsed = assessmentInput.safeParse(await boundedBody(request, 6000))
  if (!parsed.success) return failure(400, "Ko‘nikma, daraja va kamida 10 belgili dalilni kiriting.", "VALIDATION_ERROR")
  const input = parsed.data
  const today = schoolDate()
  if (input.assessedOn > today || daysBetween(input.assessedOn, today) > MAX_ASSESSMENT_AGE_DAYS) {
    return failure(400, "Kuzatuv sanasi so‘nggi bir yil ichida va bugundan kech bo‘lmasligi kerak.", "INVALID_DATE")
  }
  const sql = db()
  if (!await canViewStudent(sql, viewer, input.studentId)) {
    return failure(403, "Faqat o‘zingiz dars beradigan sinf o‘quvchisining ko‘nikmasini tasdiqlay olasiz.", "FORBIDDEN")
  }

  const outcome = await sql.begin(async (tx) => {
    await assertLiveSession(tx, auth.session, ["ADMIN", "STAFF", "COORDINATOR", "TEACHER"])
    const [existing] = await tx`SELECT assessed_by FROM skill_assessments WHERE id = ${input.id}`
    if (existing) return String(existing.assessed_by) === viewer.id ? "DUPLICATE" : "CONFLICT"
    const [student] = await tx`SELECT 1 FROM users WHERE id = ${input.studentId} AND role = 'STUDENT' AND status = 'ACTIVE' AND archived_at IS NULL`
    const [skill] = await tx`SELECT 1 FROM skills WHERE id = ${input.skillId} AND is_active`
    if (!student || !skill) return "INVALID"
    await tx`INSERT INTO skill_assessments (id, student_id, skill_id, level, evidence, source, assessed_by, assessed_on)
      VALUES (${input.id}, ${input.studentId}, ${input.skillId}, ${input.level}, ${input.evidence}, ${input.source}, ${viewer.id}, ${input.assessedOn})`
    await audit({
      actorId: viewer.id, action: "SKILL_ASSESSED", targetType: "USER", targetId: input.studentId,
      ipAddress: clientIp(request, context), metadata: { skillId: input.skillId, level: input.level, source: input.source },
    }, tx)
    return "CREATED"
  })

  if (outcome === "CREATED") return json({ id: input.id, message: "Kuzatuv saqlandi." }, { status: 201 })
  if (outcome === "DUPLICATE") return json({ id: input.id, message: "Kuzatuv avval saqlangan." })
  if (outcome === "CONFLICT") return failure(409, "Boshqa so‘rov identifikatoridan foydalaning.", "DUPLICATE_REQUEST")
  return failure(400, "Faol o‘quvchi yoki ko‘nikma topilmadi.", "INVALID_TARGET")
}

export async function skillsOverview(request: Request) {
  const auth = await operationsAuth(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  if (!await skillsReady()) return notReady()
  const sql = db()
  const today = schoolDate()
  const horizon = addDays(today, EXPIRING_WINDOW_DAYS)
  const monthAgo = addDays(today, -30)
  const [[totals], domains, classes, expiring, types] = await Promise.all([
    sql`SELECT
      (SELECT COUNT(*)::int FROM users WHERE role = 'STUDENT' AND status = 'ACTIVE' AND archived_at IS NULL) AS students,
      (SELECT COUNT(DISTINCT a.student_id)::int FROM skill_assessments a JOIN users u ON u.id = a.student_id
        WHERE u.status = 'ACTIVE' AND u.archived_at IS NULL) AS assessed_students,
      (SELECT COUNT(*)::int FROM skill_assessments WHERE assessed_on >= ${monthAgo}::date) AS assessments_last_30_days,
      (SELECT COUNT(*)::int FROM certificates c JOIN users h ON h.id = c.holder_id WHERE h.role = 'STUDENT' AND c.status = 'VERIFIED') AS verified,
      (SELECT COUNT(*)::int FROM certificates c JOIN users h ON h.id = c.holder_id WHERE h.role = 'STUDENT' AND c.status = 'PENDING') AS pending,
      (SELECT COUNT(*)::int FROM certificates c JOIN users h ON h.id = c.holder_id WHERE h.role = 'STUDENT' AND c.status = 'VERIFIED' AND c.expires_on BETWEEN ${today}::date AND ${horizon}::date) AS expiring,
      (SELECT COUNT(*)::int FROM certificates c JOIN users h ON h.id = c.holder_id WHERE h.role = 'STUDENT' AND c.status = 'VERIFIED' AND c.expires_on < ${today}::date) AS expired`,
    sql`WITH current_levels AS (
        SELECT DISTINCT ON (a.student_id, a.skill_id) a.student_id, a.skill_id, a.level
        FROM skill_assessments a JOIN users u ON u.id = a.student_id
        WHERE u.status = 'ACTIVE' AND u.archived_at IS NULL
        ORDER BY a.student_id, a.skill_id, a.assessed_on DESC, a.created_at DESC)
      SELECT d.id, d.name, d.color, ROUND(AVG(cur.level)::numeric, 1) AS average, COUNT(DISTINCT cur.student_id)::int AS students
      FROM skill_domains d
      LEFT JOIN skills s ON s.domain_id = d.id
      LEFT JOIN current_levels cur ON cur.skill_id = s.id
      WHERE d.is_active GROUP BY d.id ORDER BY d.sort_order`,
    sql`WITH current_levels AS (
        SELECT DISTINCT ON (a.student_id, a.skill_id) a.student_id, a.skill_id, a.level
        FROM skill_assessments a
        ORDER BY a.student_id, a.skill_id, a.assessed_on DESC, a.created_at DESC)
      SELECT c.id, c.grade, c.section,
        COUNT(DISTINCT u.id)::int AS students,
        COUNT(DISTINCT cur.student_id)::int AS assessed_students,
        ROUND(AVG(cur.level)::numeric, 1) AS average,
        (SELECT COUNT(DISTINCT cert.holder_id)::int FROM certificates cert JOIN users cu ON cu.id = cert.holder_id
          WHERE cu.class_id = c.id AND cu.status = 'ACTIVE' AND cu.archived_at IS NULL AND cert.status = 'VERIFIED'
            AND (cert.expires_on IS NULL OR cert.expires_on >= ${today}::date)) AS certified_students
      FROM classes c
      LEFT JOIN users u ON u.class_id = c.id AND u.role = 'STUDENT' AND u.status = 'ACTIVE' AND u.archived_at IS NULL
      LEFT JOIN current_levels cur ON cur.student_id = u.id
      WHERE c.is_active GROUP BY c.id ORDER BY c.grade, c.section`,
    sql`${certificateSelect(sql)} WHERE holder.role = 'STUDENT' AND c.status = 'VERIFIED' AND c.expires_on BETWEEN ${today}::date AND ${horizon}::date
      ORDER BY c.expires_on LIMIT 20`,
    sql`SELECT t.name, t.category, COUNT(*)::int AS count FROM certificates c JOIN certificate_types t ON t.id = c.type_id
      JOIN users h ON h.id = c.holder_id WHERE h.role = 'STUDENT' AND c.status = 'VERIFIED' GROUP BY t.id ORDER BY count DESC, t.name LIMIT 10`,
  ])
  return json({
    totals: {
      students: Number(totals.students),
      assessedStudents: Number(totals.assessed_students),
      assessmentsLast30Days: Number(totals.assessments_last_30_days),
      verifiedCertificates: Number(totals.verified),
      pendingCertificates: Number(totals.pending),
      expiringCertificates: Number(totals.expiring),
      expiredCertificates: Number(totals.expired),
    },
    domains: domains.map((row) => ({
      id: String(row.id), name: String(row.name), color: String(row.color),
      average: row.average == null ? null : Number(row.average), students: Number(row.students),
    })),
    classes: classes.map((row) => ({
      id: String(row.id), name: `${row.grade}-${row.section}`, students: Number(row.students),
      assessedStudents: Number(row.assessed_students), average: row.average == null ? null : Number(row.average),
      certifiedStudents: Number(row.certified_students),
    })),
    expiring: expiring.map(mapCertificate),
    certificateTypes: types.map((row) => ({ name: String(row.name), category: String(row.category), count: Number(row.count) })),
  })
}
