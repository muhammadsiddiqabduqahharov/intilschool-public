import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { NetlifyDB } from '@netlify/database-dev'
// @ts-expect-error plain ESM helper
import { startSerialDatabaseProxy } from '../scripts/serial-database-proxy.mjs'
import bcrypt from 'bcryptjs'
import postgres from 'postgres'
import type { Context } from '@netlify/functions'
import handler from '../netlify/functions/api'
import { csrfTokenForSession, db, sha256 } from '../netlify/functions/server'
import { PRIMARY_SCHOOL_ID, schoolScope } from '../netlify/functions/school-scope'
import { recoveryData } from '../netlify/functions/recovery-handlers'

vi.mock('@netlify/blobs', () => ({ getStore: () => ({ getWithMetadata: async () => null, set: async () => {}, delete: async () => {} }) }))

describe.skipIf(!process.env.SCHOOL_TEST_DATABASE_URL && process.env.RUN_DB_TESTS !== '1')('school isolation and platform controls', () => {
  let control: ReturnType<typeof postgres>
  let embedded: NetlifyDB | undefined
  let proxy: { connectionString: string; close: () => Promise<void> } | undefined
  const databaseName = 'intil_test_' + randomUUID().replaceAll('-', '')
  let sql: ReturnType<typeof db>
  const chief = randomUUID(), rootToken = randomUUID(), password = 'SchoolAdmin!2026'
  let schoolA = '', schoolB = '', adminToken = '', studentToken = '', studentId = ''
  const scope = <T>(id: string, fn: () => T) => schoolScope.run({ id, schema: `school_${id.replaceAll('-', '')}` }, fn)
  async function call(path: string, token = rootToken, school = PRIMARY_SCHOOL_ID, method = 'GET', data?: unknown) {
    const response = await handler(new Request(`http://localhost:8001/api${path}`, { method,
      headers: { origin: 'http://localhost:8001', 'content-type': 'application/json', cookie: `intilschool_session=${token}; intil_school=${school}`, 'x-csrf-token': csrfTokenForSession(token) },
      ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    }), {} as Context)
    return { status: response.status, body: await response.json(), cookie: response.headers.get('set-cookie') }
  }
  beforeAll(async () => {
    vi.stubEnv('LOCAL_DATABASE_URL', '')
    if (process.env.SCHOOL_TEST_DATABASE_URL) {
      control = postgres(process.env.SCHOOL_TEST_DATABASE_URL, { max: 1, onnotice: () => {} })
      await control.unsafe(`CREATE DATABASE ${databaseName}`)
      const url = new URL(process.env.SCHOOL_TEST_DATABASE_URL); url.pathname = '/' + databaseName
      vi.stubEnv('SOXTA_DB_URL', '')
      vi.stubEnv('DATABASE_URL', url.toString())
    } else {
      embedded = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), 'intil-schools-')), logger: () => {} })
      proxy = await startSerialDatabaseProxy(await embedded.start())
      vi.stubEnv('SOXTA_DB_URL', proxy!.connectionString)
    }
    sql = db()
    const directory = resolve('netlify/database/migrations')
    for (const file of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()) {
      await sql.begin(async tx => { await tx.unsafe(await readFile(resolve(directory, file), 'utf8')) })
    }
    await sql`INSERT INTO users(id,username,full_name,role,password_hash,is_super_admin,must_change_password)
      VALUES(${chief},'admin','Chief','ADMIN',${await bcrypt.hash(password,4)},TRUE,FALSE)`
    await sql`INSERT INTO sessions(token_hash,user_id,csrf_hash,idle_expires_at,expires_at)
      VALUES(${sha256(rootToken)},${chief},${sha256(csrfTokenForSession(rootToken))},NOW()+INTERVAL '1 hour',NOW()+INTERVAL '1 hour')`
  }, 60_000)
  afterAll(async () => {
    for (const id of [schoolA, schoolB].filter(Boolean)) await scope(id, () => db().end())
    await sql?.end(); await control?.unsafe(`DROP DATABASE IF EXISTS ${databaseName} WITH (FORCE)`); await control?.end(); await proxy?.close(); await embedded?.stop(); vi.unstubAllEnvs()
  }, 30_000)

  it('creates two isolated schools with one local admin each', async () => {
    for (const name of ['School Alpha', 'School Beta']) {
      const result = await call('/schools/manage', rootToken, PRIMARY_SCHOOL_ID, 'POST', { name, adminName: 'School administrator', adminUsername: schoolA ? 'beta.admin' : 'school.admin', password })
      expect(result.status, JSON.stringify(result.body)).toBe(201)
      if (!schoolA) schoolA = result.body.id; else schoolB = result.body.id
    }
    const duplicate = await call('/schools/manage', rootToken, PRIMARY_SCHOOL_ID, 'POST', { name: 'School Gamma', adminName: 'Administrator', adminUsername: 'SCHOOL.ADMIN', password })
    expect(duplicate.status).toBe(409)
    const beta = await call('/auth/login', '', schoolA, 'POST', { username: 'beta.admin', password })
    expect(beta.body.schoolId).toBe(schoolB)
    const login = await call('/auth/login', '', schoolB, 'POST', { username: 'school.admin', password })
    expect(login.status, JSON.stringify(login.body)).toBe(200)
    expect(login.body.schoolId).toBe(schoolA)
    adminToken = login.cookie!.match(/intilschool_session=([^;]+)/)![1]
    await scope(schoolA, async () => {
      const tenant = db()
      await tenant`UPDATE users SET must_change_password=FALSE WHERE username='school.admin'`
      studentId = randomUUID(); studentToken = randomUUID()
      await tenant`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password,class_id,student_code)
        VALUES(${studentId},'alpha.student','Alpha student','STUDENT',${await bcrypt.hash(password,4)},FALSE,'10000000-0000-4000-8000-000000000001','A-1')`
      await tenant`INSERT INTO sessions(token_hash,user_id,csrf_hash,idle_expires_at,expires_at)
        VALUES(${sha256(studentToken)},${studentId},${sha256(csrfTokenForSession(studentToken))},NOW()+INTERVAL '1 hour',NOW()+INTERVAL '1 hour')`
      const [mirror] = await tenant`SELECT password_hash FROM users WHERE username='admin'`
      expect(await bcrypt.compare(password, mirror.password_hash)).toBe(false)
    })
  }, 120_000)

  it('rejects changing the school cookie and hides foreign user records', async () => {
    expect((await call('/auth/me', adminToken, schoolA)).body.user.schoolId).toBe(schoolA)
    expect((await call('/auth/me', adminToken, schoolB)).status).toBe(401)
    expect((await call('/schools/manage', adminToken, schoolA)).status).toBe(401)
    expect((await call('/users/' + studentId, rootToken, schoolB)).status).toBe(404)
    const list = await call('/users', rootToken, schoolB)
    expect(JSON.stringify(list.body)).not.toContain('alpha.student')
    expect((await call('/school', rootToken, schoolA)).body.school.name).toBe('School Alpha')
    expect((await call('/school', rootToken, schoolB)).body.school.name).toBe('School Beta')
  })

  it('keeps backups scoped and refuses a different school archive', async () => {
    const backup = await scope(schoolA, () => recoveryData())
    const payload = JSON.parse(backup.toString())
    expect(payload.schoolId).toBe(schoolA)
    expect(payload.data.users.some((user: { username: string }) => user.username === 'alpha.student')).toBe(true)
    const result = await call('/backups/verify', rootToken, schoolB, 'POST', { currentPassword: password, confirmation: 'TIKLASH', backup: payload })
    expect(result.status).toBe(400)
    expect((await call('/school', rootToken, schoolB)).body.school.name).toBe('School Beta')
  })

  it('allows only student XP through both the API and database', async () => {
    for (const role of ['ADMIN', 'STAFF', 'TEACHER']) {
      const id = randomUUID()
      const hash = await bcrypt.hash(password, 4)
      await scope(schoolA, () => db()`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password,position) VALUES(${id},${'xp.'+role.toLowerCase()},${role},${role},${hash},FALSE,${role === 'STAFF' ? 'Direktor' : null})`)
      const result = await call('/league/achievements', adminToken, schoolA, 'POST', { requestId: randomUUID(), userId: id, awardMode: 'MANUAL', xp: 10, title: 'No staff XP', details: 'Only students can earn XP', achievementDate: '2026-01-01' })
      expect(result.status).toBe(400)
      await expect(scope(schoolA, () => db()`INSERT INTO student_achievements(id,student_id,rule_id,title,details,month_key,achievement_date,xp,status,awarded_by,approved_by)
        SELECT ${randomUUID()},${id},id,'No staff XP','Guard','2026-01','2026-01-01',10,'APPROVED',${chief},${chief} FROM xp_rules WHERE code='MANUAL_AWARD'`)).rejects.toMatchObject({ code: '23514' })
    }
    const result = await call('/league/achievements', adminToken, schoolA, 'POST', { requestId: randomUUID(), userId: studentId, awardMode: 'MANUAL', xp: 10, rewardKind: 'PROJECT', evidenceReference: 'school-test-project-1', title: 'Student XP', details: 'Only students can earn XP', achievementDate: '2026-01-01' })
    expect(result.status).toBe(201)
    const roster = await call('/achievements/users', adminToken, schoolA)
    expect(roster.body.users.every((user: { role: string }) => user.role === 'STUDENT')).toBe(true)
  })

  it('restores only its own school and preserves the other school', async () => {
    const payload = JSON.parse((await scope(schoolA, () => recoveryData())).toString())
    const before = await call('/school', rootToken, schoolB)
    const verified = await call('/backups/verify', adminToken, schoolA, 'POST', { currentPassword: password, confirmation: 'TIKLASH', backup: payload })
    expect(verified.status, JSON.stringify(verified.body)).toBe(200)
    await scope(schoolA, () => db()`UPDATE schools SET name='Changed school name'`)
    const restored = await call('/backups/restore', adminToken, schoolA, 'POST', { currentPassword: password, confirmation: 'TIKLASH', backup: payload })
    expect(restored.status, JSON.stringify(restored.body)).toBe(200)
    expect((await call('/auth/me', adminToken, schoolA)).status).toBe(401)
    await scope(schoolA, async () => {
      const tenant = db()
      const [admin] = await tenant`SELECT id FROM users WHERE username='school.admin'`
      for (const [id, token] of [[admin.id, adminToken], [studentId, studentToken]]) {
        await tenant`INSERT INTO sessions(token_hash,user_id,csrf_hash,idle_expires_at,expires_at) VALUES(${sha256(token)},${id},${sha256(csrfTokenForSession(token))},NOW()+INTERVAL '1 hour',NOW()+INTERVAL '1 hour')`
      }
    })
    expect((await call('/school', adminToken, schoolA)).body.school.name).toBe('School Alpha')
    expect((await call('/school', rootToken, schoolB)).body).toEqual(before.body)
  })

  it('blocks existing sessions immediately when the school is paused', async () => {
    expect((await call('/auth/me', studentToken, schoolA)).status).toBe(200)
    expect((await call('/admin/maintenance', adminToken, schoolA, 'PATCH', { enabled: true, message: 'School maintenance test' })).status).toBe(200)
    for (const path of ['/auth/me', '/league', '/references', '/operations/requests']) expect((await call(path, studentToken, schoolA)).status).toBe(503)
    expect((await call('/auth/login', '', schoolA, 'POST', { username: 'alpha.student', password })).status).toBe(503)
    expect((await call('/school', rootToken, schoolB)).status).toBe(200)
    expect((await call('/admin/maintenance', adminToken, schoolA, 'PATCH', { enabled: false, message: 'School maintenance complete' })).status).toBe(200)
    expect((await call('/auth/me', studentToken, schoolA)).status).toBe(200)
  })

  it('keeps a global administrator distinct from an identically named school admin', async () => {
    const input = { username: 'school.admin', fullName: 'Global admin', password }
    expect((await call('/schools/super-admins', rootToken, PRIMARY_SCHOOL_ID, 'POST', input)).status).toBe(201)
    expect((await call('/schools/super-admins', rootToken, PRIMARY_SCHOOL_ID, 'POST', input)).status).toBe(409)
    const token = randomUUID()
    const [global] = await sql`UPDATE users SET must_change_password=FALSE WHERE username='school.admin' RETURNING id`
    await sql`INSERT INTO sessions(token_hash,user_id,csrf_hash,idle_expires_at,expires_at)
      VALUES(${sha256(token)},${global.id},${sha256(csrfTokenForSession(token))},NOW()+INTERVAL '1 hour',NOW()+INTERVAL '1 hour')`
    const me = await call('/auth/me', token, schoolA)
    expect(me.status, JSON.stringify(me.body)).toBe(200)
    expect(me.body.user).toMatchObject({ id: global.id, username: 'school.admin', isGlobalAdmin: true, schoolName: 'School Alpha' })
    const managed = await call('/schools/manage', rootToken, PRIMARY_SCHOOL_ID)
    expect(managed.status).toBe(200)
    expect(managed.body.schools.length).toBeGreaterThanOrEqual(3)
    const alphaSummary = managed.body.schools.find((item: { id: string }) => item.id === schoolA)
    expect(alphaSummary).toMatchObject({ name: 'School Alpha', studentCount: 1 })
    expect(alphaSummary.adminUsernames).toContain('school.admin')
    const patched = await call(`/schools/manage/${schoolA}`, rootToken, PRIMARY_SCHOOL_ID, 'PATCH', {
      name: 'School Alpha Updated',
      shortName: 'Alpha IM',
      region: 'Andijon viloyati',
    })
    expect(patched.status).toBe(200)
    expect((await call('/auth/me', token, schoolA)).body.user).toMatchObject({ schoolName: 'School Alpha Updated', schoolShortName: 'Alpha IM' })
    expect((await call(`/schools/manage/${schoolA}`, rootToken, PRIMARY_SCHOOL_ID, 'PATCH', { name: 'School Alpha', shortName: 'School Alpha' })).status).toBe(200)
    expect((await call('/auth/me', adminToken, schoolA)).body.user.isSuperAdmin).toBe(false)
    expect((await call('/auth/logout', token, schoolA, 'POST')).status).toBe(200)
    expect((await call('/auth/me', token, PRIMARY_SCHOOL_ID)).status).toBe(401)
    expect((await call('/auth/me', token, schoolA)).status).toBe(401)
  })

  it('enforces login prefixes, cross-school unique usernames, and extended sections', async () => {
    const school47 = await call('/schools/manage', rootToken, PRIMARY_SCHOOL_ID, 'POST', {
      name: '47-maktab',
      shortName: '47-maktab',
      loginPrefix: '47',
      adminName: '47 Admin',
      adminUsername: '47_admin',
      password,
    })
    expect(school47.status, JSON.stringify(school47.body)).toBe(201)
    const school47Id = school47.body.id

    // Duplicate loginPrefix or cross-school admin username is refused.
    const dupPrefix = await call('/schools/manage', rootToken, PRIMARY_SCHOOL_ID, 'POST', {
      name: '48-maktab',
      loginPrefix: '47',
      adminName: '48 Admin',
      adminUsername: '48_admin',
      password,
    })
    expect(dupPrefix.status).toBe(409)

    // Signing in with 47_admin auto-detects school47 without picking a school.
    const admin47Login = await call('/auth/login', '', PRIMARY_SCHOOL_ID, 'POST', { username: '47_admin', password })
    expect(admin47Login.status).toBe(200)
    expect(admin47Login.body.schoolId).toBe(school47Id)
    const admin47Token = admin47Login.cookie!.match(/intilschool_session=([^;]+)/)![1]
    await scope(school47Id, () => db()`UPDATE users SET must_change_password = FALSE WHERE username = '47_admin'`)

    // Extended sections (D, E) work in DB + API.
    const class9D = await call('/classes', admin47Token, school47Id, 'POST', {
      grade: 9,
      section: 'D',
      track: 'EXACT',
      academicYear: '2026–2027',
    })
    expect(class9D.status, JSON.stringify(class9D.body)).toBe(201)

    // Cross-school username collision check prevents creating alpha.student (owned by schoolA) inside school47.
    const collide = await call('/users', admin47Token, school47Id, 'POST', {
      username: 'alpha.student',
      fullName: 'Duplicate Login Test',
      role: 'STUDENT',
      classId: class9D.body.id,
      studentCode: '47-2026-0001',
    })
    expect(collide.status).toBe(409)

    // Creating 47_st001 without class name succeeds and auto-detects school47 on login.
    const createdStudent = await call('/users', admin47Token, school47Id, 'POST', {
      username: '47_st001',
      fullName: 'Oquvchi Bir',
      role: 'STUDENT',
      classId: class9D.body.id,
      studentCode: '47-2026-0001',
      password,
    })
    expect(createdStudent.status).toBe(201)
    const stLogin = await call('/auth/login', '', schoolA, 'POST', { username: '47_st001', password })
    expect(stLogin.status).toBe(200)
    expect(stLogin.body.schoolId).toBe(school47Id)
  })

  it('restricts school visibility and admin creation strictly to super admins', async () => {
    // Ordinary local school admin in schoolA cannot create an ADMIN or promote a teacher to ADMIN.
    const createDenied = await call('/users', adminToken, schoolA, 'POST', {
      username: 'alpha.secondadmin',
      fullName: 'Second Admin Denied',
      role: 'ADMIN',
      password,
    })
    expect(createDenied.status).toBe(403)

    const teacherCreated = await call('/users', adminToken, schoolA, 'POST', {
      username: 'alpha.staff1',
      fullName: 'Alpha Staff Member',
      role: 'STAFF',
      position: 'Zauch',
      password,
    })
    expect(teacherCreated.status).toBe(201)
    const promoteDenied = await call(`/users/${teacherCreated.body.userId}`, adminToken, schoolA, 'PATCH', {
      username: 'alpha.staff1',
      fullName: 'Alpha Staff Member',
      role: 'ADMIN',
    })
    expect(promoteDenied.status).toBe(403)

    // Global super admin CAN create a new local ADMIN inside schoolA.
    const superCreate = await call('/users', rootToken, schoolA, 'POST', {
      username: 'alpha.secondadmin',
      fullName: 'Alpha Second Admin',
      role: 'ADMIN',
      password,
    })
    expect(superCreate.status).toBe(201)

    // /schools/available: unauthenticated is rejected (401), ordinary admin sees only own school, super admin sees all.
    expect((await call('/schools/available', '', schoolA)).status).toBe(401)
    const localAvail = await call('/schools/available', adminToken, schoolA)
    expect(localAvail.status).toBe(200)
    expect(localAvail.body.schools.map((s: { id: string }) => s.id)).toEqual([schoolA])
    const superAvail = await call('/schools/available', rootToken, schoolA)
    expect(superAvail.status).toBe(200)
    expect(superAvail.body.schools.length).toBeGreaterThanOrEqual(3)

    // /public/site when signed in as ordinary admin locks strictly to own school and forbids foreign ?school=.
    const ownPublic = await call('/public/site', adminToken, schoolA)
    expect(ownPublic.status).toBe(200)
    expect(ownPublic.body.school.id).toBe(schoolA)
    expect(ownPublic.body.schools.map((s: { id: string }) => s.id)).toEqual([schoolA])
    expect((await call(`/public/site?school=${PRIMARY_SCHOOL_ID}`, adminToken, schoolA)).status).toBe(403)

    // Primary-schema ordinary admin (is_super_admin = false) also cannot see schoolA or create admins.
    const primaryOrdinary = await call('/users', rootToken, PRIMARY_SCHOOL_ID, 'POST', {
      username: 'primary.localadmin',
      fullName: 'Primary Ordinary Admin',
      role: 'ADMIN',
      password,
    })
    expect(primaryOrdinary.status).toBe(201)
    await sql`UPDATE users SET must_change_password = FALSE WHERE id = ${primaryOrdinary.body.userId}`
    const primaryOrdinaryLogin = await call('/auth/login', '', PRIMARY_SCHOOL_ID, 'POST', {
      username: 'primary.localadmin',
      password,
    })
    expect(primaryOrdinaryLogin.status).toBe(200)
    const primaryOrdinaryToken = primaryOrdinaryLogin.cookie!.match(/intilschool_session=([^;]+)/)![1]
    expect((await call('/users', primaryOrdinaryToken, PRIMARY_SCHOOL_ID, 'POST', {
      username: 'primary.denied',
      fullName: 'Denied Admin',
      role: 'ADMIN',
      password,
    })).status).toBe(403)
    const primaryAvail = await call('/schools/available', primaryOrdinaryToken, PRIMARY_SCHOOL_ID)
    expect(primaryAvail.body.schools.map((s: { id: string }) => s.id)).toEqual([PRIMARY_SCHOOL_ID])
    expect((await call(`/public/site?school=${schoolA}`, primaryOrdinaryToken, PRIMARY_SCHOOL_ID)).status).toBe(403)
    expect((await call(`/public/site?school=${schoolA}`, rootToken, PRIMARY_SCHOOL_ID)).status).toBe(200)
  })

  it('limits global shutdown and super-admin creation to global authority', async () => {
    expect((await call('/admin/maintenance', adminToken, schoolA, 'PATCH', { global: true, enabled: true, message: 'Global maintenance test' })).status).toBe(403)
    expect((await call('/admin/maintenance', rootToken, PRIMARY_SCHOOL_ID, 'PATCH', { global: true, enabled: true, message: 'Global maintenance test' })).status).toBe(200)
    expect((await call('/auth/me', adminToken, schoolA)).status).toBe(503)
    expect((await call('/auth/me', studentToken, schoolA)).status).toBe(503)
    expect((await call('/school', rootToken, schoolB)).status).toBe(200)
    expect((await call('/schools/super-admins', rootToken, PRIMARY_SCHOOL_ID, 'POST', { username: 'platform.super', fullName: 'Platform super admin', password })).status).toBe(201)
    expect((await call('/admin/maintenance', rootToken, PRIMARY_SCHOOL_ID, 'PATCH', { global: true, enabled: false, message: 'Global maintenance complete' })).status).toBe(200)
    await sql`DELETE FROM sessions WHERE token_hash=${sha256(rootToken)}`
    expect((await call('/school', rootToken, schoolB)).status).toBe(401)
  })
})

