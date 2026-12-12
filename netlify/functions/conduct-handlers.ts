import { randomUUID } from "node:crypto"

import type { TransactionSql } from "postgres"
import { z } from "zod"

import {
  CONDUCT_REASON_MAX, canBeConductNominator, canNominateConduct, conductListProblem, isConductPeriod, isFutureConductPeriod,
  type ConductGrant, type ConductScope,
} from "../../shared/conduct-policy"
import { CLASS_SECTIONS } from "../../shared/school-codes"
import { schoolDate } from "../../shared/school-date"
import { boundedBody, missingMigration } from "./operations-common"
import { hasTable } from "./schema-probe"
import { AccessError, assertLiveSession, audit, clientIp, db, failure, isUniqueViolation, json, requireSession, verifyCsrf } from "./server"

const saveSchema = z.object({
  periodKey: z.string().trim().refine(isConductPeriod, "Davr formati noto‘g‘ri."),
  scope: z.enum(["CLASS", "SCHOOL"]),
  classId: z.string().uuid().nullable().default(null),
  nominees: z.array(z.object({
    studentId: z.string().uuid(),
    reason: z.string().trim().max(CONDUCT_REASON_MAX).default(""),
  })).max(5),
}).refine((value) => (value.scope === "CLASS") === (value.classId !== null), { message: "Sinfni tanlang.", path: ["classId"] })

const grantSchema = z.object({ userId: z.string().uuid(), classId: z.string().uuid().nullable().default(null) })

const conductReady = () => hasTable("conduct_nominations")

async function grantsOf(sql: ReturnType<typeof db> | TransactionSql, userId: string): Promise<ConductGrant[]> {
  const rows = await sql`SELECT class_id FROM conduct_nominators WHERE user_id = ${userId}`
  return rows.map((row) => ({ classId: row.class_id ? String(row.class_id) : null }))
}

const className = (row: Record<string, unknown>, prefix = "") =>
  row[`${prefix}grade`] ? `${row[`${prefix}grade`]}-${row[`${prefix}section`]}` : null

export async function conductOverview(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  if (!await conductReady()) return missingMigration()
  const periodKey = new URL(request.url).searchParams.get("period") ?? schoolDate().slice(0, 7)
  if (!isConductPeriod(periodKey)) return failure(400, "Davr YYYY-MM yoki YYYY ko‘rinishida bo‘lishi kerak.", "VALIDATION_ERROR")

  const user = auth.session.user
  const sql = db()
  const grants = await grantsOf(sql, user.id)
  const isAdmin = user.role === "ADMIN"
  const schoolWide = canNominateConduct(user, grants, "SCHOOL", null)
  const management = isAdmin || user.role === "STAFF"

  const [classes, nominations, nominators, candidates] = await Promise.all([
    sql`
      SELECT c.id, c.grade, c.section, teacher.full_name AS homeroom_name
      FROM classes c LEFT JOIN users teacher ON teacher.id = c.homeroom_teacher_id
      WHERE c.is_active
      ORDER BY c.grade, ARRAY_POSITION(${[...CLASS_SECTIONS]}::text[], c.section), c.section
    `,
    sql`
      SELECT n.id, n.scope, n.class_id, n.student_id, n.place, n.reason, n.updated_at,
        student.full_name AS student_name, sc.grade AS student_grade, sc.section AS student_section,
        nominator.full_name AS nominated_by_name
      FROM conduct_nominations n
      JOIN users student ON student.id = n.student_id
      LEFT JOIN classes sc ON sc.id = COALESCE(n.class_id, student.class_id)
      LEFT JOIN users nominator ON nominator.id = n.nominated_by
      WHERE n.period_key = ${periodKey}
      ORDER BY n.scope, n.class_id, n.place
    `,
    management ? sql`
      SELECT g.id, g.user_id, g.class_id, g.created_at, u.full_name, u.role, c.grade, c.section
      FROM conduct_nominators g
      JOIN users u ON u.id = g.user_id
      LEFT JOIN classes c ON c.id = g.class_id
      WHERE u.status = 'ACTIVE' AND u.archived_at IS NULL
      ORDER BY (g.class_id IS NOT NULL), c.grade, c.section, u.full_name
    ` : Promise.resolve([]),
    isAdmin ? sql`
      SELECT u.id, u.full_name, u.role, u.position,
        COALESCE(ARRAY_AGG(c.id) FILTER (WHERE c.id IS NOT NULL), '{}') AS homeroom_class_ids
      FROM users u LEFT JOIN classes c ON c.homeroom_teacher_id = u.id AND c.is_active
      WHERE u.role IN ('STAFF', 'TEACHER') AND u.status = 'ACTIVE' AND u.archived_at IS NULL
      GROUP BY u.id
      ORDER BY u.full_name
    ` : Promise.resolve([]),
  ])

  const editableClassIds = classes.map((row) => String(row.id)).filter((id) => canNominateConduct(user, grants, "CLASS", id))
  const students = editableClassIds.length ? await sql`
    SELECT u.id, u.full_name, u.class_id
    FROM users u
    WHERE u.role = 'STUDENT' AND u.status = 'ACTIVE' AND u.archived_at IS NULL
      AND u.class_id = ANY(${editableClassIds}::uuid[])
    ORDER BY u.full_name
  ` : []

  const mapNominee = (row: Record<string, unknown>) => ({
    id: String(row.id),
    place: Number(row.place),
    studentId: String(row.student_id),
    fullName: String(row.student_name),
    className: className(row, "student_"),
    reason: String(row.reason ?? ""),
    nominatedByName: row.nominated_by_name ? String(row.nominated_by_name) : null,
    updatedAt: row.updated_at,
  })

  return json({
    periodKey,
    permissions: { canManage: isAdmin, canNominateSchool: schoolWide, editableClassIds },
    school: nominations.filter((row) => row.scope === "SCHOOL").map(mapNominee),
    classes: classes.map((row) => ({
      id: String(row.id),
      name: className(row),
      grade: Number(row.grade),
      homeroomName: row.homeroom_name ? String(row.homeroom_name) : null,
      nominees: nominations.filter((nomination) => nomination.scope === "CLASS" && String(nomination.class_id) === String(row.id)).map(mapNominee),
    })),
    students: students.map((row) => ({ id: String(row.id), fullName: String(row.full_name), classId: String(row.class_id) })),
    nominators: nominators.map((row) => ({
      id: String(row.id),
      userId: String(row.user_id),
      fullName: String(row.full_name),
      role: String(row.role),
      classId: row.class_id ? String(row.class_id) : null,
      className: className(row),
      createdAt: row.created_at,
    })),
    candidates: candidates.map((row) => ({
      id: String(row.id),
      fullName: String(row.full_name),
      role: String(row.role),
      position: row.position ? String(row.position) : null,
      homeroomClassIds: (row.homeroom_class_ids as string[]).map(String),
    })),
  })
}

export async function saveConductNominations(request: Request, context: unknown) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "TEACHER"])
  if ("response" in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")
  if (!await conductReady()) return missingMigration()
  const parsed = saveSchema.safeParse(await boundedBody(request, 50_000))
  if (!parsed.success) return failure(400, parsed.error.issues[0]?.message ?? "Nominatsiya ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const { periodKey, scope, classId, nominees } = parsed.data as typeof parsed.data & { scope: ConductScope }
  if (isFutureConductPeriod(periodKey, schoolDate())) return failure(400, "Hali boshlanmagan davr uchun nominatsiya e’lon qilib bo‘lmaydi.", "FUTURE_PERIOD")
  const listProblem = conductListProblem(scope, nominees.map((nominee) => nominee.studentId))
  if (listProblem) return failure(400, listProblem, "VALIDATION_ERROR")

  const user = auth.session.user
  const sql = db()
  try {
    await sql.begin(async (transaction) => {
      await assertLiveSession(transaction, auth.session, undefined)
      // Rights are read inside the transaction: a revoked appointment stops the save.
      if (!canNominateConduct(user, await grantsOf(transaction, user.id), scope, classId)) {
        throw new AccessError(403, "CONDUCT_NOT_APPOINTED", scope === "SCHOOL"
          ? "Maktab bo‘yicha nominatsiyani faqat administrator tayinlagan mas’ul shaxslar belgilaydi."
          : "Bu sinf uchun nominatsiya belgilash huquqi sizga berilmagan.")
      }
      if (classId) {
        const [target] = await transaction`SELECT id FROM classes WHERE id = ${classId} AND is_active`
        if (!target) throw new AccessError(400, "INVALID_CLASS", "Faol sinf topilmadi.")
      }
      const ids = nominees.map((nominee) => nominee.studentId)
      if (ids.length) {
        const found = await transaction`
          SELECT id, class_id FROM users
          WHERE id = ANY(${ids}::uuid[]) AND role = 'STUDENT' AND status = 'ACTIVE' AND archived_at IS NULL
        `
        if (found.length !== ids.length) throw new AccessError(400, "INVALID_STUDENT", "Faol o‘quvchi topilmadi.")
        if (classId && found.some((row) => String(row.class_id) !== classId)) throw new AccessError(400, "WRONG_CLASS", "Tanlangan o‘quvchi bu sinfda o‘qimaydi.")
      }

      await transaction`SELECT pg_advisory_xact_lock(hashtextextended(${`conduct:${periodKey}:${scope}:${classId ?? "school"}`}, 0))`
      const before = await transaction`
        SELECT student_id, place FROM conduct_nominations
        WHERE period_key = ${periodKey} AND scope = ${scope} AND class_id IS NOT DISTINCT FROM ${classId}::uuid
        ORDER BY place
      `
      await transaction`DELETE FROM conduct_nominations WHERE period_key = ${periodKey} AND scope = ${scope} AND class_id IS NOT DISTINCT FROM ${classId}::uuid`
      for (const [index, nominee] of nominees.entries()) {
        await transaction`
          INSERT INTO conduct_nominations (id, period_key, scope, class_id, student_id, place, reason, nominated_by)
          VALUES (${randomUUID()}, ${periodKey}, ${scope}, ${classId}, ${nominee.studentId}, ${index + 1}, ${nominee.reason}, ${user.id})
        `
      }
      await audit({
        actorId: user.id,
        action: "CONDUCT_NOMINATIONS_SAVED",
        targetType: "CONDUCT_NOMINATION",
        targetId: classId ?? "SCHOOL",
        ipAddress: clientIp(request, context),
        metadata: { periodKey, scope, classId, before: before.map((row) => String(row.student_id)), after: nominees.map((nominee) => nominee.studentId) },
      }, transaction)
    })
  } catch (error) {
    if (error instanceof AccessError) return failure(error.status, error.message, error.code)
    if (isUniqueViolation(error)) return failure(409, "Bu o‘quvchi shu davrda boshqa sinf ro‘yxatida turibdi.", "ALREADY_NOMINATED")
    throw error
  }
  return json({ message: nominees.length ? "Nominatsiya saqlandi." : "Ro‘yxat tozalandi." })
}

export async function grantConductNominator(request: Request, context: unknown) {
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")
  if (!await conductReady()) return missingMigration()
  const parsed = grantSchema.safeParse(await boundedBody(request, 5_000))
  if (!parsed.success) return failure(400, "Mas’ul shaxs va sinfni tanlang.", "VALIDATION_ERROR")
  const { userId, classId } = parsed.data

  const sql = db()
  const [target] = await sql`SELECT id, role FROM users WHERE id = ${userId} AND status = 'ACTIVE' AND archived_at IS NULL`
  if (!target || !canBeConductNominator(String(target.role))) return failure(400, "Faqat faol o‘qituvchi yoki ma’muriyat xodimi tayinlanadi.", "INVALID_NOMINATOR")
  if (classId) {
    const [target] = await sql`SELECT id FROM classes WHERE id = ${classId} AND is_active`
    if (!target) return failure(400, "Faol sinf topilmadi.", "INVALID_CLASS")
  }
  let created = false
  await sql.begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN"])
    const rows = await transaction`
      INSERT INTO conduct_nominators (id, user_id, class_id, granted_by)
      VALUES (${randomUUID()}, ${userId}, ${classId}, ${auth.session.user.id})
      ON CONFLICT DO NOTHING
      RETURNING id
    `
    created = rows.length > 0
    if (created) await audit({
      actorId: auth.session.user.id, action: "CONDUCT_NOMINATOR_GRANTED", targetType: "USER", targetId: userId,
      ipAddress: clientIp(request, context), metadata: { classId },
    }, transaction)
  })
  return json({ message: created ? "Mas’ul shaxs tayinlandi." : "Bu huquq avval berilgan." }, { status: created ? 201 : 200 })
}

/** One click: every active class's homeroom teacher becomes that class's nominator. */
export async function grantHomeroomNominators(request: Request, context: unknown) {
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")
  if (!await conductReady()) return missingMigration()
  let added = 0
  await db().begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN"])
    const rows = await transaction`
      INSERT INTO conduct_nominators (id, user_id, class_id, granted_by)
      SELECT gen_random_uuid(), teacher.id, c.id, ${auth.session.user.id}
      FROM classes c JOIN users teacher ON teacher.id = c.homeroom_teacher_id
      WHERE c.is_active AND teacher.role IN ('STAFF', 'TEACHER') AND teacher.status = 'ACTIVE' AND teacher.archived_at IS NULL
      ON CONFLICT DO NOTHING
      RETURNING user_id, class_id
    `
    added = rows.length
    if (added) await audit({
      actorId: auth.session.user.id, action: "CONDUCT_NOMINATOR_GRANTED", targetType: "CLASS", targetId: "HOMEROOM_TEACHERS",
      ipAddress: clientIp(request, context), metadata: { grants: rows.map((row) => ({ userId: String(row.user_id), classId: String(row.class_id) })) },
    }, transaction)
  })
  return json({ message: added ? `${added} ta sinf rahbari tayinlandi.` : "Yangi tayinlanadigan sinf rahbari topilmadi.", added })
}

export async function revokeConductNominator(request: Request, context: unknown, id: string) {
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")
  if (!await conductReady()) return missingMigration()
  let removed: Record<string, unknown> | undefined
  await db().begin(async (transaction) => {
    await assertLiveSession(transaction, auth.session, ["ADMIN"])
    ;[removed] = await transaction`DELETE FROM conduct_nominators WHERE id = ${id} RETURNING user_id, class_id`
    if (removed) await audit({
      actorId: auth.session.user.id, action: "CONDUCT_NOMINATOR_REVOKED", targetType: "USER", targetId: String(removed.user_id),
      ipAddress: clientIp(request, context), metadata: { classId: removed.class_id ?? null },
    }, transaction)
  })
  if (!removed) return failure(404, "Tayinlov topilmadi.", "NOT_FOUND")
  return json({ message: "Huquq olib tashlandi. Avval belgilangan nominatsiyalar saqlanib qoladi." })
}
