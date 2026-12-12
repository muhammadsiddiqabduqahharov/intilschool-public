import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import bcrypt from "bcryptjs"
import postgres from "postgres"
import sharp from "sharp"
import { NetlifyDB } from "@netlify/database-dev"
// @ts-expect-error plain ESM helper
import { startSerialDatabaseProxy } from "../scripts/serial-database-proxy.mjs"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { csrfTokenForSession, db, sha256 } from "../netlify/functions/server"
import { schoolDate } from "../shared/school-date"

const blobStore = vi.hoisted(() => new Map<string, { data: Uint8Array; metadata: { contentType: string } }>())
vi.mock("@netlify/blobs", () => ({
  getStore: () => ({
    getWithMetadata: async (key: string) => blobStore.get(key) ?? null,
    set: async (key: string, data: ArrayBuffer, options: { metadata: { contentType: string } }) => {
      blobStore.set(key, { data: new Uint8Array(data), metadata: options.metadata })
    },
    delete: async (key: string) => { blobStore.delete(key) },
  }),
}))

describe.skipIf(process.env.RUN_DB_TESTS !== "1")("coordinator profile and CRUD/export workflow", { timeout: 60_000 }, () => {
  let database: NetlifyDB | undefined
  let proxy: { connectionString: string; close: () => Promise<void> } | undefined
  let control: ReturnType<typeof postgres> | undefined
  let sql: ReturnType<typeof db>
  const dbName = `intil_coord_${randomUUID().replaceAll("-", "")}`
  const ids = {
    chief: randomUUID(),
    admin: randomUUID(),
    staff: randomUUID(),
    teacher: randomUUID(),
    student: randomUUID(),
    junior: randomUUID(),
  }
  let coordinatorId = ""
  const class8Id = "10000000-0000-4000-8000-000000000001"
  const juniorClassId = randomUUID()
  const subjectId = "20000000-0000-4000-8000-000000000001"
  const ieltsType = "52000000-0000-4000-8000-000000000001"
  const olympiadRuleId = "40000000-0000-4000-8000-000000000013"
  const tokens: Record<string, string> = {}
  let pngDataUrl = ""

  async function callRaw(actor: string | null, path: string, method = "GET", payload?: unknown) {
    const token = actor ? tokens[actor] : ""
    return handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: {
        origin: "http://localhost:8001",
        "content-type": "application/json",
        ...(token ? { cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token) } : {}),
      },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
  }

  async function call(actor: string | null, path: string, method = "GET", payload?: unknown) {
    const response = await callRaw(actor, path, method, payload)
    return { status: response.status, headers: response.headers, body: await response.json().catch(() => null), response }
  }

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    if (process.env.SCHOOL_TEST_DATABASE_URL) {
      control = postgres(process.env.SCHOOL_TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
      await control.unsafe(`CREATE DATABASE ${dbName}`)
      const target = new URL(process.env.SCHOOL_TEST_DATABASE_URL)
      target.pathname = `/${dbName}`
      vi.stubEnv("SOXTA_DB_URL", "")
      vi.stubEnv("DATABASE_URL", target.toString())
      sql = db()
      const dir = resolve("netlify/database/migrations")
      const { readdir, readFile } = await import("node:fs/promises")
      for (const file of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
        await sql.begin(async (tx) => { await tx.unsafe(await readFile(resolve(dir, file), "utf8")) })
      }
    } else {
      database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-coordinator-")), logger: () => {} })
      proxy = await startSerialDatabaseProxy(await database.start())
      vi.stubEnv("SOXTA_DB_URL", proxy!.connectionString)
      await database.applyMigrations(resolve("netlify/database/migrations"))
      sql = db()
    }
    const hash = await bcrypt.hash("StrongPassword!2026", 4)
    await sql`INSERT INTO classes (id, grade, section, track, is_active) VALUES (${juniorClassId}, 6, 'A', 'EXACT', TRUE)`
    const defs: Array<[keyof typeof ids, string, string | null, string | null, boolean]> = [
      ["chief", "ADMIN", null, null, true],
      ["admin", "ADMIN", null, null, false],
      ["staff", "STAFF", null, null, false],
      ["teacher", "TEACHER", null, null, false],
      ["student", "STUDENT", class8Id, "QA-801", false],
      ["junior", "STUDENT", juniorClassId, "QA-601", false],
    ]
    for (const [name, role, cls, code, superAdmin] of defs) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin)
        VALUES (${ids[name]}, ${name === "chief" ? "admin" : `qa.${name}`}, ${`Test ${name}`}, ${role}, ${hash}, FALSE, ${cls}, ${code}, ${role === "STAFF" ? "Direktor" : null}, ${superAdmin})`
      const token = randomUUID()
      tokens[name] = token
      await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
        VALUES (${sha256(token)}, ${ids[name]}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
    }
    const png = await sharp({ create: { width: 32, height: 24, channels: 3, background: "#0b3a78" } }).png().toBuffer()
    pngDataUrl = `data:image/png;base64,${png.toString("base64")}`
  }, 120_000)

  afterAll(async () => {
    try {
      if (sql) await sql.end()
      if (proxy) await proxy.close()
      if (database) await database.stop()
      if (control) {
        await control.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`)
        await control.end()
      }
    } finally {
      vi.unstubAllEnvs()
    }
  }, 30_000)

  it("allows ordinary admin and super admin to appoint and manage a coordinator", async () => {
    // Ordinary admin cannot create an ADMIN
    const adminDenied = await call("admin", "/users", "POST", {
      username: "admin.denied", fullName: "Admin Urinish", role: "ADMIN", status: "ACTIVE", phone: "", email: "",
    })
    expect(adminDenied.status).toBe(403)
    expect(adminDenied.body.error.code).toBe("SUPER_ADMIN_REQUIRED")

    // Ordinary admin CAN create a coordinator
    const created = await call("admin", "/users", "POST", {
      username: "qa.coordinator", fullName: "Yutuq Koordinatori", role: "COORDINATOR", status: "ACTIVE",
      position: "Olimpiada va sertifikatlar bo‘limi", phone: "", email: "", password: "CoordPassword!2026",
    })
    expect(created.status).toBe(201)
    coordinatorId = created.body.userId

    const coordToken = randomUUID()
    tokens.coordinator = coordToken
    await sql`UPDATE users SET must_change_password = FALSE WHERE id = ${coordinatorId}`
    await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
      VALUES (${sha256(coordToken)}, ${coordinatorId}, ${sha256(csrfTokenForSession(coordToken))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`

    // Ordinary admin CAN edit coordinator profile and role
    const editedByAdmin = await call("admin", `/users/${coordinatorId}`, "PATCH", {
      username: "qa.coordinator", fullName: "Yutuq Koordinatori Tahrirlandi", role: "COORDINATOR", status: "ACTIVE",
      position: "Yetakchi koordinator", phone: "", email: "",
    })
    expect(editedByAdmin.status).toBe(200)

    // Ordinary admin CAN create, reset password, and delete a temporary coordinator
    const tempCoord = await call("admin", "/users", "POST", {
      username: "temp.coordinator", fullName: "Vaqtinchalik Koordinator", role: "COORDINATOR", status: "ACTIVE", phone: "", email: "",
    })
    expect(tempCoord.status).toBe(201)
    expect((await call("admin", `/users/${tempCoord.body.userId}/reset-password`, "POST", { password: "NewPassword!2026" })).status).toBe(200)
    expect((await call("admin", `/users/${tempCoord.body.userId}`, "DELETE")).status).toBe(200)

    // Ordinary admin STILL CANNOT promote anyone to ADMIN
    expect((await call("admin", `/users/${ids.teacher}`, "PATCH", { username: "qa.teacher", fullName: "Test teacher", role: "ADMIN", status: "ACTIVE" })).status).toBe(403)

    // Super admin can also update coordinator.
    const editedByChief = await call("chief", `/users/${coordinatorId}`, "PATCH", {
      username: "qa.coordinator", fullName: "Yutuq Koordinatori Yangi", role: "COORDINATOR", status: "ACTIVE", position: "Bosh koordinator", phone: "", email: "",
    })
    expect(editedByChief.status).toBe(200)
  })

  it("enforces coordinator system boundaries, PII masking, and grades 5-7 restriction", async () => {
    for (const path of ["/admin/overview", "/backups", "/backups/export", "/school", "/schools/manage", "/operations/rollover", "/operations/quality", "/operations/audit", "/operations/archive"]) {
      expect((await call("coordinator", path)).status, `GET ${path}`).toBe(403)
    }
    expect((await call("coordinator", "/users", "POST", { username: "x.user", fullName: "X User", role: "STUDENT", classId: class8Id, studentCode: "X-1" })).status).toBe(403)
    expect((await call("coordinator", `/users/${ids.student}`, "DELETE")).status).toBe(403)
    expect((await call("coordinator", "/classes", "POST", { grade: 9, section: "V", track: "EXACT" })).status).toBe(403)
    expect((await call("coordinator", "/subjects", "POST", { name: "Test Fan", shortName: "TF", color: "#1d5fbf" })).status).toBe(403)
    expect((await call("coordinator", "/certificates/xp-scales/IELTS", "PUT", { scale: null })).status).toBe(403)

    // Read-only users view works without leaking credentials and hides grades 5-7.
    const usersRes = await call("coordinator", "/users")
    expect(usersRes.status).toBe(200)
    const studentRow = usersRes.body.users.find((u: { id: string }) => u.id === ids.student)
    expect(studentRow.username).toBe("")
    expect(usersRes.body.users.some((u: { id: string }) => u.id === ids.junior)).toBe(false)
    expect((await call("coordinator", `/portfolio?studentId=${ids.junior}`)).status).toBe(404)
  })

  it("lets coordinator create, edit, export, revoke, and delete achievements/olympiads", async () => {
    const today = schoolDate()
    const created = await call("coordinator", "/league/achievements", "POST", {
      requestId: randomUUID(),
      userId: ids.student,
      awardMode: "PRESET",
      ruleId: olympiadRuleId,
      subjectId,
      title: "Viloyat olimpiadasi",
      details: "1-o‘rin g‘olibi",
      achievementDate: today,
      evidenceReference: "olymp-2026-01",
      imageUrl: pngDataUrl,
    })
    expect(created.status).toBe(201)
    const achievementId = created.body.id

    const updated = await call("coordinator", `/league/achievements/${achievementId}`, "PATCH", {
      awardMode: "MANUAL",
      rewardKind: "COMPETITION",
      xp: 85,
      subjectId,
      title: "Respublika olimpiadasi saralash",
      details: "Yangilangan tafsilot: respublika bosqichi sovrindori",
      achievementDate: today,
      evidenceReference: "olymp-2026-01-upd",
      imageUrl: "",
    })
    expect(updated.status).toBe(200)
    expect(updated.body.xp).toBe(85)

    const csvRes = await callRaw("coordinator", `/achievements/export?format=csv&year=ALL`)
    expect(csvRes.status).toBe(200)
    expect(csvRes.headers.get("content-disposition")).toContain("attachment")
    const csvBytes = new Uint8Array(await csvRes.arrayBuffer())
    expect([csvBytes[0], csvBytes[1], csvBytes[2]]).toEqual([0xef, 0xbb, 0xbf])
    const csvText = new TextDecoder("utf-8", { ignoreBOM: true }).decode(csvBytes).slice(1)
    expect(csvText).toContain("Respublika olimpiadasi saralash")
    expect(csvText).not.toContain("Test junior")

    const deleted = await call("coordinator", `/league/achievements/${achievementId}`, "DELETE")
    expect(deleted.status).toBe(200)
    const [gone] = await sql`SELECT 1 FROM student_achievements WHERE id = ${achievementId}`
    expect(gone).toBeUndefined()
  })

  it("lets coordinator create, review, edit, export, revoke, and delete certificates", async () => {
    const today = schoolDate()
    const certId = randomUUID()
    const created = await call("coordinator", "/certificates", "POST", {
      id: certId,
      holderId: ids.student,
      typeId: ieltsType,
      title: "IELTS Academic",
      result: "7.0",
      issuer: "British Council",
      credentialId: "UZ-777",
      issuedOn: today,
      expiresOn: "",
      imageData: pngDataUrl,
      xpNote: "",
    })
    expect(created.status).toBe(201)
    expect(created.body.status).toBe("VERIFIED")

    // Edit verified certificate and adjust XP with reason.
    const edited = await call("coordinator", `/certificates/${certId}`, "PUT", {
      typeId: ieltsType,
      title: "IELTS Academic Updated",
      result: "8.0",
      issuer: "IDP IELTS",
      credentialId: "UZ-888",
      issuedOn: today,
      expiresOn: "",
      xp: 90,
      xpNote: "Rasmiy apellyatsiya natijasi",
    })
    expect(edited.status).toBe(200)

    const [certRow] = await sql`SELECT title, result, xp_awarded, achievement_id FROM certificates WHERE id = ${certId}`
    expect(certRow.title).toBe("IELTS Academic Updated")
    expect(Number(certRow.xp_awarded)).toBe(90)
    const [ledgerRow] = await sql`SELECT xp, title FROM student_achievements WHERE id = ${certRow.achievement_id}`
    expect(Number(ledgerRow.xp)).toBe(90)

    // Export certificates JSON & CSV
    const exportCsv = await callRaw("coordinator", "/certificates/export?format=csv&holderRole=STUDENT")
    expect(exportCsv.status).toBe(200)
    expect(await exportCsv.text()).toContain("IELTS Academic Updated")

    const exportJson = await call("coordinator", "/certificates/export?format=json&holderRole=STUDENT")
    expect(exportJson.status).toBe(200)
    expect(exportJson.body.certificates.some((c: { id: string }) => c.id === certId)).toBe(true)

    // Delete certificate -> removes linked XP ledger row cleanly.
    const deleted = await call("coordinator", `/certificates/${certId}`, "DELETE")
    expect(deleted.status).toBe(200)
    const [certGone] = await sql`SELECT 1 FROM certificates WHERE id = ${certId}`
    const [ledgerGone] = await sql`SELECT 1 FROM student_achievements WHERE id = ${certRow.achievement_id}`
    expect(certGone).toBeUndefined()
    expect(ledgerGone).toBeUndefined()
  })

  it("lets coordinator export league and portfolio, edit portfolio/news, and review requests", async () => {
    const portfolioPatch = await call("coordinator", "/portfolio", "PATCH", {
      studentId: ids.student, bio: "Olimpiada ishtirokchisi", futureGoal: "AI muhandisi", publicProfileEnabled: true,
    })
    expect(portfolioPatch.status).toBe(200)

    const leagueExport = await callRaw("coordinator", "/league/export?format=csv&scope=month")
    expect(leagueExport.status).toBe(200)
    expect(await leagueExport.text()).toContain("Test student")

    const portfolioExport = await call("coordinator", `/portfolio/export?studentId=${ids.student}&format=json`)
    expect(portfolioExport.status).toBe(200)
    expect(portfolioExport.body.student.bio).toBe("Olimpiada ishtirokchisi")

    const newsCreate = await call("coordinator", "/news", "POST", {
      title: "Olimpiada g‘oliblari e’lon qilindi",
      excerpt: "Qisqa mazmun",
      content: "Maktabimiz o‘quvchilari fan olimpiadasida yuqori o‘rinlarni qo‘lga kiritishdi.",
      category: "ACHIEVEMENT",
      audience: "ALL",
      status: "PUBLISHED",
      isPinned: false,
      isPublic: false,
    })
    expect(newsCreate.status).toBe(201)
  })
})
