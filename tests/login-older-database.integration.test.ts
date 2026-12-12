import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import bcrypt from "bcryptjs"
import { NetlifyDB } from "@netlify/database-dev"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { db } from "../netlify/functions/server"

vi.mock("@netlify/blobs", () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

// The local school database is never migrated automatically. Signing in must
// keep working on a database that predates the security_attempts table (0022),
// instead of accepting the password and then failing with a 500.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("login on a database without security_attempts", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const password = "TestPassword!2026"

  function login(body: unknown) {
    return handler(new Request("http://localhost:8001/api/auth/login", {
      method: "POST",
      headers: { origin: "http://localhost:8001", "content-type": "application/json" },
      body: JSON.stringify(body),
    }), {} as Context)
  }

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-older-db-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, is_super_admin)
      VALUES (${randomUUID()}, 'admin', 'Test Admin', 'ADMIN', ${await bcrypt.hash(password, 4)}, FALSE, TRUE)`
    // The school database also predates admin_mfa (0021).
    await sql`DROP TABLE security_attempts`
    await sql`DROP TABLE admin_mfa`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("signs the administrator in with the right password", async () => {
    const response = await login({ username: "admin", password, otp: "" })
    const body = await response.json()
    expect(response.status, JSON.stringify(body)).toBe(200)
    expect(body.user.username).toBe("admin")
  })

  it("still rejects a wrong password with 401", async () => {
    const response = await login({ username: "admin", password: "wrong-password", otp: "" })
    expect(response.status).toBe(401)
  })
})
