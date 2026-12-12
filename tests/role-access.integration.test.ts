import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import bcrypt from "bcryptjs"
import { NetlifyDB } from "@netlify/database-dev"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { csrfTokenForSession, db, sha256 } from "../netlify/functions/server"

vi.mock("@netlify/blobs", () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

// The agreed split: the system belongs to the administrator, management runs
// the school, a teacher sees their own lessons, a student sees only the
// student league — without anyone else's attendance or ID code.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("role access", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const ids = { admin: randomUUID(), staff: randomUUID(), teacher: randomUUID(), other: randomUUID(), student: randomUUID() }
  const classId = "10000000-0000-4000-8000-000000000001"
  const tokens: Record<string, string> = {}

  async function call(name: keyof typeof ids, path: string, method = "GET", payload?: unknown, extraHeaders: Record<string, string> = {}) {
    const token = tokens[name]
    const response = await handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token), ...extraHeaders },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
    return { status: response.status, body: await response.json().catch(() => null) }
  }

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-roles-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash("TestPassword!2026", 4)
    const roles: Record<string, string> = { admin: "ADMIN", staff: "STAFF", teacher: "TEACHER", other: "TEACHER", student: "STUDENT" }
    for (const [name, id] of Object.entries(ids)) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin)
        VALUES (${id}, ${name === "admin" ? "admin" : `qa.${name}`}, ${`Test ${name}`}, ${roles[name]}, ${hash}, FALSE,
          ${roles[name] === "STUDENT" ? classId : null}, ${roles[name] === "STUDENT" ? "QA-01" : null},
          ${roles[name] === "STAFF" ? "Direktor" : null}, ${name === "admin"})`
      const token = randomUUID()
      tokens[name] = token
      await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
        VALUES (${sha256(token)}, ${id}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
    }
    // Same class, two teachers: the teacher must not see the colleague's lesson.
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by) VALUES
      (${randomUUID()}, ${classId}, '20000000-0000-4000-8000-000000000001', ${ids.teacher}, 1, '30000000-0000-4000-8000-000000000001', ${ids.admin}),
      (${randomUUID()}, ${classId}, '20000000-0000-4000-8000-000000000002', ${ids.other}, 1, '30000000-0000-4000-8000-000000000002', ${ids.admin}),
      (${randomUUID()}, '10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000001', ${ids.teacher}, 2, '30000000-0000-4000-8000-000000000001', ${ids.admin})`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("keeps system administration to the administrator", async () => {
    for (const path of ["/admin/overview", "/backups", "/school"]) {
      expect((await call("admin", path)).status, `admin ${path}`).toBe(200)
      expect((await call("staff", path)).status, `staff ${path}`).toBe(403)
      expect((await call("teacher", path)).status, `teacher ${path}`).toBe(403)
    }
    // Management still runs the school itself.
    expect((await call("staff", "/users")).status).toBe(200)
    expect((await call("staff", "/classes")).status).toBe(200)
  })

  it("shows the student league to everyone, with private columns for management only", async () => {
    const staff = await call("staff", "/league")
    expect(staff.status).toBe(200)
    const staffRow = staff.body.leaderboard.find((row: { studentId: string }) => row.studentId === ids.student)
    expect(staffRow).toMatchObject({ studentCode: "QA-01", unexcusedAbsences: 0 })

    for (const name of ["student", "teacher"] as const) {
      const view = await call(name, "/league")
      expect(view.status, name).toBe(200)
      const row = view.body.leaderboard.find((item: { studentId: string }) => item.studentId === ids.student)
      expect(row, name).toBeTruthy()
      for (const hidden of ["studentCode", "presentDays", "unexcusedAbsences", "booksRead", "attendanceManual", "highestPriority"]) {
        expect(row, `${name} ${hidden}`).not.toHaveProperty(hidden)
      }
      // The league lists pupils only — never a teacher.
      expect(view.body.leaderboard.every((item: { studentId: string }) => item.studentId !== ids.teacher && item.studentId !== ids.other)).toBe(true)
    }
    expect((await call("student", "/league/summaries", "PUT", { studentId: ids.student, monthKey: "2026-09", presentDays: 1, unexcusedAbsences: 0, booksRead: 0 })).status).toBe(403)
    // Ustozlar e’tirofi o‘chirilgan (ustozlar ligasi): API manzili endi mavjud emas.
    expect((await call("student", "/teacher-awards")).status).toBe(404)
  })

  it("gives a teacher their own lessons across classes and nothing else", async () => {
    const own = await call("teacher", `/timetable?classId=${classId}`)
    expect(own.status).toBe(200)
    expect(own.body.entries).toHaveLength(2)
    expect(own.body.entries.every((entry: { teacherId: string }) => entry.teacherId === ids.teacher)).toBe(true)
    expect(new Set(own.body.entries.map((entry: { classId: string }) => entry.classId)).size).toBe(2)

    const classView = await call("staff", `/timetable?classId=${classId}`)
    expect(classView.body.entries).toHaveLength(2)
    expect(new Set(classView.body.entries.map((entry: { teacherId: string }) => entry.teacherId)).size).toBe(2)

    const student = await call("student", "/timetable")
    expect(student.body.entries).toHaveLength(2)
    expect((await call("student", "/timetable?classId=10000000-0000-4000-8000-000000000002")).status).toBe(403)
  })

  it("closes a session after an hour without a person using it", async () => {
    const login = await handler(new Request("http://localhost:8001/api/auth/login", {
      method: "POST", headers: { origin: "http://localhost:8001", "content-type": "application/json" },
      body: JSON.stringify({ username: "qa.student", password: "TestPassword!2026" }),
    }), {} as Context)
    expect(login.status).toBe(200)
    const [fresh] = await sql`SELECT EXTRACT(EPOCH FROM (idle_expires_at - NOW()))::int AS seconds FROM sessions
      WHERE user_id = ${ids.student} ORDER BY created_at DESC LIMIT 1`
    expect(fresh.seconds).toBeGreaterThan(59 * 60)
    expect(fresh.seconds).toBeLessThanOrEqual(60 * 60)

    const hash = sha256(tokens.student)
    await sql`UPDATE sessions SET last_seen_at = NOW() - INTERVAL '10 minutes', idle_expires_at = NOW() + INTERVAL '5 minutes' WHERE token_hash = ${hash}`
    // Polling is not a person at work: it must not keep the session open.
    expect((await call("student", "/dashboard/insights", "GET", undefined, { "x-intilschool-background": "1" })).status).toBe(200)
    const [polled] = await sql`SELECT EXTRACT(EPOCH FROM (idle_expires_at - NOW()))::int AS seconds FROM sessions WHERE token_hash = ${hash}`
    expect(polled.seconds).toBeLessThanOrEqual(5 * 60)
    // A real request extends it to a full hour again.
    expect((await call("student", "/auth/me")).status).toBe(200)
    const [touched] = await sql`SELECT EXTRACT(EPOCH FROM (idle_expires_at - NOW()))::int AS seconds FROM sessions WHERE token_hash = ${hash}`
    expect(touched.seconds).toBeGreaterThan(59 * 60)

    await sql`UPDATE sessions SET idle_expires_at = NOW() - INTERVAL '1 second' WHERE token_hash = ${hash}`
    expect((await call("student", "/auth/me")).status).toBe(401)
  })
})
