import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import bcrypt from "bcryptjs"
import sharp from "sharp"
import { NetlifyDB } from "@netlify/database-dev"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { csrfTokenForSession, db, sha256 } from "../netlify/functions/server"
import { schoolDate } from "../shared/school-date"

vi.mock("@netlify/blobs", () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

// Skills are observed with evidence and certificates are verified by someone
// other than the submitter; there are no marks anywhere in this module.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("skills and certificates", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const ids = { chief: randomUUID(), staff: randomUUID(), teacher: randomUUID(), other: randomUUID(), student: randomUUID() }
  const classId = "10000000-0000-4000-8000-000000000001"
  const subjectId = "20000000-0000-4000-8000-000000000001"
  const slotId = "30000000-0000-4000-8000-000000000001"
  const skillId = "51000000-0000-4000-8000-000000000001"
  const ieltsType = "52000000-0000-4000-8000-000000000001"
  const teacherCategoryType = "52000000-0000-4000-8000-000000000016"
  const tokens: Record<string, string> = {}
  let image = ""
  let pendingId = ""

  async function call(name: keyof typeof ids, path: string, method = "GET", payload?: unknown) {
    const token = tokens[name]
    const response = await handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
    return { status: response.status, body: await response.json() }
  }

  const assessment = (overrides: Record<string, unknown> = {}) => ({
    id: randomUUID(), studentId: ids.student, skillId, level: 3, source: "PROJECT",
    evidence: "Loyiha taqdimotini mustaqil tayyorladi va savollarga javob berdi.", assessedOn: schoolDate(), ...overrides,
  })
  const certificate = (overrides: Record<string, unknown> = {}) => ({
    id: randomUUID(), typeId: ieltsType, title: "IELTS Academic", result: "7.0", issuer: "British Council",
    credentialId: "", issuedOn: schoolDate(), expiresOn: "", imageData: image, ...overrides,
  })

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-skills-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash("TestPassword!2026", 4)
    const roles: Record<string, string> = { chief: "ADMIN", staff: "STAFF", teacher: "TEACHER", other: "TEACHER", student: "STUDENT" }
    for (const [name, id] of Object.entries(ids)) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin)
        VALUES (${id}, ${name === "chief" ? "admin" : `qa.${name}`}, ${`Test ${name}`}, ${roles[name]}, ${hash}, FALSE,
          ${roles[name] === "STUDENT" ? classId : null}, ${roles[name] === "STUDENT" ? "QA-01" : null},
          ${roles[name] === "STAFF" ? "Direktor" : null}, ${name === "chief"})`
      const token = randomUUID()
      tokens[name] = token
      await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
        VALUES (${sha256(token)}, ${id}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
    }
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
      VALUES (${randomUUID()}, ${classId}, ${subjectId}, ${ids.teacher}, 1, ${slotId}, ${ids.chief})`
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#1f4e8c" } }).png().toBuffer()
    image = `data:image/png;base64,${png.toString("base64")}`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("ships the framework without any grade tables", async () => {
    const { status, body } = await call("student", "/skills/framework")
    expect(status).toBe(200)
    expect(body.domains).toHaveLength(8)
    expect(body.certificateTypes.length).toBeGreaterThanOrEqual(15)
    const [grades] = await sql`SELECT to_regclass('public.grades') IS NULL AS gone`
    expect(grades.gone).toBe(true)
  })

  it("lets the class teacher record an observation, idempotently", async () => {
    const payload = assessment()
    expect((await call("teacher", "/skills/assessments", "POST", payload)).status).toBe(201)
    expect((await call("teacher", "/skills/assessments", "POST", payload)).status).toBe(200)
    const [{ count }] = await sql`SELECT COUNT(*)::int AS count FROM skill_assessments WHERE student_id = ${ids.student}`
    expect(count).toBe(1)
    const profile = await call("student", "/skills/profile")
    expect(profile.body.currentLevels).toEqual([expect.objectContaining({ skillId, level: 3 })])
  })

  it("keeps teachers to their own classes and students out of assessing", async () => {
    expect((await call("other", "/skills/assessments", "POST", assessment())).status).toBe(403)
    expect((await call("other", `/skills/profile?studentId=${ids.student}`)).status).toBe(404)
    expect((await call("student", "/skills/assessments", "POST", assessment())).status).toBe(403)
    expect((await call("teacher", "/skills/assessments", "POST", assessment({ evidence: "qisqa" }))).status).toBe(400)
    expect((await call("teacher", "/skills/assessments", "POST", assessment({ assessedOn: "2020-01-01" }))).status).toBe(400)
  })

  it("lets only the class teacher or an admin enter a student's certificate", async () => {
    // `other` leads the class but does not teach it; `teacher` teaches it but does not lead it.
    expect((await call("staff", `/classes/${classId}/teacher`, "PUT", { teacherId: ids.other })).status).toBe(200)
    const payload = certificate({ holderId: ids.student })
    expect((await call("student", "/certificates", "POST", certificate())).status).toBe(403)
    expect((await call("staff", "/certificates", "POST", payload)).status).toBe(403)
    expect((await call("teacher", "/certificates", "POST", payload)).status).toBe(403)
    const noCopy = await call("other", "/certificates", "POST", { ...payload, imageData: "" })
    expect(noCopy.body.error.code).toBe("IMAGE_REQUIRED")
    expect((await call("other", "/certificates", "POST", { ...payload, xp: 90 })).status).toBe(403)

    const created = await call("other", "/certificates", "POST", payload)
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    expect(created.body.status).toBe("PENDING")
    pendingId = payload.id
    // Same type, date and result again is refused even without a credential number.
    expect((await call("other", "/certificates", "POST", certificate({ holderId: ids.student }))).status).toBe(409)

    // Nothing reaches the student or the ledger before approval.
    expect((await call("student", "/certificates")).body.certificates).toHaveLength(0)
    expect((await call("student", "/skills/profile")).body.certificates).toHaveLength(0)
    const [{ count }] = await sql`SELECT COUNT(*)::int AS count FROM student_achievements WHERE student_id = ${ids.student}`
    expect(count).toBe(0)
  })

  it("adds XP only at approval and explains every point in the ledger", async () => {
    expect((await call("other", `/certificates/${pendingId}`, "PATCH", { status: "VERIFIED", xp: 60 })).status).toBe(403)
    const changedWithoutReason = await call("staff", `/certificates/${pendingId}`, "PATCH", { status: "VERIFIED", xp: 75 })
    expect(changedWithoutReason.body.error.code).toBe("XP_NOTE_REQUIRED")
    const approved = await call("staff", `/certificates/${pendingId}`, "PATCH", { status: "VERIFIED", xp: 75, xpNote: "Band 7.0 — yuqori natija", level: 4 })
    expect(approved.status, JSON.stringify(approved.body)).toBe(200)
    expect((await call("chief", `/certificates/${pendingId}`, "PATCH", { status: "VERIFIED", xp: 60 })).status).toBe(409)

    const [ledger] = await sql`SELECT xp, source, status, awarded_by, approved_by, certificate_id, details FROM student_achievements WHERE certificate_id = ${pendingId}`
    expect(ledger).toMatchObject({ xp: 75, source: "CERTIFICATE", status: "APPROVED", awarded_by: ids.other, approved_by: ids.staff, certificate_id: pendingId })
    expect(String(ledger.details)).toContain("Band 7.0")

    const history = await call("student", "/achievements?year=ALL")
    expect(history.body.achievements[0]).toMatchObject({ source: "CERTIFICATE", xp: 75, awardedByName: "Test other", approvedByName: "Test staff" })
    expect(history.body.yearlyXp[0].xp).toBe(75)
    expect((await call("student", "/skills/profile")).body.certificates).toHaveLength(1)
    expect((await call("teacher", `/certificates/${pendingId}/image`)).status).toBe(200)
  })

  it("lets teachers upload their own certificates, approved by the admin alone", async () => {
    const own = certificate({ typeId: teacherCategoryType, title: "Oliy toifa", result: "Oliy" })
    expect((await call("teacher", "/certificates", "POST", certificate({ typeId: "52000000-0000-4000-8000-000000000011", title: "SAT" }))).body.error.code).toBe("TYPE_AUDIENCE")
    expect((await call("teacher", "/certificates", "POST", own)).status).toBe(201)
    expect((await call("staff", `/certificates/${own.id}`, "PATCH", { status: "VERIFIED", xp: 60 })).body.error.code).toBe("ADMIN_ONLY")
    expect((await call("teacher", `/certificates/${own.id}`, "PATCH", { status: "VERIFIED", xp: 60 })).status).toBe(403)
    expect((await call("chief", `/certificates/${own.id}`, "PATCH", { status: "VERIFIED", xp: 60 })).status).toBe(200)
    // Ustozlar uchun XP o‘chirilgan: sertifikat tasdiqlanadi va profilda ko‘rinadi, lekin XP berilmaydi.
    const history = await call("teacher", "/achievements")
    expect(history.status).toBe(403)
    expect((await call("teacher", "/certificates?holderId=" + ids.teacher)).body.certificates[0]).toMatchObject({ status: "VERIFIED", xpAwarded: 0 })
    // A student never sees a teacher's certificate.
    expect((await call("student", `/certificates?holderId=${ids.teacher}`)).body.certificates).toHaveLength(0)
  })

  it("keeps reward XP and revocation to the admin, with reasons", async () => {
    const reward = { requestId: randomUUID(), userId: ids.student, awardMode: "MANUAL", xp: 15, title: "Maktab tadbiri", details: "Tashkilotchilik uchun", achievementDate: schoolDate() }
    expect((await call("staff", "/league/achievements", "POST", reward)).status).toBe(403)
    expect((await call("chief", "/league/achievements", "POST", reward)).status).toBe(201)
    const [certificateRule] = await sql`SELECT id FROM xp_rules WHERE code = 'IELTS_7'`
    expect((await call("chief", "/league/achievements", "POST", { ...reward, requestId: randomUUID(), awardMode: "PRESET", ruleId: certificateRule.id, xp: null })).body.error.code).toBe("CERTIFICATE_VIA_REVIEW")

    expect((await call("staff", `/certificates/${pendingId}/revoke`, "POST", { reason: "Soxta hujjat" })).status).toBe(403)
    expect((await call("chief", `/certificates/${pendingId}/revoke`, "POST", { reason: "" })).status).toBe(400)
    expect((await call("chief", `/certificates/${pendingId}/revoke`, "POST", { reason: "Hujjat soxta ekani aniqlandi" })).status).toBe(200)

    const [row] = await sql`SELECT c.status, a.status AS xp_status, a.revoke_reason FROM certificates c JOIN student_achievements a ON a.id = c.achievement_id WHERE c.id = ${pendingId}`
    expect(row).toMatchObject({ status: "REVOKED", xp_status: "REVOKED", revoke_reason: "Hujjat soxta ekani aniqlandi" })
    expect((await call("student", "/skills/profile")).body.certificates).toHaveLength(0)
    const [{ linked }] = await sql`SELECT COUNT(*)::int AS linked FROM skill_assessments WHERE certificate_id = ${pendingId}`
    expect(linked).toBe(0)
    const history = await call("student", "/achievements")
    const revoked = history.body.achievements.find((item: { certificateId: string | null }) => item.certificateId === pendingId)
    expect(revoked).toMatchObject({ status: "REVOKED", revokeReason: "Hujjat soxta ekani aniqlandi", revokedByName: "Test chief" })
    expect(history.body.user.yearlyXp).toBe(15)
  })

  it("lets an admin register a certificate directly, and expiry never removes its XP", async () => {
    const old = certificate({ holderId: ids.student, typeId: "52000000-0000-4000-8000-000000000009", title: "Goethe B1", result: "B1", issuedOn: "2023-05-10", expiresOn: "2024-05-10", imageData: "" })
    const created = await call("chief", "/certificates", "POST", old)
    expect(created.status, JSON.stringify(created.body)).toBe(201)
    expect(created.body).toMatchObject({ status: "VERIFIED", xp: 40 })
    const history = await call("student", "/achievements")
    expect(history.body.user.yearlyXp).toBe(55)
    expect((await call("student", "/certificates?status=VERIFIED")).body.certificates.some((item: { id: string }) => item.id === old.id)).toBe(true)
  })

  it("shows analytics only to management", async () => {
    expect((await call("teacher", "/skills/overview")).status).toBe(403)
    const overview = await call("staff", "/skills/overview")
    expect(overview.status).toBe(200)
    expect(overview.body.totals).toMatchObject({ assessedStudents: 1, verifiedCertificates: 1 })
  })
})
