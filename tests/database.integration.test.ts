import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve, join } from "node:path"
import { gzipSync, gunzipSync } from "node:zlib"
import bcrypt from "bcryptjs"
import { NetlifyDB } from "@netlify/database-dev"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { db, csrfTokenForSession, sha256 } from "../netlify/functions/server"
import * as server from "../netlify/functions/server"
import { deleteStoredImage, persistDataImage, readStoredImage } from "../netlify/functions/media-handlers"
import { recoveryData } from "../netlify/functions/recovery-handlers"

const mediaRead = vi.hoisted(() => ({ hook: null as null | (() => Promise<void>) }))
const media = vi.hoisted(() => new Map<string, { data: Uint8Array; metadata: { contentType: string } }>())
vi.mock("@netlify/blobs", () => ({ getStore: () => ({
  getWithMetadata: async (key: string) => { if (mediaRead.hook) await mediaRead.hook(); return media.get(key) ?? null },
  set: async (key: string, data: ArrayBuffer, options: { metadata: { contentType: string } }) => { media.set(key, { data: new Uint8Array(data), metadata: options.metadata }) },
  delete: async (key: string) => { media.delete(key) },
}) }))

// Explicit opt-in: this starts an isolated PostgreSQL-compatible server in /tmp.
// It never opens or seeds the user's real_db directory.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("database/API regressions", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const ids = { chief: randomUUID(), admin: randomUUID(), other: randomUUID(), student: randomUUID(), teacher: randomUUID(), oldTeacher: randomUUID() }
  const classId = "10000000-0000-4000-8000-000000000001"
  const subjectId = "20000000-0000-4000-8000-000000000001"
  const password = "TestPassword!2026"
  const tokens: Record<string, string> = {}
  async function session(name: keyof typeof ids) {
    const token = randomUUID()
    tokens[name] = token
    await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
      VALUES (${sha256(token)}, ${ids[name]}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
  }
  async function call(name: keyof typeof ids | null, path: string, method = "GET", payload?: unknown) {
    const token = name ? tokens[name] : ""
    return handler(new Request(`http://localhost:8001/api${path}`, {
      method, headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: token ? `intilschool_session=${token}` : "", "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(path === "/league/achievements" && method === "POST" ? { requestId: randomUUID(), ...payload as object } : payload) }),
    }), {} as Context)
  }
  beforeAll(async () => {
    // Never inherit a real database override from the invoking shell.
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-regression-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash(password, 4)
    for (const [name, id] of Object.entries(ids)) {
      const role = name === "student" ? "STUDENT" : name.toLowerCase().includes("teacher") ? "TEACHER" : "ADMIN"
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, is_super_admin)
        VALUES (${id}, ${name === "chief" ? "admin" : `qa.${name}`}, ${`Test ${name}`}, ${role}, ${hash}, FALSE, ${role === "STUDENT" ? classId : null}, ${role === "STUDENT" ? "QA-01" : null}, ${name === "chief"})`
      await session(name as keyof typeof ids)
    }
    await sql`INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (${ids.teacher}, ${subjectId}), (${ids.oldTeacher}, ${subjectId})`
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
      VALUES (${randomUUID()}, ${classId}, ${subjectId}, ${ids.teacher}, 1, '30000000-0000-4000-8000-000000000001', ${ids.chief})`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("blocks ordinary admin deletion in both directions and protects chief", async () => {
    const parallel = await Promise.all([call("admin", `/users/${ids.other}`, "DELETE"), call("other", `/users/${ids.admin}`, "DELETE")])
    expect(parallel.map((response) => response.status)).toEqual([403, 403])
    expect((await call("admin", `/users/${ids.chief}`, "DELETE")).status).toBe(403)
    expect((await call("chief", `/users/${ids.chief}`, "DELETE")).status).toBe(409)
    expect((await call("admin", `/users/${ids.chief}/reset-password`, "POST", { password })).status).toBe(403)
    expect((await call("admin", `/users/${ids.other}`, "PATCH", { username: "qa.other", fullName: "Other Admin", role: "TEACHER", subjectIds: [subjectId] })).status).toBe(403)
  })
  it("lets chief delete an ordinary admin, then denies reactivation and login", async () => {
    expect((await call("chief", `/users/${ids.other}`, "DELETE")).status).toBe(200)
    expect((await call("chief", `/users/${ids.other}`, "PATCH", { username: "qa.other", fullName: "Other Admin", role: "ADMIN" })).status).toBe(404)
    expect((await call(null, "/auth/login", "POST", { username: "qa.other", password })).status).toBe(401)
  })
  it("keeps a scheduled teacher until lessons are reassigned", async () => {
    expect((await call("chief", `/users/${ids.teacher}`, "DELETE")).status).toBe(409)
    const [user] = await sql`SELECT archived_at FROM users WHERE id = ${ids.teacher}`
    expect(user.archived_at).toBe(null)
  })
  it("saves profile fields and split names without fabricated identity values", async () => {
    const res = await call("chief", `/users/${ids.student}`, "PATCH", { username: "qa.student", fullName: "Aziz Karimov Ali", role: "STUDENT", classId, studentCode: "QA-01", birthDate: "2010-01-01", pinfl: "", address: "", bio: "Test bio", futureGoal: "Research" })
    expect(res.status).toBe(200)
    const [user] = await sql`SELECT first_name, last_name, middle_name, pinfl, address, bio FROM users WHERE id = ${ids.student}`
    expect(user).toMatchObject({ first_name: "Aziz", last_name: "Karimov", middle_name: "Ali", pinfl: "", address: "", bio: "Test bio" })
    const ownProfile = await call("chief", "/auth/profile", "PATCH", { firstName: "Chief", lastName: "Admin", pinfl: "", position: null })
    expect(ownProfile.status).toBe(200)
    const me = await (await call("chief", "/auth/me")).json()
    expect(me.user.pinfl).toBe("")
    expect(me.user.region).toBe("")
  })
  // Ustozlar ligasi o‘chirilgan: fan bo‘yicha o‘quvchi yutug‘i endi ustozga XP bermaydi va ustoz tanlash shart emas.
  it("awards a historical subject result without teacher XP and revokes it with a reason", async () => {
    const award = { userId: ids.student, subjectId, awardMode: "MANUAL", xp: 40, title: "Test achievement", details: "Historical result", achievementDate: "2025-10-01" }
    const response = await call("chief", "/league/achievements", "POST", award)
    expect(response.status).toBe(201)
    const result = await response.json()
    // Taking XP back needs a reason, and the reason stays on both rows.
    expect((await call("chief", `/league/achievements/${result.id}/revoke`, "POST", { reason: "" })).status).toBe(400)
    expect((await call("chief", `/league/achievements/${result.id}/revoke`, "POST", { reason: "Hujjat soxta chiqdi" })).status).toBe(200)
    expect((await call("chief", `/league/achievements/${result.id}/revoke`, "POST", { reason: "Hujjat soxta chiqdi" })).status).toBe(409)
    const records = await sql`SELECT status, revoke_reason, revoked_by FROM student_achievements WHERE id = ${result.id} OR metadata->>'sourceAchievementId' = ${result.id}`
    expect(records).toHaveLength(1)
    expect(records.every((row) => row.status === "REVOKED" && row.revoked_by === ids.chief && String(row.revoke_reason).includes("Hujjat soxta chiqdi"))).toBe(true)
  })
  it("rejects teacher XP awards and hides teacher XP history and recognition endpoints", async () => {
    const response = await call("chief", "/league/achievements", "POST", {
      userId: ids.teacher, awardMode: "MANUAL", xp: 40, title: "Teacher reward", details: "Must not award teacher XP", achievementDate: "2026-01-01",
    })
    expect(response.status).toBe(400)
    expect((await call("teacher", "/operations/requests", "POST", {
      id: randomUUID(), kind: "ACHIEVEMENT", title: "Teacher reward", details: "Must not request teacher XP", achievementDate: "2026-01-01",
    })).status).toBe(400)
    expect(await sql`SELECT id FROM student_achievements WHERE student_id = ${ids.teacher}`).toHaveLength(0)
    expect((await call("teacher", "/achievements")).status).toBe(403)
    expect((await call("chief", `/achievements?userId=${ids.teacher}`)).status).toBe(404)
    const roster = await (await call("chief", "/achievements/users")).json()
    expect(roster.users.some((user: { role: string }) => user.role === "TEACHER")).toBe(false)
    for (const role of ["chief", "teacher", "student"] as const) {
      expect((await call(role, "/teacher-awards")).status).toBe(404)
    }
  })
  it("uses the same September–August year in league and personal XP", async () => {
    for (const [month, xp] of [["2025-09", 10], ["2026-01", 20], ["2026-08", 30], ["2026-09", 40]] as const) {
      await sql`INSERT INTO student_achievements (id, student_id, rule_id, title, details, month_key, achievement_date, xp, status, awarded_by, approved_by)
        SELECT ${randomUUID()}, ${ids.student}, id, 'Year boundary', 'Test record', ${month}, ${`${month}-01`}, ${xp}, 'APPROVED', ${ids.chief}, ${ids.chief} FROM xp_rules WHERE code = 'MANUAL_AWARD'`
    }
    const league = await (await call("chief", "/league?month=2026-01")).json()
    expect(league.year).toBe("2025")
    expect(league.yearlyLeaderboard.find((row: { studentId: string }) => row.studentId === ids.student).totalXp).toBe(60)
    const personal = await (await call("chief", `/achievements?userId=${ids.student}&year=2025`)).json()
    expect(personal.user.yearlyXp).toBe(60)
  })
  it("does not change the subject of a finalized month", async () => {
    await sql`INSERT INTO subject_months (id, month_key, subject_id, winner_student_id, nomination_name, chosen_by)
      VALUES (${randomUUID()}, '2025-07', ${subjectId}, ${ids.student}, 'Matematika bilimdoni', ${ids.chief})`
    const response = await call("chief", "/league/subject-month", "PUT", { monthKey: "2025-07", subjectId: "20000000-0000-4000-8000-000000000002" })
    expect(response.status).toBe(409)
    const [month] = await sql`SELECT subject_id, nomination_name FROM subject_months WHERE month_key = '2025-07'`
    expect(month).toMatchObject({ subject_id: subjectId, nomination_name: "Matematika bilimdoni" })
  })
  it("rejects an old-password login if a reset occurs during verification", async () => {
    const originalCompare = bcrypt.compare.bind(bcrypt)
    const hash = await bcrypt.hash("ResetPassword!2026", 4)
    const spy = vi.spyOn(bcrypt, "compare").mockImplementationOnce(async (value, observedHash) => {
      const valid = await originalCompare(value, observedHash)
      await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${ids.student}`
      await sql`DELETE FROM sessions WHERE user_id = ${ids.student}`
      return valid
    })
    try {
      const response = await call(null, "/auth/login", "POST", { username: "qa.student", password })
      expect(response.status).toBe(401)
      expect(await sql`SELECT 1 FROM sessions WHERE user_id = ${ids.student}`).toHaveLength(0)
    } finally {
      spy.mockRestore()
      await sql`UPDATE users SET password_hash = ${await bcrypt.hash(password, 4)} WHERE id = ${ids.student}`
      await session("student")
    }
  })
  it("does not let an in-flight password change overwrite an admin reset", async () => {
    const originalCompare = bcrypt.compare.bind(bcrypt)
    const hash = await bcrypt.hash("ResetPassword!2026", 4)
    const spy = vi.spyOn(bcrypt, "compare").mockImplementationOnce(async (value, observedHash) => {
      const valid = await originalCompare(value, observedHash)
      await sql`UPDATE users SET password_hash = ${hash} WHERE id = ${ids.student}`
      await sql`DELETE FROM sessions WHERE user_id = ${ids.student}`
      return valid
    })
    try {
      expect((await call("student", "/auth/change-password", "POST", { currentPassword: password, newPassword: "NewPassword!2026" })).status).toBe(409)
      const [user] = await sql`SELECT password_hash FROM users WHERE id = ${ids.student}`
      expect(user.password_hash).toBe(hash)
    } finally {
      spy.mockRestore()
      await sql`UPDATE users SET password_hash = ${await bcrypt.hash(password, 4)} WHERE id = ${ids.student}`
      await session("student")
    }
  })
  it("counts failed login attempts across different IP addresses", async () => {
    for (let i = 0; i < 10; i++) await sql`INSERT INTO login_attempts (username, ip_address, succeeded) VALUES ('qa.student', ${`198.51.100.${i + 1}`}, FALSE)`
    expect((await call(null, "/auth/login", "POST", { username: "qa.student", password })).status).toBe(429)
    await sql`DELETE FROM login_attempts WHERE username = 'qa.student'`
  })
  it("reserves rate-limit capacity before concurrent password verification", async () => {
    await sql`INSERT INTO login_attempts (username, ip_address, succeeded) SELECT 'qa.student', '198.51.100.1', FALSE FROM generate_series(1, 9)`
    const responses = await Promise.all([1, 2, 3].map(() => call(null, "/auth/login", "POST", { username: "qa.student", password: "wrong" })))
    expect(responses.map(r => r.status).sort()).toEqual([401, 429, 429])
    await sql`DELETE FROM login_attempts WHERE username = 'qa.student'`
  })
  it("rolls back XP if audit fails and replays a successful submission only once", async () => {
    const payload = { requestId: randomUUID(), userId: ids.student, awardMode: "MANUAL", xp: 7, title: "Atomic XP", details: "Security regression", achievementDate: "2025-10-01" }
    const spy = vi.spyOn(server, "audit").mockRejectedValueOnce(new Error("Simulated audit outage"))
    try {
      const failed = await call("chief", "/league/achievements", "POST", payload)
      expect(failed.status).toBe(500)
      expect((await failed.json()).error.code).toBe("INTERNAL_ERROR")
      expect(await sql`SELECT 1 FROM student_achievements WHERE title = 'Atomic XP'`).toHaveLength(0)
    } finally { spy.mockRestore() }
    const results = await Promise.all([1, 2].map(() => call("chief", "/league/achievements", "POST", payload)))
    expect(results.map(r => r.status)).toEqual([201, 201])
    expect(await results[0].json()).toEqual(await results[1].json())
    expect(await sql`SELECT 1 FROM student_achievements WHERE title = 'Atomic XP'`).toHaveLength(1)
    expect((await call("chief", "/league/achievements", "POST", { ...payload, xp: 8 })).status).toBe(409)
  })
  it("copies reused media keys and keeps referenced images during cleanup", async () => {
    const url = process.env.SOXTA_DB_URL
    process.env.SOXTA_DB_URL = "" // Use the mocked production Blob store with the already-open test DB.
    const firstId = randomUUID(), secondId = randomUUID()
    try {
      const first = await persistDataImage("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWM4IadxQk6DAUIBACAWBDmCyun5AAAAAElFTkSuQmCC", "news", firstId)
      const second = await persistDataImage(first, "news", secondId)
      expect(second).not.toBe(first)
      expect(second).toContain(secondId)
      await sql`INSERT INTO news_posts (id, title, content, category, audience, status, cover_image_url, created_by, updated_by)
        VALUES (${secondId}, 'Copy regression', 'Test content', 'NEWS', 'ALL', 'DRAFT', ${second}, ${ids.chief}, ${ids.chief})`
      await deleteStoredImage(first)
      await deleteStoredImage(second)
      // Uploads are decoded and re-encoded, so the copy is webp, not the
      // original PNG bytes. What matters is that it survived the cleanup.
      expect(await readStoredImage(second)).toMatchObject({ contentType: "image/webp" })
      expect((await readStoredImage(second)).data.length).toBeGreaterThan(0)
      expect(media.has(first)).toBe(false)
      await sql`DELETE FROM news_posts WHERE id = ${secondId}`
      await deleteStoredImage(second)
      expect(media.has(second)).toBe(false)
    } finally { process.env.SOXTA_DB_URL = url }
  })
  it("refuses to disable Saturday while Saturday lessons exist", async () => {
    const settings = { name: "Test school", shortName: "Test", address: "", phone: "", email: "", academicYear: "2026–2027", directorName: "", saturdayLessonsEnabled: true }
    expect((await call("chief", "/school", "PATCH", settings)).status).toBe(200)
    const lesson = randomUUID()
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
      VALUES (${lesson}, ${classId}, ${subjectId}, ${ids.teacher}, 6, '30000000-0000-4000-8000-000000000001', ${ids.chief})`
    expect((await call("chief", "/school", "PATCH", { ...settings, saturdayLessonsEnabled: false })).status).toBe(409)
    await sql`DELETE FROM timetable_entries WHERE id = ${lesson}`
    expect((await call("chief", "/school", "PATCH", { ...settings, saturdayLessonsEnabled: false })).status).toBe(200)
  })
  it("embeds snapshot media before a concurrent writer can clean it up", async () => {
    const id = randomUUID(), key = `media/news/${id}.png`
    media.set(key, { data: new Uint8Array([137, 80, 78, 71]), metadata: { contentType: "image/png" } })
    await sql`INSERT INTO news_posts (id, title, content, category, audience, status, cover_image_url, created_by, updated_by)
      VALUES (${id}, 'Snapshot race', 'Test content', 'NEWS', 'ALL', 'DRAFT', ${key}, ${ids.chief}, ${ids.chief})`
    let release!: () => void, entered!: () => void
    const ready = new Promise<void>(resolve => { entered = resolve })
    const gate = new Promise<void>(resolve => { release = resolve })
    mediaRead.hook = async () => { entered(); await gate }
    const exporting = recoveryData()
    await ready
    const editing = sql`UPDATE news_posts SET cover_image_url = NULL WHERE id = ${id}`.then(() => { media.delete(key) })
    release()
    try {
      const backup = JSON.parse((await exporting).toString())
      expect(backup.media[key].data).toBe(Buffer.from([137, 80, 78, 71]).toString('base64'))
      await editing
      expect(media.has(key)).toBe(false)
    } finally { release(); mediaRead.hook = null; await sql`DELETE FROM news_posts WHERE id = ${id}` }
  })
  it("rejects an in-flight restore after the chief password and session change", async () => {
    const backup = JSON.parse((await recoveryData()).toString())
    backup.data.school[0].name = "Must not restore"
    const originalCompare = bcrypt.compare.bind(bcrypt)
    const spy = vi.spyOn(bcrypt, "compare").mockImplementationOnce(async (value, hash) => {
      const valid = await originalCompare(value, hash)
      await sql`UPDATE users SET password_hash = ${await bcrypt.hash("ResetPassword!2026", 4)} WHERE id = ${ids.chief}`
      await sql`DELETE FROM sessions WHERE user_id = ${ids.chief}`
      return valid
    })
    try {
      expect((await call("chief", "/backups/restore", "POST", { backup, currentPassword: password, confirmation: "TIKLASH" })).status).toBe(400)
      const [school] = await sql`SELECT name FROM schools`
      expect(school.name).not.toBe("Must not restore")
    } finally {
      spy.mockRestore()
      await sql`UPDATE users SET password_hash = ${await bcrypt.hash(password, 4)} WHERE id = ${ids.chief}`
      await session("chief")
    }
  })
  it("exports chunked gzip, restores atomically and preserves maintenance", async () => {
    // Cross the former 10,000-row restore limit using real database records.
    await sql`INSERT INTO student_achievements (id, student_id, rule_id, title, details, month_key, achievement_date, xp, status, awarded_by, approved_by)
      SELECT gen_random_uuid(), ${ids.student}, rule.id, 'Bulk regression', 'Test record', '2025-10', '2025-10-01', 1, 'APPROVED', ${ids.chief}, ${ids.chief}
      FROM xp_rules rule CROSS JOIN generate_series(1, 10001) WHERE rule.code = 'MANUAL_AWARD'`
    const newsId = randomUUID()
    const key = `media/news/${newsId}.png`
    const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4MsAAAAASUVORK5CYII=", "base64")
    media.set(key, { data: image, metadata: { contentType: "image/png" } })
    await sql`INSERT INTO news_posts (id, title, content, category, audience, status, cover_image_url, created_by, updated_by)
      VALUES (${newsId}, 'Media recovery', 'Image must survive an export and restore.', 'NEWS', 'ALL', 'DRAFT', ${key}, ${ids.chief}, ${ids.chief})`
    // classes → users (class teacher) and users → classes form a cycle a restore must survive.
    await sql`UPDATE classes SET homeroom_teacher_id = ${ids.teacher} WHERE id = ${classId}`
    const exported = await call("chief", "/backups/recovery-export", "POST", { currentPassword: password })
    expect(exported.status).toBe(200)
    const transfer = await exported.json()
    const chunks = []
    for (let i = 0; i < transfer.chunkCount; i++) {
      expect((await call("admin", `/backups/transfers/${transfer.transferId}/${i}`)).status).toBe(404)
      const part = await (await call("chief", `/backups/transfers/${transfer.transferId}/${i}`)).json()
      chunks.push(Buffer.from(part.data, "base64"))
    }
    const backup = JSON.parse(gunzipSync(Buffer.concat(chunks)).toString())
    expect(backup.data.users).toHaveLength(6)
    expect(backup.data.achievements.length).toBeGreaterThan(10000)
    expect(backup.media[key].data).toBe(image.toString("base64"))
    media.clear() // The source Blob store is gone; recovery must use the embedded image.
    await sql`UPDATE platform_settings SET maintenance_enabled = TRUE WHERE singleton = TRUE`
    await sql`UPDATE schools SET name = 'Changed after backup'`
    const removedActor = randomUUID(), retainedBackup = randomUUID(), orphanBackup = randomUUID()
    await sql`INSERT INTO users (id, username, full_name, role, password_hash) VALUES (${removedActor}, 'qa.afterexport', 'After export', 'ADMIN', ${await bcrypt.hash(password, 4)})`
    await sql`INSERT INTO audit_logs (actor_id, action, target_type, result) VALUES (${removedActor}, 'HISTORY_AFTER_EXPORT', 'TEST', 'SUCCESS')`
    await sql`INSERT INTO backups (id, requested_by, status) VALUES (${retainedBackup}, ${ids.chief}, 'COMPLETED'), (${orphanBackup}, ${removedActor}, 'COMPLETED')`
    const upload = await (await call("chief", "/backups/upload", "POST", { chunkCount: chunks.length })).json()
    for (let i = 0; i < chunks.length; i++) expect((await call("chief", `/backups/transfers/${upload.transferId}/${i}`, "PUT", { data: chunks[i].toString("base64") })).status).toBe(200)
    const restored = await call("chief", "/backups/restore", "POST", { transferId: upload.transferId, currentPassword: password, confirmation: "TIKLASH" })
    expect(restored.status, await restored.text()).toBe(200)
    const [history] = await sql`SELECT actor_id, metadata FROM audit_logs WHERE action = 'HISTORY_AFTER_EXPORT'`
    expect(history.actor_id).toBe(null)
    expect(history.metadata.originalActorUsername).toBe('qa.afterexport')
    expect(await sql`SELECT 1 FROM backups WHERE id = ${retainedBackup}`).toHaveLength(1)
    expect(await sql`SELECT 1 FROM audit_logs WHERE action = 'BACKUP_HISTORY_PRESERVED' AND target_id = ${orphanBackup}`).toHaveLength(1)
    const [setting] = await sql`SELECT maintenance_enabled FROM platform_settings`
    expect(setting.maintenance_enabled).toBe(true)
    const [school] = await sql`SELECT name FROM schools`
    expect(school.name).toBe(backup.data.school[0].name)
    const [homeroom] = await sql`SELECT homeroom_teacher_id FROM classes WHERE id = ${classId}`
    expect(homeroom.homeroom_teacher_id).toBe(ids.teacher)
    const [news] = await sql`SELECT cover_image_url FROM news_posts WHERE id = ${newsId}`
    expect(news.cover_image_url).toBe(`data:image/png;base64,${image.toString("base64")}`)
    const [count] = await sql`SELECT COUNT(*)::int AS total FROM student_achievements`
    expect(count.total).toBe(backup.data.achievements.length)
    expect((await call("chief", "/auth/me")).status).toBe(401)
    await session("chief")
  }, 30_000)
  it("rejects broken foreign keys and leaves existing data intact", async () => {
    const backup = JSON.parse((await recoveryData()).toString())
    backup.data.users.find((user: { id: string }) => user.id === ids.student).class_id = randomUUID()
    const compressed = gzipSync(Buffer.from(JSON.stringify(backup)))
    const chunkBytes = 512 * 1024
    const chunkCount = Math.ceil(compressed.length / chunkBytes)
    const upload = await call("chief", "/backups/upload", "POST", { chunkCount })
    expect(upload.status).toBe(200)
    const { transferId } = await upload.json()
    for (let index = 0; index < chunkCount; index++) {
      expect((await call("chief", `/backups/transfers/${transferId}/${index}`, "PUT", {
        data: compressed.subarray(index * chunkBytes, (index + 1) * chunkBytes).toString("base64"),
      })).status).toBe(200)
    }
    const response = await call("chief", "/backups/restore", "POST", { transferId, currentPassword: password, confirmation: "TIKLASH" })
    expect(response.status).toBe(400)
    const [student] = await sql`SELECT class_id FROM users WHERE id = ${ids.student}`
    expect(student.class_id).toBe(classId)
    expect((await call("chief", "/auth/me")).status).toBe(200)
    await session("admin")
    expect((await call("admin", "/backups/upload", "POST", { chunkCount: 1 })).status).toBe(403)
  })
})
