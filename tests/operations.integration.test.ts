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

vi.mock("@netlify/blobs", () => ({ getStore: () => ({
  getWithMetadata: async () => null,
  set: async () => {},
  delete: async () => {},
}) }))

// Business rules the suite had no coverage for at all: the daily timetable,
// substitutions, attendance, the request queue and the club schedule.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("school operations rules", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const ids = { chief: randomUUID(), staff: randomUUID(), teacher: randomUUID(), other: randomUUID(), student: randomUUID() }
  const classId = "10000000-0000-4000-8000-000000000001"
  const subjectId = "20000000-0000-4000-8000-000000000001"
  const slotId = "30000000-0000-4000-8000-000000000001"
  const password = "TestPassword!2026"
  const tokens: Record<string, string> = {}
  let lessonId = ""
  // Substitutions may only be booked for today or later; attendance may only be
  // marked for today or earlier. The two rules need different Mondays.
  let futureMonday = ""
  let pastMonday = ""

  async function session(name: keyof typeof ids) {
    const token = randomUUID()
    tokens[name] = token
    await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
      VALUES (${sha256(token)}, ${ids[name]}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
  }
  async function call(name: keyof typeof ids | null, path: string, method = "GET", payload?: unknown) {
    const token = name ? tokens[name] : ""
    return handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: token ? `intilschool_session=${token}` : "", "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
  }

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-operations-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash(password, 4)
    const roles: Record<string, string> = { chief: "ADMIN", staff: "STAFF", teacher: "TEACHER", other: "TEACHER", student: "STUDENT" }
    for (const [name, id] of Object.entries(ids)) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin)
        VALUES (${id}, ${name === "chief" ? "admin" : `qa.${name}`}, ${`Test ${name}`}, ${roles[name]}, ${hash}, FALSE,
          ${roles[name] === "STUDENT" ? classId : null}, ${roles[name] === "STUDENT" ? "QA-01" : null},
          ${roles[name] === "STAFF" ? "Direktor" : null}, ${name === "chief"})`
      await session(name as keyof typeof ids)
    }
    await sql`INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES (${ids.teacher}, ${subjectId}), (${ids.other}, ${subjectId})`
    lessonId = randomUUID()
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
      VALUES (${lessonId}, ${classId}, ${subjectId}, ${ids.teacher}, 1, ${slotId}, ${ids.chief})`
    const today = new Date()
    const ahead = (8 - today.getUTCDay()) % 7 || 7
    const behind = (today.getUTCDay() + 6) % 7 || 7
    futureMonday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + ahead)).toISOString().slice(0, 10)
    pastMonday = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - behind)).toISOString().slice(0, 10)
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("hides the substitution reason from the class but shows it to management", async () => {
    expect((await call("chief", "/operations/substitutions", "POST", {
      lessonId, day: futureMonday, absentTeacherId: ids.teacher, teacherId: ids.other, reason: "Internal staffing note",
    })).status).toBe(200)
    const asStudent = await (await call("student", `/operations/day?date=${futureMonday}`)).json()
    expect(JSON.stringify(asStudent)).not.toContain("Internal staffing note")
    const asChief = await (await call("chief", `/operations/day?date=${futureMonday}`)).json()
    expect(JSON.stringify(asChief)).toContain("Internal staffing note")
  })

  it("refuses a substitute who does not teach the subject", async () => {
    const outsider = randomUUID()
    await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password)
      VALUES (${outsider}, 'qa.outsider', 'Outsider', 'TEACHER', 'x', FALSE)`
    const response = await call("chief", "/operations/substitutions", "POST", {
      lessonId, day: futureMonday, absentTeacherId: ids.teacher, teacherId: outsider, reason: "Not qualified",
    })
    expect(response.status).toBe(400)
    expect((await response.json()).error.code).toBe("INVALID_TEACHER")
  })

  it("refuses a substitution for a day already in the past", async () => {
    const response = await call("chief", "/operations/substitutions", "POST", {
      lessonId, day: "2020-01-06", absentTeacherId: ids.teacher, teacherId: ids.other, reason: "Too late now",
    })
    expect(response.status).toBe(400)
  })

  it("keeps a hand-corrected month when lesson attendance is saved afterwards", async () => {
    const monthKey = pastMonday.slice(0, 7)
    expect((await call("chief", "/league/summaries", "PUT", {
      studentId: ids.student, monthKey, presentDays: 17, unexcusedAbsences: 2, booksRead: 3, manualOverride: true,
    })).status).toBe(200)

    const attendance = await call("chief", "/operations/attendance", "PUT", {
      lessonId, day: pastMonday, marks: [{ studentId: ids.student, status: "ABSENT", note: "" }],
    })
    expect(attendance.status).toBe(200)
    expect((await attendance.json()).keptManual).toBe(1)

    const [summary] = await sql`SELECT present_days, unexcused_absences FROM attendance_summaries
      WHERE student_id = ${ids.student} AND month_key = ${monthKey}`
    expect(Number(summary.present_days)).toBe(17)
    expect(Number(summary.unexcused_absences)).toBe(2)
  })

  it("recounts the month again once the correction is released", async () => {
    const monthKey = pastMonday.slice(0, 7)
    expect((await call("chief", "/league/summaries", "PUT", {
      studentId: ids.student, monthKey, presentDays: 17, unexcusedAbsences: 2, booksRead: 3, manualOverride: false,
    })).status).toBe(200)
    const [released] = await sql`SELECT present_days, unexcused_absences FROM attendance_summaries
      WHERE student_id=${ids.student} AND month_key=${monthKey}`
    expect(Number(released.present_days)).toBe(0)
    expect(Number(released.unexcused_absences)).toBe(1)
    const attendance = await call("chief", "/operations/attendance", "PUT", {
      lessonId, day: pastMonday, marks: [{ studentId: ids.student, status: "ABSENT", note: "" }],
    })
    expect((await attendance.json()).keptManual).toBe(0)
    const [summary] = await sql`SELECT present_days, unexcused_absences FROM attendance_summaries
      WHERE student_id = ${ids.student} AND month_key = ${monthKey}`
    expect(Number(summary.present_days)).toBe(0)
    expect(Number(summary.unexcused_absences)).toBe(1)
  })

  it("rejects attendance days beyond the real length of the month", async () => {
    const response = await call("chief", "/league/summaries", "PUT", {
      studentId: ids.student, monthKey: "2026-02", presentDays: 28, unexcusedAbsences: 3, booksRead: 0,
    })
    expect(response.status).toBe(400)
  })

  it("does not freeze a lesson occurrence when the submitted roster is invalid", async () => {
    const monday = new Date(`${pastMonday}T12:00:00Z`)
    monday.setUTCDate(monday.getUTCDate()-7)
    const day=monday.toISOString().slice(0,10)
    expect((await call('teacher','/operations/attendance','PUT',{
      lessonId,day,marks:[{studentId:randomUUID(),status:'PRESENT'}],
    })).status).toBe(400)
    expect(await sql`SELECT 1 FROM lesson_occurrences WHERE lesson_id=${lessonId} AND lesson_date=${day}`).toHaveLength(0)
  })

  it("refuses a Saturday club while Saturday lessons are switched off", async () => {
    const club = { name: "Shaxmat", teacherId: ids.teacher, weekday: 6, startTime: "10:00", endTime: "11:00" }
    const blocked = await call("chief", "/club-schedule", "POST", club)
    expect(blocked.status).toBe(400)

    await sql`UPDATE schools SET saturday_lessons_enabled = TRUE`
    const allowed = await call("chief", "/club-schedule", "POST", club)
    expect(allowed.status).toBe(201)
    await sql`DELETE FROM club_schedule_entries`
    await sql`UPDATE schools SET saturday_lessons_enabled = FALSE`
  })

  it("refuses a club that collides with the teacher's lesson", async () => {
    const response = await call("chief", "/club-schedule", "POST", {
      name: "To‘qnashuv", teacherId: ids.teacher, weekday: 1, startTime: "08:45", endTime: "09:30",
    })
    expect(response.status).toBe(409)
    expect((await response.json()).error.code).toBe("SCHEDULE_CONFLICT")
  })

  it("rejects a zero-minute podcast instead of failing with a server error", async () => {
    const response = await call("chief", "/podcasts", "POST", {
      monthKey: "2026-09", title: "QA", status: "PLANNED", durationMinutes: 0,
    })
    expect(response.status).toBe(400)
  })

  // Ustozlar ligasi o‘chirilgan: arizani tasdiqlash ustozlarga XP bermaydi.
  it("approves a subject request without giving teachers XP", async () => {
    const requestId = randomUUID()
    expect((await call("student", "/operations/requests", "POST", {
      id: requestId, kind: "ACHIEVEMENT", title: "Olimpiada natijasi", details: "Tuman bosqichi 1-o‘rin",
      subjectId, achievementDate: "2026-09-01",
    })).status).toBe(201)

    const [rule] = await sql`SELECT id FROM xp_rules WHERE code = 'DISTRICT_1'`
    const decision = await call("chief", `/operations/requests/${requestId}`, "PATCH", {
      status: "APPROVED", resolution: "Hujjat tekshirildi", ruleId: String(rule.id),
    })
    expect(decision.status).toBe(200)

    const rewards = await sql`SELECT 1 FROM student_achievements WHERE source = 'TEACHER_FROM_STUDENT'`
    expect(rewards).toHaveLength(0)
  })

  it("shows request evidence only to the submitter, the subject and management", async () => {
    const requestId = randomUUID()
    // A real 2x2 PNG: the upload path decodes every image before storing it.
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWM4IadxQk6DAUIBACAWBDmCyun5AAAAAElFTkSuQmCC"
    expect((await call("student", "/operations/requests", "POST", {
      id: requestId, kind: "ACHIEVEMENT", title: "Dalil bilan", details: "Sertifikat nusxasi", achievementDate: "2026-09-01", imageData: png,
    })).status).toBe(201)

    expect((await call("student", `/operations/requests/${requestId}/image`)).status).toBe(200)
    expect((await call("chief", `/operations/requests/${requestId}/image`)).status).toBe(200)
    // An unrelated teacher is neither the author nor the subject.
    expect((await call("other", `/operations/requests/${requestId}/image`)).status).toBe(404)
  })

  it("refuses to approve a request the reviewer submitted", async () => {
    const requestId = randomUUID()
    expect((await call("chief", "/operations/requests", "POST", {
      id: requestId, kind: "CORRECTION", title: "O‘z arizam", details: "Familiyani tuzatish",
    })).status).toBe(201)
    const response = await call("chief", `/operations/requests/${requestId}`, "PATCH", { status: "APPROVED", resolution: "O‘zim tasdiqlayman" })
    expect(response.status).toBe(403)
    expect((await response.json()).error.code).toBe("SELF_APPROVAL")
  })

  it("refuses a Teacher's Choice for a month that has not happened", async () => {
    const response = await call("teacher", "/league/teacher-choice", "POST", { studentId: ids.student, monthKey: "2099-01" })
    expect(response.status).toBe(400)
  })

  it("issues a class password sheet to management only and ends the pupils' sessions", async () => {
    // A teacher must never be able to read a whole class's credentials.
    expect((await call("teacher", `/classes/${classId}/credentials`, "POST")).status).toBe(403)

    const [before] = await sql`SELECT password_hash FROM users WHERE id = ${ids.student}`
    const response = await call("chief", `/classes/${classId}/credentials`, "POST")
    expect(response.status).toBe(200)
    const sheet = await response.json()
    expect(sheet.className).toBe("9-A")
    const row = sheet.students.find((student: { username: string }) => student.username === "qa.student")
    expect(row.fullName).toBe("Test student")

    const [after] = await sql`SELECT password_hash, must_change_password FROM users WHERE id = ${ids.student}`
    expect(after.password_hash).not.toBe(before.password_hash)
    // The printed password is the one the pupil can actually sign in with.
    expect(await bcrypt.compare(row.password, String(after.password_hash))).toBe(true)
    expect(after.must_change_password).toBe(true)
    // Old sessions carry the trust of the password that has just been replaced.
    expect((await call("student", "/dashboard")).status).toBe(401)
    await session("student")

    const [entry] = await sql`SELECT actor_id FROM audit_logs WHERE action = 'CLASS_CREDENTIALS_ISSUED' AND target_id = ${classId}`
    expect(entry?.actor_id).toBe(ids.chief)
  })

  it("refuses a password sheet for a class with no active pupils", async () => {
    const empty = randomUUID()
    await sql`INSERT INTO classes (id, grade, section, track, room) VALUES (${empty}, 11, 'B', 'NATURAL', '301')`
    const response = await call("chief", `/classes/${empty}/credentials`, "POST")
    expect(response.status).toBe(409)
    expect((await response.json()).error.code).toBe("EMPTY_CLASS")
  })

  it("lets a blocked role sign out while maintenance is on", async () => {
    expect((await call("chief", "/admin/maintenance", "PATCH", { enabled: true, message: "Rejalashtirilgan texnik ishlar." })).status).toBe(200)
    try {
      expect((await call("student", "/dashboard")).status).toBe(503)
      // Refusing logout would strand the student with a session they cannot end.
      expect((await call("student", "/auth/logout", "POST")).status).toBe(200)
    } finally {
      expect((await call("chief", "/admin/maintenance", "PATCH", { enabled: false, message: "Ishlar yakunlandi." })).status).toBe(200)
      await session("student")
    }
  })
})
