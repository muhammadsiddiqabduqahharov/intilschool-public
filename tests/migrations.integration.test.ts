import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { NetlifyDB } from "@netlify/database-dev"
import { csrfTokenForSession, db, sha256 } from "../netlify/functions/server"

// Opt-in like the other database suite: starts an isolated server in /tmp and
// never touches real_db.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("migration guarantees", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const classId = "10000000-0000-4000-8000-000000000001"
  const otherClassId = "10000000-0000-4000-8000-000000000002"
  const subjectId = "20000000-0000-4000-8000-000000000001"
  const slotId = "30000000-0000-4000-8000-000000000001"
  const ids = { admin: randomUUID(), teacher: randomUUID(), absent: randomUUID(), student: randomUUID() }
  const adminToken = randomUUID()

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-migrations-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    for (const [name, id] of Object.entries(ids)) {
      const role = name === "admin" ? "ADMIN" : name === "student" ? "STUDENT" : "TEACHER"
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code)
        VALUES (${id}, ${`qa.${name}`}, ${`Test ${name}`}, ${role}, 'x', FALSE,
          ${role === "STUDENT" ? classId : null}, ${role === "STUDENT" ? `QA-${name}` : null})`
      if (role === "TEACHER") await sql`INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (${id}, ${subjectId})`
    }
    await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
      VALUES (${sha256(adminToken)}, ${ids.admin}, ${sha256(csrfTokenForSession(adminToken))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
  }, 60_000)
  afterAll(async () => { await database?.stop(); vi.unstubAllEnvs() })

  it("applies every migration in order without a duplicate name", async () => {
    const applied = await sql`SELECT name FROM netlify.migrations ORDER BY name`
    const names = applied.map((row) => String(row.name))
    expect(new Set(names).size).toBe(names.length)
    expect(names).toContain("0023_constraint_and_history_fixes")
  })

  it("allows one class per student per academic year", async () => {
    await sql`INSERT INTO class_enrollment_history (student_id, class_id, academic_year) VALUES (${ids.student}, ${classId}, '2026–2027')`
    // The old key included class_id, so a transfer silently created a second
    // row and the league history query picked one of them at random.
    await expect(
      sql`INSERT INTO class_enrollment_history (student_id, class_id, academic_year) VALUES (${ids.student}, ${otherClassId}, '2026–2027')`,
    ).rejects.toMatchObject({ code: "23505" })
    await sql`DELETE FROM class_enrollment_history WHERE student_id = ${ids.student}`
  })

  it("rejects a non-positive podcast duration", async () => {
    const insert = (duration: number | null) => sql`
      INSERT INTO podcast_episodes (id, month_key, title, duration_minutes, status, created_by)
      VALUES (${randomUUID()}, '2026-09', 'QA', ${duration}, 'PLANNED', ${ids.admin})`
    await expect(insert(0)).rejects.toMatchObject({ code: "23514" })
    await expect(insert(-5)).rejects.toMatchObject({ code: "23514" })
    await expect(insert(30)).resolves.toBeDefined()
    await expect(insert(null)).resolves.toBeDefined()
    await sql`DELETE FROM podcast_episodes WHERE title = 'QA'`
  })

  it("marks a monthly attendance row as hand-corrected", async () => {
    const [row] = await sql`SELECT manual_override FROM attendance_summaries LIMIT 0`.then(() => sql`
      INSERT INTO attendance_summaries (student_id, month_key, present_days, unexcused_absences, updated_by)
      VALUES (${ids.student}, '2026-09', 10, 1, ${ids.admin}) RETURNING manual_override`)
    expect(row.manual_override).toBe(false)
    await sql`DELETE FROM attendance_summaries WHERE student_id = ${ids.student}`
  })

  describe("with an invalid future substitution already stored", () => {
    const lessonId = randomUUID()
    const futureDate = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)

    beforeAll(async () => {
      const weekday = Number(new Date(`${futureDate}T12:00:00+05:00`).getUTCDay())
      await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
        VALUES (${lessonId}, ${classId}, ${subjectId}, ${ids.absent}, ${weekday === 0 ? 1 : weekday}, ${slotId}, ${ids.admin})`
      await sql`INSERT INTO lesson_substitutions (id, lesson_id, lesson_date, absent_teacher_id, teacher_id, reason, created_by)
        VALUES (${randomUUID()}, ${lessonId}, ${futureDate}, ${ids.absent}, ${ids.teacher}, 'QA reason', ${ids.admin})`
      // Make the stored substitution invalid behind the guard's back, the way
      // a row written before migration 0022 existed could already be.
      await sql`ALTER TABLE users DISABLE TRIGGER check_user_substitutions`
      await sql`UPDATE users SET status = 'INACTIVE' WHERE id = ${ids.teacher}`
      await sql`ALTER TABLE users ENABLE TRIGGER check_user_substitutions`
    })

    it("still records a successful login", async () => {
      // This is the regression that mattered: the guard fired on every users
      // UPDATE, so last_login_at made one bad row block every sign-in.
      await expect(sql`UPDATE users SET last_login_at = NOW() WHERE id = ${ids.admin}`).resolves.toBeDefined()
    })

    it("still allows an unrelated profile edit", async () => {
      await expect(sql`UPDATE users SET phone = '+998900000000' WHERE id = ${ids.admin}`).resolves.toBeDefined()
    })

    it("reports the broken row in the data quality check", async () => {
      const { qualityReport } = await import("../netlify/functions/operations-admin")
      const response = await qualityReport(new Request("http://localhost:8001/api/operations/quality", {
        headers: { cookie: `intilschool_session=${adminToken}` },
      }))
      expect(response.status).toBe(200)
      const codes = (await response.json()).issues.map((issue: { code: string }) => issue.code)
      // An administrator has to be able to find it, since it now silently
      // survives instead of blocking every sign-in.
      expect(codes).toContain("BROKEN_SUBSTITUTION")
    })

    it("still refuses to deactivate the substitute teacher", async () => {
      await expect(
        sql`UPDATE users SET status = 'ACTIVE' WHERE id = ${ids.teacher}`.then(() =>
          sql`UPDATE users SET status = 'INACTIVE' WHERE id = ${ids.teacher}`),
      ).rejects.toThrow(/FUTURE_SUBSTITUTION_CONFLICT/)
    })
  })
})
