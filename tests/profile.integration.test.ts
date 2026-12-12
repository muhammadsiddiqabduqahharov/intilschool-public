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

// Saving one's own profile from the profile page, exactly as the browser sends it.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("own profile saving", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const adminId = randomUUID()
  const token = randomUUID()

  function patch(payload: unknown) {
    return handler(new Request("http://localhost:8001/api/auth/profile", {
      method: "PATCH",
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token) },
      body: JSON.stringify(payload),
    }), {} as Context)
  }

  const browserPayload = {
    firstName: "Anvar", lastName: "Qosimov", middleName: "", birthDate: "", pinfl: "", country: "O‘zbekiston",
    region: "Toshkent shahri", district: "Yunusobod tumani", address: "IntilSchool o'quv binosi", phone: "+998 90 123 45 67",
    email: "", position: null,
  }

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-profile-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, is_super_admin)
      VALUES (${adminId}, 'admin', 'Anvar Qosimov', 'ADMIN', ${await bcrypt.hash("TestPassword!2026", 4)}, FALSE, TRUE)`
    await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
      VALUES (${sha256(token)}, ${adminId}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("saves the payload the profile form sends", async () => {
    const response = await patch(browserPayload)
    const body = await response.json()
    expect(response.status, JSON.stringify(body)).toBe(200)
    const [row] = await sql`SELECT full_name, region, phone FROM users WHERE id = ${adminId}`
    expect(row).toMatchObject({ full_name: "Anvar Qosimov", region: "Toshkent shahri", phone: "+998 90 123 45 67" })
  })

  it("saves a legacy day-first birth date and a long imported address", async () => {
    await sql`UPDATE users SET birth_date = '12.05.1990' WHERE id = ${adminId}`
    const response = await patch({ ...browserPayload, birthDate: "12.05.1990", address: "A".repeat(200) })
    const body = await response.json()
    expect(response.status, JSON.stringify(body)).toBe(200)
    const [row] = await sql`SELECT birth_date FROM users WHERE id = ${adminId}`
    expect(row.birth_date).toBe("1990-05-12")
  })

  it("names the field that failed validation", async () => {
    const response = await patch({ ...browserPayload, email: "not-an-email" })
    const body = await response.json()
    expect(response.status).toBe(400)
    expect(body.error.field).toBe("email")
  })
})
