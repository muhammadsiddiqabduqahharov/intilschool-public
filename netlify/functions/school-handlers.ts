import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { normalizeAcademicYear, validAcademicYear } from '../../shared/school-date'
import { LOGIN_PREFIX_REGEX, matchesSchoolPrefix } from '../../shared/school-codes'
import { strongPasswordSchema } from './password-schema'
import { currentSchool, inPrimarySchool, PRIMARY_SCHOOL_ID, schoolScope } from './school-scope'
import { admitLogin, loginAdmission } from './login-admission'
import { loginPrefixTaken, usernameTakenAcrossSchools } from './username-uniqueness'
import { invalidateCache } from './response-cache'
import { assertLiveSession, audit, clientIp, db, failure, getSession, isUniqueViolation, json, normalizeUsername, parseCookies, requireSession, sessionCookieName, verifyCsrf, type Session } from './server'

/**
 * The login form has no school picker: the school is the one whose account
 * matches the submitted login and password. Schools whose login_prefix matches
 * the submitted username are checked first, followed by the primary school so
 * a global administrator or non-prefixed user still resolves cleanly.
 */
async function schoolForLogin(request: Request) {
  const input = await request.json().catch(() => null)
  const username = typeof input?.username === 'string' ? normalizeUsername(input.username) : ''
  const password = typeof input?.password === 'string' ? input.password : ''
  if (!username || !password || password.length > 256) return null
  const requestedSchoolId = typeof input?.schoolId === 'string' && z.string().uuid().safeParse(input.schoolId).success ? input.schoolId : null
  const primary = inPrimarySchool(() => db())
  const rows = await primary`SELECT id, name, schema_name, login_prefix FROM school_registry ORDER BY (schema_name = 'public') DESC, created_at, id`
  const schools = [...rows]
  if (!schools.some(school => school.schema_name === 'public')) schools.unshift({ id: PRIMARY_SCHOOL_ID, name: 'Marhamat tumani IM', schema_name: 'public', login_prefix: '' })
  const baseCandidates = requestedSchoolId
    ? schools.filter(school => String(school.id) === requestedSchoolId)
    : schools
  const candidates = [...baseCandidates].sort((left, right) => {
    const leftPrefixMatch = matchesSchoolPrefix(username, String(left.login_prefix ?? '')) ? 0 : 1
    const rightPrefixMatch = matchesSchoolPrefix(username, String(right.login_prefix ?? '')) ? 0 : 1
    return leftPrefixMatch - rightPrefixMatch
  })
  if (!candidates.length) return null
  const matchedSchools: Array<{ id: string; name: string }> = []
  for (const school of candidates) {
    const schema = String(school.schema_name)
    if (schema !== 'public' && !/^school_[a-f0-9]{32}$/.test(schema)) continue
    const [user] = await primary.unsafe(`SELECT id, password_hash, is_super_admin FROM ${schema}.users
      WHERE username = $1 AND status = 'ACTIVE' AND archived_at IS NULL LIMIT 1`, [username])
    // Global administrators exist in school schemas only as mirrors; they sign in at the primary school.
    if (!user || (schema !== 'public' && user.is_super_admin)) continue
    const matches = await bcrypt.compare(password, String(user.password_hash))
    loginAdmission.getStore()?.passwords.set(schema, { id: String(user.id), hash: String(user.password_hash), matches })
    if (matches) {
      matchedSchools.push({ id: String(school.id), name: String(school.name) })
    }
  }
  if (matchedSchools.length > 1) {
    return json({
      error: {
        code: 'AMBIGUOUS_SCHOOL',
        message: 'Bu login va parol bir nechta maktabda ishlatilgan. Maktabni tanlang yoki administratorga murojaat qiling.',
      },
      schools: matchedSchools,
    }, { status: 409 })
  }
  return matchedSchools[0]?.id ?? null
}

// The login response already carries the session cookie, and Netlify's response
// bridge may collapse a second Set-Cookie. The browser stores the school itself.
async function withDetectedSchool(response: Response, id: string) {
  const body = await response.json().catch(() => null)
  if (!body || typeof body !== 'object') return response
  return new Response(JSON.stringify({ ...body, schoolId: id }), { status: response.status, statusText: response.statusText, headers: response.headers })
}

async function resolveRequestSession(request: Request): Promise<{ session: Session; schoolId: string; schema: string } | null> {
  const cookies = parseCookies(request)
  if (!cookies[sessionCookieName(request)]) return null
  const primarySession = await inPrimarySchool(() => getSession(new Request(request.url, { headers: request.headers })))
  if (primarySession) {
    return { session: primarySession, schoolId: PRIMARY_SCHOOL_ID, schema: 'public' }
  }
  const cookieSchool = cookies.intil_school
  if (cookieSchool && cookieSchool !== PRIMARY_SCHOOL_ID && z.string().uuid().safeParse(cookieSchool).success) {
    const primary = inPrimarySchool(() => db())
    const [school] = await primary`SELECT id, schema_name FROM school_registry WHERE id = ${cookieSchool}`
    if (school && /^school_[a-f0-9]{32}$/.test(String(school.schema_name))) {
      const tenantSession = await schoolScope.run(
        { id: String(school.id), schema: String(school.schema_name) },
        () => getSession(new Request(request.url, { headers: request.headers })),
      )
      if (tenantSession) {
        return { session: tenantSession, schoolId: String(school.id), schema: String(school.schema_name) }
      }
    }
  }
  return null
}

async function publicSchoolId(request: Request) {
  const requested = new URL(request.url).searchParams.get('school')?.trim() ?? ''
  if (!requested) return PRIMARY_SCHOOL_ID
  if (!z.string().uuid().safeParse(requested).success) return null
  if (requested === PRIMARY_SCHOOL_ID) return PRIMARY_SCHOOL_ID
  const primary = inPrimarySchool(() => db())
  const [school] = await primary`SELECT id FROM school_registry WHERE id = ${requested}`
  return school ? String(school.id) : null
}

export async function schoolRequest(request: Request, work: () => Promise<Response>, context: unknown = {}): Promise<Response> {
  const path = new URL(request.url).pathname.replace(/^\/\.netlify\/functions\/api/, '').replace(/^\/api/, '')
  // Public pages ignore signed-in/stale cookies for true guests; authenticated
  // non-super-admins are locked strictly to their own assigned school.
  if (path.startsWith('/public/')) {
    const viewer = await resolveRequestSession(request)
    if (viewer && !(viewer.session.user.isSuperAdmin && viewer.schema === 'public')) {
      const requested = new URL(request.url).searchParams.get('school')?.trim() ?? ''
      if (requested && requested !== viewer.schoolId) {
        return failure(403, 'Faqat o‘zingiz biriktirilgan maktab ma’lumotlarini ko‘rishingiz mumkin.', 'FORBIDDEN')
      }
      if (viewer.schoolId === PRIMARY_SCHOOL_ID) {
        return schoolScope.run({ id: PRIMARY_SCHOOL_ID, schema: 'public', hideJunior: true, lockedToAssignedSchool: true }, work)
      }
      return schoolScope.run({ id: viewer.schoolId, schema: viewer.schema, globalAdmin: false, hideJunior: true, lockedToAssignedSchool: true }, work)
    }
    const targetId = await publicSchoolId(request)
    if (!targetId) return failure(404, 'Maktab topilmadi.', 'SCHOOL_NOT_FOUND')
    if (targetId === PRIMARY_SCHOOL_ID) return inPrimarySchool(work, true)
    const primary = inPrimarySchool(() => db())
    const [school] = await primary`SELECT id, schema_name FROM school_registry WHERE id = ${targetId}`
    if (!school || !/^school_[a-f0-9]{32}$/.test(String(school.schema_name))) return failure(404, 'Maktab topilmadi.', 'SCHOOL_NOT_FOUND')
    return schoolScope.run({ id: String(school.id), schema: String(school.schema_name), globalAdmin: false, hideJunior: true }, work)
  }
  // The registry is the global control plane, never resolved in a school schema.
  if (path === '/schools/manage' || path.startsWith('/schools/manage/') || path === '/schools/super-admins') return inPrimarySchool(work)
  const isLogin = path === '/auth/login' && request.method === 'POST'
  if (isLogin && !loginAdmission.getStore()) return admitLogin(request, context, () => schoolRequest(request, work, context))
  const detected = isLogin ? await schoolForLogin(request.clone()) : null
  if (detected instanceof Response) return detected
  const response = await inSchool(request, path, detected ?? (parseCookies(request).intil_school || PRIMARY_SCHOOL_ID), work)
  // Remember the detected school so every following request is routed to it.
  return detected && response.ok ? withDetectedSchool(response, detected) : response
}

/**
 * Grades 5–7 are for super administrators only (migration 0044). Backups and
 * the academic rollover always work on the whole school, or a restore would
 * drop those grades and a rollover would leave them behind.
 */
function hidesJunior(path: string, session: Session | null) {
  return !session?.user.isSuperAdmin && !path.startsWith('/backups') && path !== '/operations/rollover'
}

async function inSchool(request: Request, path: string, id: string, work: () => Promise<Response>): Promise<Response> {
  if (id === PRIMARY_SCHOOL_ID) {
    const session = await inPrimarySchool(() => getSession(new Request(request.url, { headers: request.headers })))
    return inPrimarySchool(work, hidesJunior(path, session))
  }
  if (!z.string().uuid().safeParse(id).success) return failure(404, 'Maktab topilmadi.', 'SCHOOL_NOT_FOUND')
  const primary = inPrimarySchool(() => db())
  const [school] = await primary`SELECT * FROM school_registry WHERE id=${id}`
  if (!school || !/^school_[a-f0-9]{32}$/.test(school.schema_name)) return failure(404, 'Maktab topilmadi.', 'SCHOOL_NOT_FOUND')
  const globalSession = await inPrimarySchool(() => getSession(new Request(request.url, { headers: request.headers })))
  // A global administrator has one authoritative account. Changing credentials,
  // editing the profile or revoking sessions must never mutate its FK mirror.
  if (globalSession?.user.isSuperAdmin && (
    ['/auth/logout', '/auth/change-password', '/auth/profile', '/account/mfa', '/account/sessions'].includes(path)
    || path.startsWith('/account/sessions/')
  )) return inPrimarySchool(work)
  return schoolScope.run({ id, schema: school.schema_name, globalAdmin: globalSession?.user.isSuperAdmin === true, globalUser: globalSession?.user.isSuperAdmin ? globalSession.user : undefined, hideJunior: hidesJunior(path, globalSession) }, async () => {
    // Global credentials are verified against the primary database on EVERY
    // request. Mirrored rows only satisfy the school's audit/FK references.
    if (globalSession?.user.isSuperAdmin) {
      const [user] = await primary`SELECT id, username, full_name, must_change_password FROM users WHERE id=${globalSession.user.id}`
      const [session] = await primary`SELECT * FROM sessions WHERE token_hash=${globalSession.tokenHash}`
      if (!user || !session) return failure(401, 'Tizimga qayta kiring.', 'UNAUTHENTICATED')
      const sql = db()
      const mirrorUsername = user.username === 'admin' ? 'admin' : `!global!${user.id}`
      const [mirrored] = await sql`
        SELECT u.id AS has_user, u.username, u.full_name, u.role, u.is_super_admin, u.status, u.archived_at, u.must_change_password,
          s.token_hash AS has_session, s.csrf_hash AS s_csrf, s.expires_at AS s_exp, s.idle_expires_at AS s_idle
        FROM users u
        LEFT JOIN sessions s ON s.token_hash = ${session.token_hash} AND s.user_id = u.id
        WHERE u.id = ${user.id}
      `
      const userNeedsSync = !mirrored?.has_user
        || mirrored.username !== mirrorUsername
        || mirrored.full_name !== user.full_name
        || mirrored.role !== 'ADMIN'
        || mirrored.is_super_admin !== true
        || mirrored.status !== 'ACTIVE'
        || mirrored.archived_at != null
        || Boolean(mirrored.must_change_password) !== Boolean(user.must_change_password)
      const sessionNeedsSync = !mirrored?.has_session
        || mirrored.s_csrf !== session.csrf_hash
        || Math.abs(new Date(String(mirrored.s_exp)).getTime() - new Date(String(session.expires_at)).getTime()) > 60_000
        || Math.abs(new Date(String(mirrored.s_idle)).getTime() - new Date(String(session.idle_expires_at)).getTime()) > 60_000
      if (userNeedsSync || sessionNeedsSync) {
        await sql.begin(async tx => {
          if (userNeedsSync) {
            if (!mirrored?.has_user) {
              const record = { id: user.id, username: mirrorUsername, full_name: user.full_name, role: 'ADMIN', is_super_admin: true, status: 'ACTIVE', must_change_password: user.must_change_password, password_hash: await bcrypt.hash(randomUUID(), 4) }
              await tx`INSERT INTO users ${tx(record)} ON CONFLICT(id) DO UPDATE SET
                username=EXCLUDED.username, full_name=EXCLUDED.full_name,
                role='ADMIN', is_super_admin=TRUE, status='ACTIVE', archived_at=NULL, must_change_password=EXCLUDED.must_change_password`
            } else {
              await tx`UPDATE users SET username=${mirrorUsername}, full_name=${user.full_name}, role='ADMIN',
                is_super_admin=TRUE, status='ACTIVE', archived_at=NULL, must_change_password=${user.must_change_password}
                WHERE id=${user.id}`
            }
          }
          if (sessionNeedsSync) {
            await tx`INSERT INTO sessions ${tx(session)} ON CONFLICT(token_hash) DO UPDATE SET
              expires_at=EXCLUDED.expires_at, idle_expires_at=EXCLUDED.idle_expires_at, csrf_hash=EXCLUDED.csrf_hash`
          }
        })
      }
    }
    return work()
  })
}

export async function availableSchools(request: Request) {
  const session = await getSession(request)
  if (!session) return failure(401, 'Tizimga qayta kiring.', 'UNAUTHENTICATED')
  const sql = db()
  if (session.user.isGlobalAdmin) {
    return json({ schools: await sql`SELECT id, name FROM public.school_registry ORDER BY (schema_name = 'public') DESC, created_at, id` })
  }
  const active = currentSchool()
  const [school] = await sql`SELECT id, name FROM public.school_registry WHERE id = ${active.id}`
  return json({ schools: school ? [school] : [] })
}

async function globalAuth(request: Request, chiefOnly = false) {
  const auth = await requireSession(request, ['ADMIN'])
  if ('response' in auth) return auth
  if (!auth.session.user.isSuperAdmin || (chiefOnly && auth.session.user.username !== 'admin')) {
    return { response: failure(403, 'Bu amal uchun ruxsatingiz yo‘q.', 'FORBIDDEN') } as const
  }
  if (request.method !== 'GET' && !verifyCsrf(request, auth.session)) return { response: failure(403, 'Xavfsizlik tekshiruvi muvaffaqiyatsiz.', 'INVALID_CSRF') } as const
  return auth
}

const loginPrefixInput = z.string().trim().max(16).transform(v => v.toLowerCase()).refine(v => v === '' || LOGIN_PREFIX_REGEX.test(v))

const schoolInput = z.object({
  name: z.string().trim().min(3).max(160),
  shortName: z.string().trim().min(2).max(80).optional(),
  loginPrefix: loginPrefixInput.default(''),
  region: z.string().trim().max(80).default(''),
  directorName: z.string().trim().max(120).default(''),
  academicYear: z.string().transform(normalizeAcademicYear).refine(validAcademicYear).optional(),
  adminName: z.string().trim().min(3).max(120),
  adminUsername: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/).refine(value => value.toLowerCase() !== 'admin'),
  password: strongPasswordSchema,
})

const schoolUpdateInput = z.object({
  name: z.string().trim().min(3).max(160).optional(),
  shortName: z.string().trim().min(2).max(80).optional(),
  loginPrefix: loginPrefixInput.optional(),
  region: z.string().trim().max(80).optional(),
  directorName: z.string().trim().max(120).optional(),
  academicYear: z.string().transform(normalizeAcademicYear).refine(validAcademicYear).optional(),
  maintenanceEnabled: z.boolean().optional(),
}).refine(data => Object.values(data).some(value => value !== undefined), { message: 'Kamida bitta maydon yuboring.' })

type ManagedSchoolSummary = {
  id: string
  name: string
  shortName: string
  loginPrefix: string
  region: string
  schemaName: string
  isPrimary: boolean
  academicYear: string
  directorName: string
  maintenanceEnabled: boolean
  classCount: number
  studentCount: number
  teacherCount: number
  staffCount: number
  adminCount: number
  adminUsernames: string[]
  createdAt: unknown
}

async function listManagedSchools(): Promise<ManagedSchoolSummary[]> {
  const sql = db()
  const registry = await sql`SELECT id, name, schema_name, region, login_prefix, created_at FROM public.school_registry ORDER BY (schema_name = 'public') DESC, created_at, id`
  const items: ManagedSchoolSummary[] = []
  for (const row of registry) {
    const schema = String(row.schema_name)
    if (schema !== 'public' && !/^school_[a-f0-9]{32}$/.test(schema)) continue
    const [info] = await sql.unsafe(`
      SELECT
        COALESCE((SELECT name FROM ${schema}.schools LIMIT 1), $1) AS name,
        COALESCE((SELECT short_name FROM ${schema}.schools LIMIT 1), $1) AS short_name,
        COALESCE(NULLIF((SELECT login_prefix FROM ${schema}.schools LIMIT 1), ''), $3) AS login_prefix,
        COALESCE(NULLIF((SELECT region FROM ${schema}.schools LIMIT 1), ''), $2) AS region,
        COALESCE((SELECT academic_year FROM ${schema}.schools LIMIT 1), '') AS academic_year,
        COALESCE((SELECT director_name FROM ${schema}.schools LIMIT 1), '') AS director_name,
        COALESCE((SELECT maintenance_enabled FROM ${schema}.platform_settings WHERE singleton = TRUE), FALSE) AS maintenance_enabled,
        (SELECT COUNT(*)::int FROM ${schema}.classes WHERE is_active = TRUE) AS class_count,
        (SELECT COUNT(*)::int FROM ${schema}.users WHERE role = 'STUDENT' AND status = 'ACTIVE' AND archived_at IS NULL) AS student_count,
        (SELECT COUNT(*)::int FROM ${schema}.users WHERE role = 'TEACHER' AND status = 'ACTIVE' AND archived_at IS NULL) AS teacher_count,
        (SELECT COUNT(*)::int FROM ${schema}.users WHERE role = 'STAFF' AND status = 'ACTIVE' AND archived_at IS NULL) AS staff_count,
        (SELECT COUNT(*)::int FROM ${schema}.users WHERE role = 'ADMIN' AND NOT is_super_admin AND status = 'ACTIVE' AND archived_at IS NULL) AS admin_count,
        COALESCE(
          (SELECT array_agg(username ORDER BY username) FROM ${schema}.users WHERE role = 'ADMIN' AND NOT is_super_admin AND status = 'ACTIVE' AND archived_at IS NULL),
          ARRAY[]::text[]
        ) AS admin_usernames
    `, [String(row.name), String(row.region ?? ''), String(row.login_prefix ?? '')])
    items.push({
      id: String(row.id),
      name: String(info?.name ?? row.name),
      shortName: String(info?.short_name ?? row.name),
      loginPrefix: String(info?.login_prefix ?? row.login_prefix ?? ''),
      region: String(info?.region ?? row.region ?? ''),
      schemaName: schema,
      isPrimary: schema === 'public',
      academicYear: String(info?.academic_year ?? ''),
      directorName: String(info?.director_name ?? ''),
      maintenanceEnabled: Boolean(info?.maintenance_enabled),
      classCount: Number(info?.class_count ?? 0),
      studentCount: Number(info?.student_count ?? 0),
      teacherCount: Number(info?.teacher_count ?? 0),
      staffCount: Number(info?.staff_count ?? 0),
      adminCount: Number(info?.admin_count ?? 0),
      adminUsernames: Array.isArray(info?.admin_usernames) ? info.admin_usernames.map(String) : [],
      createdAt: row.created_at,
    })
  }
  return items
}

export async function manageSchools(request: Request, context: unknown = {}) {
  const auth = await globalAuth(request)
  if ('response' in auth) return auth.response
  if (request.method === 'GET') return json({ schools: await listManagedSchools() })
  const parsed = schoolInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return failure(400, 'Kiritilgan sozlamalarni tekshiring.', 'VALIDATION_ERROR')
  const id = randomUUID(), schema = `school_${id.replaceAll('-', '')}`
  const input = parsed.data
  const shortName = input.shortName || input.name
  const password = await bcrypt.hash(input.password, 12)
  const directory = resolve('netlify/database/migrations')
  const files = (await readdir(directory)).filter(name => /^\d+_.+\.sql$/.test(name)).sort()
  const migrations = await Promise.all(files.map(async name => ({ name, sql: await readFile(resolve(directory, name), 'utf8') })))
  const outcome = await db().begin(async tx => {
    await assertLiveSession(tx, auth.session, ['ADMIN'])
    const [actor] = await tx`SELECT is_super_admin FROM users WHERE id=${auth.session.user.id}`
    if (!actor?.is_super_admin) throw new Error('SESSION_CHANGED')
    const username = normalizeUsername(input.adminUsername)
    if (await loginPrefixTaken(tx, input.loginPrefix)) return 'PREFIX_TAKEN' as const
    if (await usernameTakenAcrossSchools(tx, username, schema)) return 'USERNAME_TAKEN' as const
    await tx.unsafe(`CREATE SCHEMA ${schema}`)
    await tx.unsafe(`SET LOCAL search_path TO ${schema},pg_catalog`)
    for (const migration of migrations) {
      await tx.unsafe(migration.sql.replaceAll("'public'::regnamespace", 'current_schema()::regnamespace').replaceAll("'public.", `'${schema}.`))
    }
    await tx.unsafe('CREATE TABLE school_migrations(name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
    for (const migration of migrations) await tx`INSERT INTO school_migrations(name) VALUES(${migration.name})`
    await tx`UPDATE schools SET name=${input.name}, short_name=${shortName}, login_prefix=${input.loginPrefix}, region=${input.region}, director_name=${input.directorName},
      academic_year=COALESCE(${input.academicYear ?? null}::text, academic_year)`
    // The immutable chief identity makes each school's recovery archive usable.
    const [chief] = await tx`SELECT * FROM public.users WHERE username='admin' AND is_super_admin AND status='ACTIVE'`
    if (!chief) throw new Error('Chief administrator required')
    await tx`INSERT INTO users ${tx({ id: chief.id, username: 'admin', full_name: chief.full_name, role: 'ADMIN', is_super_admin: true, status: 'ACTIVE', must_change_password: false, password_hash: await bcrypt.hash(randomUUID(), 4) })}`
    await tx`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password)
      VALUES(${randomUUID()},${input.adminUsername.toLowerCase()},${input.adminName},'ADMIN',${password},TRUE)`
    await tx.unsafe('SET LOCAL search_path TO public,pg_catalog')
    await tx`INSERT INTO public.school_registry(id,name,schema_name,region,login_prefix) VALUES(${id},${input.name},${schema},${input.region},${input.loginPrefix})`
    await audit({ actorId: auth.session.user.id, action: 'SCHOOL_CREATED', targetType: 'SCHOOL', targetId: id, ipAddress: clientIp(request, context), metadata: { name: input.name, region: input.region, loginPrefix: input.loginPrefix } }, tx)
    return 'CREATED' as const
  })
  if (outcome === 'PREFIX_TAKEN') return failure(409, 'Bu login prefiksi boshqa maktabga biriktirilgan.', 'LOGIN_PREFIX_TAKEN')
  if (outcome === 'USERNAME_TAKEN') return failure(409, 'Bu login band. Maktab uchun boshqa login tanlang.', 'USERNAME_TAKEN')
  return json({ id, name: input.name, shortName, loginPrefix: input.loginPrefix, region: input.region }, { status: 201 })
}

export async function updateManagedSchool(request: Request, context: unknown, id: string) {
  const auth = await globalAuth(request)
  if ('response' in auth) return auth.response
  const parsed = schoolUpdateInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return failure(400, 'Kiritilgan sozlamalarni tekshiring.', 'VALIDATION_ERROR')
  const updated = await db().begin(async tx => {
    await assertLiveSession(tx, auth.session, ['ADMIN'])
    const [target] = await tx`SELECT id, name, schema_name, region, login_prefix FROM public.school_registry WHERE id=${id}`
    if (!target) return null
    const schema = String(target.schema_name)
    if (schema !== 'public' && !/^school_[a-f0-9]{32}$/.test(schema)) throw new Error('Invalid school schema')
    const data = parsed.data
    if (data.loginPrefix !== undefined && await loginPrefixTaken(tx, data.loginPrefix, id)) return 'PREFIX_TAKEN' as const
    await tx.unsafe(`
      UPDATE ${schema}.schools SET
        name = COALESCE($1::text, name),
        short_name = COALESCE($2::text, short_name),
        login_prefix = COALESCE($3::text, login_prefix),
        region = COALESCE($4::text, region),
        director_name = COALESCE($5::text, director_name),
        academic_year = COALESCE($6::text, academic_year),
        updated_at = NOW()
    `, [data.name ?? null, data.shortName ?? null, data.loginPrefix ?? null, data.region ?? null, data.directorName ?? null, data.academicYear ?? null])
    if (data.maintenanceEnabled !== undefined) {
      await tx.unsafe(`
        UPDATE ${schema}.platform_settings SET
          maintenance_enabled = $1::boolean,
          maintenance_started_at = CASE WHEN $1::boolean THEN NOW() ELSE NULL END,
          updated_at = NOW()
        WHERE singleton = TRUE
      `, [data.maintenanceEnabled])
    }
    const nextName = data.name ?? String(target.name)
    const nextRegion = data.region ?? String(target.region ?? '')
    const nextPrefix = data.loginPrefix ?? String(target.login_prefix ?? '')
    await tx`UPDATE public.school_registry SET name=${nextName}, region=${nextRegion}, login_prefix=${nextPrefix} WHERE id=${id}`
    await audit({ actorId: auth.session.user.id, action: 'SCHOOL_UPDATED', targetType: 'SCHOOL', targetId: id, ipAddress: clientIp(request, context), metadata: { name: nextName, region: nextRegion, loginPrefix: nextPrefix } }, tx)
    return { id, name: nextName, region: nextRegion, loginPrefix: nextPrefix }
  })
  if (updated === 'PREFIX_TAKEN') return failure(409, 'Bu login prefiksi boshqa maktabga biriktirilgan.', 'LOGIN_PREFIX_TAKEN')
  if (!updated) return failure(404, 'Maktab topilmadi.', 'SCHOOL_NOT_FOUND')
  invalidateCache('public-', id)
  return json({ school: updated, message: 'Maktab ma’lumotlari saqlandi.' })
}

const superInput = z.object({ username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/), fullName: z.string().trim().min(3).max(120), password: strongPasswordSchema })
export async function superAdmins(request: Request) {
  const auth = await globalAuth(request, true)
  if ('response' in auth) return auth.response
  if (request.method === 'GET') return json({ users: await db()`SELECT id,username,full_name FROM users WHERE is_super_admin ORDER BY username` })
  const parsed = superInput.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return failure(400, 'Kiritilgan sozlamalarni tekshiring.', 'VALIDATION_ERROR')
  const hash = await bcrypt.hash(parsed.data.password, 12)
  try {
    await db().begin(async tx => {
      await assertLiveSession(tx, auth.session, ['ADMIN'])
      await tx`INSERT INTO users(id,username,full_name,role,password_hash,is_super_admin,must_change_password)
        VALUES(${randomUUID()},${parsed.data.username.toLowerCase()},${parsed.data.fullName},'ADMIN',${hash},TRUE,TRUE)`
    })
  } catch (error) {
    if (isUniqueViolation(error)) return failure(409, 'Bu login band. Boshqa login tanlang.', 'USERNAME_TAKEN')
    throw error
  }
  return json({ message: 'Saqlandi.' }, { status: 201 })
}

