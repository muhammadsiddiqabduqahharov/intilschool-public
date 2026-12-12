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
import { schoolDate } from "../shared/school-date"

vi.mock("@netlify/blobs", () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

// "Eng odobli o‘quvchi": the administrator appoints nominators; a class
// nominator names three pupils of that class, a school-wide one the TOP-5.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("conduct nominations", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const classA = "10000000-0000-4000-8000-000000000001"
  const classB = "10000000-0000-4000-8000-000000000002"
  const people = {
    admin: { role: "ADMIN", classId: null }, staff: { role: "STAFF", classId: null },
    classTeacher: { role: "TEACHER", classId: null }, schoolTeacher: { role: "TEACHER", classId: null }, homeroom: { role: "TEACHER", classId: null },
    a1: { role: "STUDENT", classId: classA }, a2: { role: "STUDENT", classId: classA }, a3: { role: "STUDENT", classId: classA }, a4: { role: "STUDENT", classId: classA },
    b1: { role: "STUDENT", classId: classB }, b2: { role: "STUDENT", classId: classB },
  } as const
  type Person = keyof typeof people
  const ids = Object.fromEntries(Object.keys(people).map((name) => [name, randomUUID()])) as Record<Person, string>
  const tokens = {} as Record<Person, string>
  const period = schoolDate().slice(0, 7)

  async function call(name: Person, path: string, method = "GET", payload?: unknown) {
    const token = tokens[name]
    const response = await handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
    return { status: response.status, body: await response.json().catch(() => null) }
  }
  const save = (name: Person, scope: "CLASS" | "SCHOOL", classId: string | null, students: Person[], periodKey = period) =>
    call(name, "/conduct/nominations", "PUT", { periodKey, scope, classId, nominees: students.map((student) => ({ studentId: ids[student], reason: "Kattalarga hurmatli" })) })

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-conduct-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash("TestPassword!2026", 4)
    for (const [name, person] of Object.entries(people) as [Person, (typeof people)[Person]][]) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin)
        VALUES (${ids[name]}, ${name === "admin" ? "admin" : `qa.${name.toLowerCase()}`}, ${`Test ${name}`}, ${person.role}, ${hash}, FALSE,
          ${person.classId}, ${person.role === "STUDENT" ? `QA-${name}` : null}, ${person.role === "STAFF" ? "Direktor o‘rinbosari" : null}, ${name === "admin"})`
      tokens[name] = randomUUID()
      await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
        VALUES (${sha256(tokens[name])}, ${ids[name]}, ${sha256(csrfTokenForSession(tokens[name]))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
    }
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  it("hides other people's logins from management", async () => {
    const staffView = await call("staff", "/users")
    expect(staffView.status).toBe(200)
    const others = staffView.body.users.filter((user: { id: string }) => user.id !== ids.staff)
    expect(others.length).toBeGreaterThan(0)
    expect(others.every((user: { username: string; lastLoginAt: unknown }) => user.username === "" && user.lastLoginAt === null)).toBe(true)
    expect(staffView.body.users.find((user: { id: string }) => user.id === ids.staff).username).toBe("qa.staff")
    // Search must not confirm that a login exists either.
    expect((await call("staff", "/users?search=qa.classteacher")).body.users).toHaveLength(0)
    expect((await call("admin", "/users?search=qa.classteacher")).body.users).toHaveLength(1)
    expect((await call("staff", `/users/${ids.admin}`)).body.user.username).toBe("")
  })

  it("lets nobody but the administrator appoint nominators", async () => {
    expect((await save("classTeacher", "CLASS", classA, ["a1"])).status).toBe(403)
    expect((await save("a1", "CLASS", classA, ["a1"])).status).toBe(403)
    expect((await call("staff", "/conduct/nominators", "POST", { userId: ids.classTeacher, classId: classA })).status).toBe(403)
    expect((await call("admin", "/conduct/nominators", "POST", { userId: ids.a1, classId: classA })).status).toBe(400)
    expect((await call("admin", "/conduct/nominators", "POST", { userId: ids.classTeacher, classId: classA })).status).toBe(201)
    expect((await call("admin", "/conduct/nominators", "POST", { userId: ids.classTeacher, classId: classA })).status).toBe(200)
    expect((await call("admin", "/conduct/nominators", "POST", { userId: ids.schoolTeacher, classId: null })).status).toBe(201)
  })

  it("keeps a class nominator to three pupils of their own class", async () => {
    expect((await save("classTeacher", "CLASS", classA, ["a1", "a2", "a3", "a4"])).status).toBe(400)
    expect((await save("classTeacher", "CLASS", classA, ["a1", "b1"])).body.error.code).toBe("WRONG_CLASS")
    expect((await save("classTeacher", "CLASS", classB, ["b1"])).status).toBe(403)
    expect((await save("classTeacher", "SCHOOL", null, ["a1"])).status).toBe(403)
    const [year, month] = period.split("-").map(Number)
    const nextMonth = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`
    expect((await save("classTeacher", "CLASS", classA, ["a1"], nextMonth)).body.error.code).toBe("FUTURE_PERIOD")

    expect((await save("classTeacher", "CLASS", classA, ["a3", "a1", "a2"])).status).toBe(200)
    const view = await call("a4", `/conduct?period=${period}`)
    expect(view.status).toBe(200)
    const board = view.body.classes.find((item: { id: string }) => item.id === classA)
    expect(board.nominees.map((nominee: { studentId: string; place: number }) => [nominee.studentId, nominee.place]))
      .toEqual([[ids.a3, 1], [ids.a1, 2], [ids.a2, 3]])
    // A pupil reads the honour board but gets no editing data and no staff list.
    expect(view.body.permissions).toEqual({ canManage: false, canNominateSchool: false, editableClassIds: [] })
    expect(view.body.students).toEqual([])
    expect(view.body.nominators).toEqual([])
  })

  it("gives a school-wide nominator the TOP-5 and every class", async () => {
    expect((await save("schoolTeacher", "SCHOOL", null, ["a1", "a1"])).status).toBe(400)
    expect((await save("schoolTeacher", "SCHOOL", null, ["a3", "b1", "a1", "b2", "a2"])).status).toBe(200)
    expect((await save("schoolTeacher", "CLASS", classB, ["b2"])).status).toBe(200)
    const view = await call("schoolTeacher", `/conduct?period=${period}`)
    expect(view.body.school.map((nominee: { studentId: string }) => nominee.studentId)).toEqual([ids.a3, ids.b1, ids.a1, ids.b2, ids.a2])
    expect(view.body.school[1].className).toBeTruthy()
    expect(view.body.permissions.canNominateSchool).toBe(true)
  })

  it("stops a revoked nominator but keeps what they announced", async () => {
    const list = await call("admin", `/conduct?period=${period}`)
    const grant = list.body.nominators.find((item: { userId: string; classId: string | null }) => item.userId === ids.classTeacher && item.classId === classA)
    expect((await call("admin", `/conduct/nominators/${grant.id}`, "DELETE")).status).toBe(200)
    expect((await save("classTeacher", "CLASS", classA, ["a4"])).status).toBe(403)
    const view = await call("staff", `/conduct?period=${period}`)
    expect(view.body.classes.find((item: { id: string }) => item.id === classA).nominees).toHaveLength(3)
  })

  it("appoints every homeroom teacher to their own class in one step", async () => {
    await sql`UPDATE classes SET homeroom_teacher_id = ${ids.homeroom} WHERE id = ${classB}`
    const result = await call("admin", "/conduct/nominators/homeroom", "POST")
    expect(result.status).toBe(200)
    expect(result.body.added).toBe(1)
    expect((await call("admin", "/conduct/nominators/homeroom", "POST")).body.added).toBe(0)
    expect((await save("homeroom", "CLASS", classB, ["b1", "b2"])).status).toBe(200)
    expect((await save("homeroom", "CLASS", classA, ["a1"])).status).toBe(403)
    // An empty list clears the board.
    expect((await save("homeroom", "CLASS", classB, [])).status).toBe(200)
    const view = await call("admin", `/conduct?period=${period}`)
    expect(view.body.classes.find((item: { id: string }) => item.id === classB).nominees).toEqual([])
  })
})
