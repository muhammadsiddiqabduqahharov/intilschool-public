import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"
import { randomUUID } from "node:crypto"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import bcrypt from "bcryptjs"
import sharp from "sharp"
import { NetlifyDB } from "@netlify/database-dev"
import type { Context } from "@netlify/functions"
import handler from "../netlify/functions/api"
import { csrfTokenForSession, db, sha256 } from "../netlify/functions/server"

vi.mock("@netlify/blobs", () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

describe.skipIf(process.env.RUN_DB_TESTS !== "1")("public school website", () => {
  let database: NetlifyDB
  let sql: ReturnType<typeof db>
  const ids = { chief: randomUUID(), staff: randomUUID(), teacher: randomUUID(), other: randomUUID(), student: randomUUID() }
  const classId = "10000000-0000-4000-8000-000000000001"
  const subjectId = "20000000-0000-4000-8000-000000000001"
  const slotId = "30000000-0000-4000-8000-000000000001"
  const tokens: Record<string, string> = {}
  let image = ""

  async function call(name: keyof typeof ids, path: string, method = "GET", payload?: unknown) {
    const token = tokens[name]
    const response = await handler(new Request(`http://localhost:8001/api${path}`, {
      method,
      headers: { origin: "http://localhost:8001", "content-type": "application/json", cookie: `intilschool_session=${token}`, "x-csrf-token": csrfTokenForSession(token) },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    }), {} as Context)
    return { status: response.status, body: await response.json() }
  }

  beforeAll(async () => {
    vi.stubEnv("LOCAL_DATABASE_URL", "")
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-skills-")), logger: () => {} })
    vi.stubEnv("SOXTA_DB_URL", await database.start())
    await database.applyMigrations(resolve("netlify/database/migrations"))
    sql = db()
    const hash = await bcrypt.hash("TestPassword!2026", 4)
    const roles: Record<string, string> = { chief: "ADMIN", staff: "STAFF", teacher: "TEACHER", other: "TEACHER", student: "STUDENT" }
    for (const [name, id] of Object.entries(ids)) {
      await sql`INSERT INTO users (id, username, full_name, role, password_hash, must_change_password, class_id, student_code, position, is_super_admin)
        VALUES (${id}, ${name === "chief" ? "admin" : `qa.${name}`}, ${`Test ${name}`}, ${roles[name]}, ${hash}, FALSE,
          ${roles[name] === "STUDENT" ? classId : null}, ${roles[name] === "STUDENT" ? "QA-01" : null},
          ${roles[name] === "STAFF" ? "Direktor" : null}, ${name === "chief"})`
      const token = randomUUID()
      tokens[name] = token
      await sql`INSERT INTO sessions (token_hash, user_id, csrf_hash, idle_expires_at, expires_at)
        VALUES (${sha256(token)}, ${id}, ${sha256(csrfTokenForSession(token))}, NOW() + INTERVAL '1 hour', NOW() + INTERVAL '1 hour')`
    }
    await sql`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
      VALUES (${randomUUID()}, ${classId}, ${subjectId}, ${ids.teacher}, 1, ${slotId}, ${ids.chief})`
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#1f4e8c" } }).png().toBuffer()
    image = `data:image/png;base64,${png.toString("base64")}`
  }, 120_000)
  afterAll(async () => { try { if (sql) await sql.end(); if (database) await database.stop() } finally { vi.unstubAllEnvs() } }, 30_000)

  async function guest(path:string,method='GET') {
    return handler(new Request(`http://localhost:8001/api${path}`, {method,headers:path.startsWith('/public/')?{cookie:'intil_school=11111111-1111-4111-8111-111111111111'}:{}}),{} as Context)
  }
  let newsId=''
  it('serves only public projections and ignores a school-selection cookie',async()=>{
    const response=await guest('/public/site');expect(response.status).toBe(200)
    const data=await response.json();expect(data.school.name).toBeTruthy();expect(data.news).toEqual([]);expect(data.teachers).toEqual([])
    for(const key of ['password_hash','username','student_code','last_login_at'])expect(JSON.stringify(data)).not.toContain(key)
    expect((await guest('/teachers')).status).toBe(401)
    expect((await guest('/public-site')).status).toBe(401)
  }, 30_000)
  it('requires opt-in for published news and its image',async()=>{
    const result=await call('chief','/news','POST',{title:'Public news test',content:'Public news content for integration tests.',category:'NEWS',audience:'ALL',status:'PUBLISHED',coverImageUrl:''})
    expect(result.status,JSON.stringify(result.body)).toBe(201)
    const [row]=await sql`SELECT id FROM news_posts WHERE title='Public news test'`;newsId=row.id
    expect((await guest(`/public/news/${newsId}`)).status).toBe(404)
    expect((await guest(`/public/images/news/${newsId}`)).status).toBe(404)
    const update=await call('chief',`/news/${newsId}`,'PATCH',{title:'Public news test',content:'Public news content for integration tests.',category:'NEWS',audience:'ALL',status:'PUBLISHED',coverImageUrl:'',isPublic:true})
    expect(update.status,JSON.stringify(update.body)).toBe(200)
    await sql`UPDATE news_posts SET cover_image_url=${image} WHERE id=${newsId}`
    expect((await guest(`/public/news/${newsId}`)).status).toBe(200)
    const photo=await guest(`/public/images/news/${newsId}`);expect(photo.status).toBe(200);expect(photo.headers.get('content-type')).toBe('image/png')
  }, 30_000)
  it('hides draft, archived, restricted-audience and scheduled news including images',async()=>{
    for(const [status,audience,when] of [['DRAFT','ALL','2000-01-01'],['ARCHIVED','ALL','2000-01-01'],['PUBLISHED','STAFF','2000-01-01'],['PUBLISHED','ALL','2099-01-01']]) {
      await sql`UPDATE news_posts SET status=${status},audience=${audience},published_at=${when}::timestamptz WHERE id=${newsId}`
      expect((await guest(`/public/news/${newsId}`)).status).toBe(404)
      expect((await guest(`/public/images/news/${newsId}`)).status).toBe(404)
      expect((await (await guest('/public/site')).json()).news).toEqual([])
    }
  }, 30_000)
  it('lets only admins publish teacher profiles and immediately revokes photos',async()=>{
    const value={biography:'An explicitly published introduction.',photo:image,isPublished:true}
    expect((await call('teacher',`/public-site/teachers/${ids.teacher}`,'PUT',value)).status).toBe(403)
    const response=await call('chief',`/public-site/teachers/${ids.teacher}`,'PUT',value);expect(response.status,JSON.stringify(response.body)).toBe(200)
    const data=await (await guest('/public/site')).json();expect(data.teachers).toHaveLength(1)
    expect(Object.keys(data.teachers[0]).sort()).toEqual(['biography','id','name','photo','subjects'])
    expect((await guest(`/public/images/teacher/${ids.teacher}`)).status).toBe(200)
    await sql`UPDATE users SET archived_at=NOW() WHERE id=${ids.teacher}`
    expect((await guest(`/public/images/teacher/${ids.teacher}`)).status).toBe(404)
    await sql`UPDATE users SET archived_at=NULL WHERE id=${ids.teacher}`
    expect((await call('chief',`/public-site/teachers/${ids.teacher}`,'PUT',{...value,isPublished:false})).status).toBe(200)
    expect((await guest(`/public/images/teacher/${ids.teacher}`)).status).toBe(404)
    expect((await (await guest('/public/site')).json()).teachers).toEqual([])
  }, 30_000)
  it('validates admin settings and exposes only image endpoints',async()=>{
    const current=await call('chief','/public-site')
    const value={...current.body.settings,name:'Guest test school',heroImage:image}
    expect((await call('student','/public-site','PUT',value)).status).toBe(403)
    expect((await call('chief','/public-site','PUT',{...value,email:'invalid'})).status).toBe(400)
    expect((await call('chief','/public-site','PUT',{...value,heroImage:'data:image/svg+xml;base64,AAAA'})).status).toBe(400)
    const response=await call('chief','/public-site','PUT',value);expect(response.status,JSON.stringify(response.body)).toBe(200)
    const data=await (await guest('/public/site')).json();expect(data.school.name).toBe(value.name);expect(data.school.heroImage).toBe('/api/public/images/hero');expect(JSON.stringify(data)).not.toContain('base64')
    expect((await guest('/public/images/hero')).status).toBe(200)
    expect((await guest(`/public/images/certificates/${ids.student}`)).status).toBe(401)
    expect((await guest('/public/site','POST')).status).toBe(401)
  }, 30_000)
})
