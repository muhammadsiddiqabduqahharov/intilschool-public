import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp, readdir, readFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import postgres from "postgres"
import { NetlifyDB } from "@netlify/database-dev"
// @ts-expect-error plain ESM helper
import { startSerialDatabaseProxy } from "../scripts/serial-database-proxy.mjs"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { csrfTokenForSession, db, sha256 } from "../netlify/functions/server"
import { schoolMonth } from "../shared/school-date"

vi.mock("@netlify/blobs", () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

describe.skipIf(process.env.RUN_DB_TESTS !== "1")("admin Teacher's Choice", () => {
  let database: NetlifyDB | undefined
  let proxy: { connectionString: string; close: () => Promise<void> } | undefined
  let control: ReturnType<typeof postgres> | undefined
  let sql: ReturnType<typeof db>
  const dbName = `intil_tc_${randomUUID().replaceAll("-", "")}`
  const ids = { admin: randomUUID(), coordinator: randomUUID(), teacher: randomUUID(), other: randomUUID(), staff: randomUUID(), student: randomUUID() }
  const tokens: Record<string, string> = {}
  const students = [ids.student, randomUUID(), randomUUID(), randomUUID()]
  const classId = "10000000-0000-4000-8000-000000000001"
  const monthKey = schoolMonth()
  async function call(name: keyof typeof ids | null, suffix = "", method = "GET", data?: unknown) {
    const token = name ? tokens[name] : ""
    return handler(new Request(`http://localhost:8001/api/league/teacher-choice${suffix}`, {
      method, headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: token ? `intilschool_session=${token}` : "", "x-csrf-token": csrfTokenForSession(token) },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    }), {} as Context)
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
    } else {
      database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-choice-")), logger: () => {} })
      proxy = await startSerialDatabaseProxy(await database.start())
      vi.stubEnv("SOXTA_DB_URL", proxy.connectionString)
    }
    sql = db()
    const migrations = resolve("netlify/database/migrations")
    for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
      await sql.begin(async tx => { await tx.unsafe(await readFile(join(migrations, file), 'utf8')) })
    }
    const roles = { admin: "ADMIN", coordinator: "COORDINATOR", teacher: "TEACHER", other: "TEACHER", staff: "STAFF", student: "STUDENT" }
    for (const [name, id] of Object.entries(ids)) {
      await sql`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password,class_id,student_code,position)
        VALUES(${id},${`choice.${name}`},${`Choice ${name}`},${roles[name as keyof typeof roles]},'unused-test-hash',FALSE,${name === 'student' ? classId : null},${name === 'student' ? 'CHOICE-1' : null},${name === 'staff' ? 'Direktor' : null})`
      const token = randomUUID(); tokens[name] = token
      await sql`INSERT INTO sessions(token_hash,user_id,csrf_hash,idle_expires_at,expires_at) VALUES(${sha256(token)},${id},${sha256(csrfTokenForSession(token))},NOW()+INTERVAL '1 hour',NOW()+INTERVAL '1 hour')`
    }
    for (const [index, id] of students.slice(1).entries()) {
      await sql`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password,class_id,student_code)
        VALUES(${id},${`choice.student.${index}`},${`Choice student ${index}`},'STUDENT','unused-test-hash',FALSE,${classId},${`CHOICE-${index + 2}`})`
    }
    await sql`INSERT INTO timetable_entries(id,class_id,subject_id,teacher_id,co_teacher_id,weekday,time_slot_id,updated_by)
      VALUES(${randomUUID()},${classId},'20000000-0000-4000-8000-000000000001',${ids.teacher},${ids.other},1,'30000000-0000-4000-8000-000000000001',${ids.admin})`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (proxy) await proxy.close(); if (database) await database.stop(); if (control) { await control.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`); await control.end() } } finally { vi.unstubAllEnvs() } }, 30_000)

  it("requires an authorized role for both options and awards", async () => {
    expect((await call(null)).status).toBe(401)
    for (const role of ["staff", "student"] as const) {
      expect((await call(role)).status).toBe(403)
      expect((await call(role, "", "POST", { teacherId: ids.teacher, studentId: ids.student, monthKey })).status).toBe(403)
    }
  })
  it("lets the admin choose a teacher and exposes only assigned students", async () => {
    const initial = await (await call("admin")).json()
    expect(initial.teachers.some((t: { id: string }) => t.id === ids.teacher)).toBe(true)
    expect(initial.students).toEqual([])
    const options = await (await call("admin", `?teacherId=${ids.teacher}`)).json()
    expect(options.students.map((s: { studentId: string }) => s.studentId).sort()).toEqual([...students].sort())
    const coTeacher = await (await call("other")).json()
    expect(coTeacher.students).toHaveLength(4)
  })
  it("requires an explicit teacher for admins and rejects teacher impersonation", async () => {
    expect((await call("admin", "", "POST", { studentId: ids.student, monthKey })).status).toBe(400)
    expect((await call("teacher", `?teacherId=${ids.other}`)).status).toBe(403)
    expect((await call("teacher", "", "POST", { teacherId: ids.other, studentId: ids.student, monthKey })).status).toBe(403)
  })
  it("attributes the choice to the selected teacher and the audit to the admin", async () => {
    const response = await call("admin", "", "POST", { teacherId: ids.teacher, studentId: ids.student, monthKey })
    expect(response.status, await response.clone().text()).toBe(201)
    const body = await response.json()
    const [choice] = await sql`SELECT tc.teacher_id,a.awarded_by,a.title,a.xp FROM teacher_choices tc JOIN student_achievements a ON a.id=tc.achievement_id WHERE a.id=${body.id}`
    expect(choice.teacher_id).toBe(ids.teacher)
    expect(choice.awarded_by).toBe(ids.admin)
    expect(choice.title).toContain('Choice teacher')
    expect(Number(choice.xp)).toBe(body.xp)
    const [audit] = await sql`SELECT actor_id,metadata FROM audit_logs WHERE target_id=${body.id} AND action='TEACHER_CHOICE_CREATED'`
    expect(audit.actor_id).toBe(ids.admin)
    expect(audit.metadata.teacherId).toBe(ids.teacher)
    const options = await (await call("admin", `?teacherId=${ids.teacher}`)).json()
    expect(options.choices).toHaveLength(1)
  })
  it("prevents a duplicate across admin and teacher entry paths", async () => {
    const response = await call("teacher", "", "POST", { studentId: ids.student, monthKey })
    expect(response.status).toBe(409)
    expect((await response.json()).error.code).toBe('DUPLICATE_CHOICE')
    const [total] = await sql`SELECT count(*)::int n FROM teacher_choices WHERE teacher_id=${ids.teacher} AND student_id=${ids.student} AND month_key=${monthKey}`
    expect(total.n).toBe(1)
  })
  it("shares the three-per-class limit across concurrent admin and teacher requests", async () => {
    const responses = await Promise.all(students.slice(1).map((id, index) => call(index === 0 ? "teacher" : "admin", "", "POST", { teacherId: ids.teacher, studentId: id, monthKey })))
    expect(responses.map(r => r.status).sort()).toEqual([201, 201, 409])
    const [total] = await sql`SELECT count(*)::int n FROM teacher_choices WHERE teacher_id=${ids.teacher} AND class_id=${classId} AND month_key=${monthKey}`
    expect(total.n).toBe(3)
  })
  it("rejects inactive or unassigned teachers and future awards", async () => {
    const unassigned = randomUUID()
    await sql`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password) VALUES(${unassigned},'choice.unassigned','Unassigned','TEACHER','x',FALSE)`
    expect((await call("admin", "", "POST", { teacherId: unassigned, studentId: ids.student, monthKey })).status).toBe(403)
    await sql`UPDATE users SET status='INACTIVE' WHERE id=${ids.other}`
    expect((await call("admin", `?teacherId=${ids.other}`)).status).toBe(400)
    expect((await call("admin", "", "POST", { teacherId: ids.other, studentId: ids.student, monthKey })).status).toBe(400)
    expect((await call("admin", "", "POST", { teacherId: ids.teacher, studentId: ids.student, monthKey: '2099-01' })).status).toBe(400)
  })
  it("lets coordinator view teachers and record Teacher's Choice cleanly", async () => {
    const prevMonth = monthKey.endsWith('-01') ? `${Number(monthKey.slice(0, 4)) - 1}-12` : `${monthKey.slice(0, 5)}${String(Number(monthKey.slice(5)) - 1).padStart(2, '0')}`
    const initial = await call("coordinator")
    expect(initial.status).toBe(200)
    const initialBody = await initial.json()
    expect(initialBody.teachers.some((t: { id: string }) => t.id === ids.teacher)).toBe(true)

    const options = await call("coordinator", `?teacherId=${ids.teacher}&monthKey=${prevMonth}`)
    expect(options.status).toBe(200)
    expect((await options.json()).students.length).toBeGreaterThanOrEqual(1)

    expect((await call("coordinator", "", "POST", { studentId: ids.student, monthKey: prevMonth })).status).toBe(400)

    const created = await call("coordinator", "", "POST", { teacherId: ids.teacher, studentId: ids.student, monthKey: prevMonth })
    expect(created.status, await created.clone().text()).toBe(201)
    const createdBody = await created.json()
    const [choice] = await sql`SELECT tc.teacher_id, a.awarded_by, a.approved_by FROM teacher_choices tc JOIN student_achievements a ON a.id = tc.achievement_id WHERE a.id = ${createdBody.id}`
    expect(choice.teacher_id).toBe(ids.teacher)
    expect(choice.awarded_by).toBe(ids.coordinator)
    expect(choice.approved_by).toBe(ids.coordinator)
    const [audit] = await sql`SELECT actor_id, metadata FROM audit_logs WHERE target_id = ${createdBody.id} AND action = 'TEACHER_CHOICE_CREATED'`
    expect(audit.actor_id).toBe(ids.coordinator)
    expect(audit.metadata.teacherId).toBe(ids.teacher)

    const dup = await call("coordinator", "", "POST", { teacherId: ids.teacher, studentId: ids.student, monthKey: prevMonth })
    expect(dup.status).toBe(409)
  })
})
