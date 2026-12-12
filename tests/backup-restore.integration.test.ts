import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import bcrypt from "bcryptjs"
import { NetlifyDB } from "@netlify/database-dev"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { recoveryTables } from "../netlify/functions/recovery-format"
import { csrfTokenForSession, db, sha256 } from "../netlify/functions/server"
import { decryptBackup, encryptBackup } from "../src/lib/backup-crypto"

const media = vi.hoisted(() => new Map<string, { data: Uint8Array; metadata: { contentType: string } }>())
vi.mock("@netlify/blobs", () => ({ getStore: () => ({
  getWithMetadata: async (key: string) => media.get(key) ?? null,
  set: async (key: string, data: ArrayBuffer, options: { metadata: { contentType: string } }) => { media.set(key, { data: new Uint8Array(data), metadata: options.metadata }) },
  delete: async (key: string) => { media.delete(key) },
}) }))

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4MsAAAAASUVORK5CYII=", "base64")
/** Columns that may hold an image key; a local database restores them as data URLs. */
const IMAGE_COLUMNS = new Set(["cover_image_url", "cover_image", "photo", "image_url", "image_data"])

// The whole path an administrator takes: download a recovery backup, protect it
// with a password, damage the live data, check the file, restore it — and get
// back exactly what was there, table by table and row by row.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("backup and restore, end to end", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const password = "TestPassword!2026"
  const classA = "10000000-0000-4000-8000-000000000001"
  const classB = "10000000-0000-4000-8000-000000000002"
  const subject = "20000000-0000-4000-8000-000000000001"
  const slot = "30000000-0000-4000-8000-000000000001"
  const ids = { chief: randomUUID(), admin: randomUUID(), staff: randomUUID(), teacher: randomUUID(), teacher2: randomUUID(), student: randomUUID(), student2: randomUUID() }
  const tokens: Record<string, string> = {}
  const certificateId = randomUUID()
  const newsId = randomUUID()
  const certificateKey = `media/certificates/${certificateId}.png`
  const newsKey = `media/news/${newsId}.png`

  async function session(name: keyof typeof ids) {
    tokens[name] = randomUUID()
    await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
      VALUES (${sha256(tokens[name])}, ${ids[name]}, ${sha256(csrfTokenForSession(tokens[name]))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
  }
  async function call(name: keyof typeof ids, path: string, method = "GET", payload?: unknown) {
    const token = tokens[name]
    const response = await handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
    return { status: response.status, body: await response.json().catch(() => null) }
  }

  /** Every backed-up table, rows sorted, so two snapshots compare as plain JSON. */
  async function snapshot() {
    const result: Record<string, string[]> = {}
    for (const [key, table] of Object.entries(recoveryTables)) {
      const rows = await sql.unsafe(`SELECT * FROM ${table}`)
      result[key] = rows.map((row) => JSON.stringify(Object.fromEntries(Object.entries(row).sort(([a], [b]) => a.localeCompare(b)).map(([column, value]) => {
        // An image key comes back as the same picture in a data URL (local database).
        if (IMAGE_COLUMNS.has(column) && typeof value === "string" && value.startsWith("media/")) return [column, `data:image/png;base64,${PNG.toString("base64")}`]
        return [column, value]
      })))).sort()
    }
    return result
  }

  async function upload(bytes: Buffer) {
    const chunkBytes = 512 * 1024
    const chunkCount = Math.max(1, Math.ceil(bytes.length / chunkBytes))
    const started = await call("chief", "/backups/upload", "POST", { chunkCount })
    expect(started.status).toBe(200)
    for (let index = 0; index < chunkCount; index++) {
      const part = await call("chief", `/backups/transfers/${started.body.transferId}/${index}`, "PUT", { data: bytes.subarray(index * chunkBytes, (index + 1) * chunkBytes).toString("base64") })
      expect(part.status).toBe(200)
    }
    return started.body.transferId as string
  }

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-restore-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash(password, 4)
    const people: [keyof typeof ids, string, string, string | null][] = [
      ["chief", "admin", "ADMIN", null], ["admin", "qa.admin", "ADMIN", null], ["staff", "qa.staff", "STAFF", null],
      ["teacher", "qa.teacher", "TEACHER", null], ["teacher2", "qa.teacher2", "TEACHER", null], ["student", "qa.student", "STUDENT", classA], ["student2", "qa.student2", "STUDENT", classB],
    ]
    for (const [name, username, role, classId] of people) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin, phone, email, birth_date)
        VALUES (${ids[name]}, ${username}, ${`Test ${name}`}, ${role}, ${hash}, FALSE, ${classId}, ${role === "STUDENT" ? `QA-${name}` : null},
          ${role === "STAFF" ? "Direktor" : null}, ${name === "chief"}, '+998901234567', ${`${name}@example.uz`}, '2010-05-01')`
      await session(name)
    }
    const { chief, staff, teacher, teacher2, student, student2 } = ids
    const lesson = randomUUID(), achievement = randomUUID(), choiceAchievement = randomUUID()
    await sql`UPDATE classes SET homeroom_teacher_id = ${teacher} WHERE id = ${classA}`
    await sql`UPDATE schools SET name = 'Backup test maktabi', academic_year = '2026–2027'`
    await sql`INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (${teacher}, ${subject}), (${teacher2}, ${subject})`
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, room, updated_by)
      VALUES (${lesson}, ${classA}, ${subject}, ${teacher}, 1, ${slot}, '204', ${chief})`
    await sql`INSERT INTO club_schedule_entries (id, name, teacher_id, weekday, start_time, end_time, created_by, updated_by)
      VALUES (${randomUUID()}, 'Robototexnika', ${teacher}, 3, '16:00', '17:30', ${chief}, ${chief})`
    const [manual] = await sql`SELECT id FROM xp_rules WHERE code = 'MANUAL_AWARD'`
    await sql`INSERT INTO student_achievements (id, student_id, rule_id, subject_id, title, details, month_key, achievement_date, xp, status, awarded_by, approved_by, source)
      VALUES (${achievement}, ${student}, ${manual.id}, ${subject}, 'Viloyat olimpiadasi', 'Matematika, 2-o‘rin', '2026-09', '2026-09-10', 40, 'APPROVED', ${chief}, ${chief}, 'ADMIN_REWARD'),
             (${choiceAchievement}, ${student}, ${manual.id}, ${subject}, 'Teacher’s Choice', 'Faollik', '2026-09', '2026-09-11', 10, 'APPROVED', ${teacher}, ${teacher}, 'TEACHER_CHOICE')`
    await sql`INSERT INTO teacher_choices (id, teacher_id, student_id, class_id, month_key, achievement_id)
      VALUES (${randomUUID()}, ${teacher}, ${student}, ${classA}, '2026-09', ${choiceAchievement})`
    await sql`INSERT INTO teacher_awards (id, teacher_id, award_type, period_key, title, awarded_at, awarded_by)
      VALUES (${randomUUID()}, ${teacher}, 'MONTHLY', '2026-09', 'Sentabr oyining eng yaxshi ustozi', '2026-09-15', ${staff})`
    await sql`INSERT INTO attendance_summaries (student_id, month_key, present_days, unexcused_absences, updated_by) VALUES (${student}, '2026-09', 12, 1, ${staff})`
    await sql`INSERT INTO library_summaries (student_id, month_key, books_read, updated_by) VALUES (${student}, '2026-09', 3, ${staff})`
    await sql`INSERT INTO subject_months (id, month_key, subject_id, nomination_name) VALUES (${randomUUID()}, '2026-09', ${subject}, 'Matematika oyi')`
    await sql`INSERT INTO podcast_episodes (id, month_key, title, created_by) VALUES (${randomUUID()}, '2026-09', 'Maktab hayoti', ${chief})`
    media.set(newsKey, { data: PNG, metadata: { contentType: "image/png" } })
    await sql`INSERT INTO news_posts (id, title, content, category, audience, status, published_at, cover_image_url, created_by, updated_by)
      VALUES (${newsId}, 'Yangi o‘quv yili', 'Tabriklaymiz!', 'NEWS', 'ALL', 'PUBLISHED', NOW(), ${newsKey}, ${chief}, ${chief})`
    await sql`INSERT INTO team_members (id, full_name, created_by) VALUES (${randomUUID()}, 'Aziza Karimova', ${chief})`
    await sql`INSERT INTO school_requests (id, created_by, target_id, kind, title, details, subject_id, achievement_date, payload_hash)
      VALUES (${randomUUID()}, ${teacher}, ${student}, 'ACHIEVEMENT', 'Tuman olimpiadasi', 'Fizika, 1-o‘rin', ${subject}, '2026-09-12', 'hash-1')`
    await sql`INSERT INTO lesson_occurrences (lesson_id, lesson_date, class_id, teacher_ids, student_ids, snapshot)
      VALUES (${lesson}, '2026-09-14', ${classA}, ${[teacher]}::uuid[], ${[student]}::uuid[], ${sql.json({ subject: "Matematika" })})`
    await sql`INSERT INTO lesson_attendance (lesson_id, lesson_date, student_id, class_id, status, updated_by)
      VALUES (${lesson}, '2026-09-14', ${student}, ${classA}, 'ABSENT', ${teacher})`
    await sql`INSERT INTO lesson_substitutions (id, lesson_id, lesson_date, absent_teacher_id, teacher_id, reason, created_by)
      VALUES (${randomUUID()}, ${lesson}, '2026-09-21', ${teacher}, ${teacher2}, 'Malaka oshirish', ${staff})`
    await sql`INSERT INTO class_enrollment_history (student_id, class_id, academic_year) VALUES (${student}, ${classA}, '2025–2026')`
    await sql`INSERT INTO academic_rollovers (source_year, target_year, actor_id, snapshot) VALUES ('2025–2026', '2026–2027', ${chief}, ${sql.json({ classes: 4 })})`
    await sql`INSERT INTO xp_receipts (actor_id, request_id, payload_hash, response) VALUES (${chief}, ${randomUUID()}, 'hash-2', ${sql.json({ ok: true })})`
    media.set(certificateKey, { data: PNG, metadata: { contentType: "image/png" } })
    await sql`INSERT INTO certificates (id, holder_id, type_id, title, issuer, result, issued_on, expires_on, status, image_url, submitted_by, reviewed_by, reviewed_at, xp_suggested, xp_awarded)
      VALUES (${certificateId}, ${student}, '52000000-0000-4000-8000-000000000001', 'IELTS Academic', 'British Council', '7.0', '2026-06-01', '2028-06-01', 'VERIFIED', ${certificateKey}, ${teacher}, ${staff}, NOW(), 60, 60)`
    await sql`INSERT INTO skill_assessments (id, student_id, skill_id, level, evidence, source, assessed_by, assessed_on)
      VALUES (${randomUUID()}, ${student}, '51000000-0000-4000-8000-000000000001', 4, 'Loyiha uchun manbalarni mustaqil topdi va xulosa chiqardi.', 'PROJECT', ${teacher}, '2026-09-10')`
    await sql`INSERT INTO conduct_nominators (id, user_id, class_id, granted_by) VALUES (${randomUUID()}, ${teacher}, ${classA}, ${chief})`
    await sql`INSERT INTO conduct_nominations (id, period_key, scope, class_id, student_id, place, reason, nominated_by)
      VALUES (${randomUUID()}, '2026-09', 'CLASS', ${classA}, ${student}, 1, 'Kattalarga hurmatli', ${teacher}),
             (${randomUUID()}, '2026-09', 'SCHOOL', NULL, ${student2}, 1, 'Maktab bo‘yicha namuna', ${chief})`
    await sql`INSERT INTO public_teacher_profiles (teacher_id, biography, photo, is_published)
      VALUES (${teacher}, 'Matematika fanidan olimpiada murabbiyi', '', TRUE)`
    await sql`INSERT INTO school_vacations (id, title, start_date, end_date, is_active, description, created_by)
      VALUES (${randomUUID()}, 'Kuzgi ta’til', '2026-11-04', '2026-11-10', TRUE, 'Rejali ta’til', ${chief})`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("fills every backed-up table before the test starts", async () => {
    const empty: string[] = []
    for (const [key, table] of Object.entries(recoveryTables)) {
      const [{ count }] = await sql.unsafe(`SELECT COUNT(*)::int AS count FROM ${table}`)
      if (count === 0) empty.push(key)
    }
    // Two-factor secrets need a real enrolment; that path has its own test.
    expect(empty).toEqual(["adminMfa"])
  })

  it("restores exactly what was exported, through the password-protected file", async () => {
    const before = await snapshot()

    // 1. Download: the server hands out gzip chunks to an administrator who re-enters the password.
    expect((await call("staff", "/backups/recovery-export", "POST", { currentPassword: password })).status).toBe(403)
    expect((await call("chief", "/backups/recovery-export", "POST", { currentPassword: "Wrong!Password1" })).status).toBe(403)
    const exported = await call("chief", "/backups/recovery-export", "POST", { currentPassword: password })
    expect(exported.status).toBe(200)
    const chunks: Buffer[] = []
    for (let index = 0; index < exported.body.chunkCount; index++) {
      const part = await call("chief", `/backups/transfers/${exported.body.transferId}/${index}`)
      expect(part.status).toBe(200)
      chunks.push(Buffer.from(part.body.data, "base64"))
    }
    const file = Buffer.concat(chunks)

    // 2. The browser locks the file with the backup password, and only that password opens it.
    const locked = await encryptBackup(new Uint8Array(file), "Backup!Parol2026")
    await expect(decryptBackup(new File([locked], "b.intil"), "Boshqa!Parol2026")).rejects.toThrow()
    const opened = Buffer.from(await (await decryptBackup(new File([locked], "b.intil"), "Backup!Parol2026")).arrayBuffer())
    expect(opened.equals(file)).toBe(true)

    // 3. Damage the live data after the backup was taken.
    media.clear() // Stored images are gone too; the backup must carry its own copies.
    await sql`DELETE FROM conduct_nominations`
    await sql`DELETE FROM skill_assessments`
    await sql`UPDATE users SET full_name = 'Buzilgan ism' WHERE id = ${ids.student}`
    await sql`UPDATE schools SET name = 'Buzilgan maktab'`
    await sql`INSERT INTO users (id, username, full_name, role, password_hash) VALUES (${randomUUID()}, 'qa.intruder', 'Keyin qo‘shilgan', 'TEACHER', 'x')`
    const damaged = await snapshot()
    expect(damaged).not.toEqual(before)

    // 4. Checking the file restores it inside a transaction that is rolled back.
    const verified = await call("chief", "/backups/verify", "POST", { transferId: await upload(opened), currentPassword: password, confirmation: "TIKLASH" })
    expect(verified.status, JSON.stringify(verified.body)).toBe(200)
    expect(await snapshot()).toEqual(damaged)
    expect((await call("chief", "/backups/verifications")).body.verifications.map((row: { checksum: string }) => row.checksum)).toContain(verified.body.checksum)

    // 5. Only the chief administrator may replace the database, and only with the confirmation word.
    expect((await call("admin", "/backups/restore", "POST", { transferId: randomUUID(), currentPassword: password, confirmation: "TIKLASH" })).status).toBe(403)
    const unconfirmed = await call("chief", "/backups/restore", "POST", { transferId: await upload(opened), currentPassword: password, confirmation: "" })
    expect(unconfirmed.status).toBe(400)

    // 6. The real restore brings every table back exactly as it was.
    const restored = await call("chief", "/backups/restore", "POST", { transferId: await upload(opened), currentPassword: password, confirmation: "TIKLASH" })
    expect(restored.status, JSON.stringify(restored.body)).toBe(200)
    const after = await snapshot()
    for (const key of Object.keys(recoveryTables)) expect(after[key], key).toEqual(before[key])

    // Every session is closed; the administrator signs in again.
    expect((await call("chief", "/auth/me")).status).toBe(401)
    const [{ count }] = await sql`SELECT COUNT(*)::int AS count FROM audit_logs WHERE action = 'RECOVERY_BACKUP_RESTORED'`
    expect(count).toBe(1)
  }, 120_000)
})
