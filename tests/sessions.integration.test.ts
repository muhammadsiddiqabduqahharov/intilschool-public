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

// Sessions as people use them: several devices, signing others out, the admin's
// force logout, password changes, and the one-hour / seven-day limits.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("sessions", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const password = "TestPassword!2026"
  const ids = { admin: randomUUID(), staff: randomUUID(), student: randomUUID() }
  const usernames = { admin: "admin", staff: "qa.staff", student: "qa.student" } as const

  /** Signs in like a browser and returns that device's session token. */
  async function signIn(name: keyof typeof ids, userAgent = "Mozilla/5.0 (Windows NT 10.0) Chrome/130") {
    const response = await handler(new Request("http://localhost:8001/api/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:8001", "content-type": "application/json", "user-agent": userAgent },
      body: JSON.stringify({ username: usernames[name], password }),
    }), {} as Context)
    expect(response.status).toBe(200)
    const cookie = response.headers.get("set-cookie") ?? ""
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Strict/)
    return decodeURIComponent(cookie.match(/intilschool_session=([^;]+)/)![1])
  }

  async function call(token: string, path: string, method = "GET", payload?: unknown) {
    const response = await handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
    return { status: response.status, body: await response.json().catch(() => null) }
  }

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-sessions-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash(password, 4)
    const roles = { admin: "ADMIN", staff: "STAFF", student: "STUDENT" } as const
    for (const name of Object.keys(ids) as (keyof typeof ids)[]) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin)
        VALUES (${ids[name]}, ${usernames[name]}, ${`Test ${name}`}, ${roles[name]}, ${hash}, FALSE,
          ${name === "student" ? "10000000-0000-4000-8000-000000000001" : null}, ${name === "student" ? "QA-1" : null},
          ${name === "staff" ? "Direktor" : null}, ${name === "admin"})`
    }
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("opens a session for one hour of inactivity and at most seven days", async () => {
    const token = await signIn("student")
    const [row] = await sql`SELECT EXTRACT(EPOCH FROM (idle_expires_at - NOW()))::int AS idle, EXTRACT(EPOCH FROM (expires_at - NOW()))::int AS max
      FROM sessions WHERE token_hash = ${sha256(token)}`
    expect(row.idle).toBeGreaterThan(59 * 60)
    expect(row.idle).toBeLessThanOrEqual(60 * 60)
    expect(row.max).toBeGreaterThan(7 * 86_400 - 60)
    // Even an active session ends at the seven-day limit.
    await sql`UPDATE sessions SET expires_at = NOW() - INTERVAL '1 second' WHERE token_hash = ${sha256(token)}`
    expect((await call(token, "/auth/me")).status).toBe(401)
  })

  it("lists each device and closes one without touching the others", async () => {
    const laptop = await signIn("student", "Mozilla/5.0 (Macintosh; Mac OS X) Safari/605")
    const phone = await signIn("student", "Mozilla/5.0 (iPhone; CPU iPhone OS 18) Safari/605")
    const listed = await call(laptop, "/account/sessions")
    expect(listed.body.sessions.length).toBeGreaterThanOrEqual(2)
    expect(listed.body.sessions.filter((session: { current: boolean }) => session.current)).toHaveLength(1)
    const phoneEntry = listed.body.sessions.find((session: { userAgent: string }) => session.userAgent.includes("iPhone"))
    expect((await call(laptop, `/account/sessions/${phoneEntry.id}`, "DELETE")).body).toEqual({ current: false })
    expect((await call(phone, "/auth/me")).status).toBe(401)
    expect((await call(laptop, "/auth/me")).status).toBe(200)
  })

  it("signs out every other device in one step and keeps this one", async () => {
    const here = await signIn("student")
    const others = [await signIn("student"), await signIn("student")]
    const result = await call(here, "/account/sessions", "DELETE")
    expect(result.body.closed).toBeGreaterThanOrEqual(2)
    for (const token of others) expect((await call(token, "/auth/me")).status).toBe(401)
    expect((await call(here, "/auth/me")).status).toBe(200)
    const [audit] = await sql`SELECT 1 FROM audit_logs WHERE action = 'SESSIONS_REVOKED_OTHERS' AND actor_id = ${ids.student}`
    expect(audit).toBeTruthy()
  })

  it("lets only the administrator sign a person out everywhere", async () => {
    const student = [await signIn("student"), await signIn("student")]
    const staff = await signIn("staff")
    const admin = await signIn("admin")
    expect((await call(staff, `/users/${ids.student}/logout`, "POST")).status).toBe(403)
    expect((await call(student[0], `/users/${ids.student}/logout`, "POST")).status).toBe(403)
    const result = await call(admin, `/users/${ids.student}/logout`, "POST")
    expect(result.status).toBe(200)
    expect(result.body.closed).toBeGreaterThanOrEqual(2)
    for (const token of student) expect((await call(token, "/auth/me")).status).toBe(401)
    expect((await call(admin, `/users/${randomUUID()}/logout`, "POST")).status).toBe(404)
  })

  it("closes every other session when the password changes or is reset", async () => {
    const [first, second] = [await signIn("staff"), await signIn("staff")]
    const changed = await call(first, "/auth/change-password", "POST", { currentPassword: password, newPassword: "NewStrong!Parol2026" })
    expect(changed.status, JSON.stringify(changed.body)).toBe(200)
    expect((await call(second, "/auth/me")).status).toBe(401)
    await sql`UPDATE users SET password_hash = ${await bcrypt.hash(password, 4)} WHERE id = ${ids.staff}`

    const student = await signIn("student")
    const admin = await signIn("admin")
    const reset = await call(admin, `/users/${ids.student}/reset-password`, "POST", { password: "ResetStrong!Parol2026" })
    expect(reset.status, JSON.stringify(reset.body)).toBe(200)
    expect((await call(student, "/auth/me")).status).toBe(401)
    await sql`UPDATE users SET password_hash = ${await bcrypt.hash(password, 4)}, must_change_password = FALSE WHERE id = ${ids.student}`
  })

  it("ends the session on logout", async () => {
    const token = await signIn("student")
    expect((await call(token, "/auth/logout", "POST")).status).toBeLessThan(300)
    expect((await call(token, "/auth/me")).status).toBe(401)
    expect(await sql`SELECT 1 FROM sessions WHERE token_hash = ${sha256(token)}`).toHaveLength(0)
  })
})
