import { localSchoolDatabase } from './local-school-database'
import { currentSchool, type SchoolScope } from "./school-scope"
import { BACKGROUND_REQUEST_HEADER, SESSION_IDLE_MINUTES, SESSION_MAX_DAYS, SESSION_TOUCH_SECONDS } from "../../shared/session-policy"
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto"

import { getConnectionString } from "@netlify/database"
import postgres, { type TransactionSql } from "postgres"
import { databasePoolMax, localDatabaseUrl, selfHostedDatabaseUrl } from "./database-config"

export type Role = "ADMIN" | "STAFF" | "COORDINATOR" | "TEACHER" | "STUDENT"

export type SessionUser = {
  id: string
  username: string
  fullName: string
  firstName: string
  lastName: string
  middleName: string
  birthDate: string
  pinfl: string
  country: string
  region: string
  district: string
  address: string
  institutionName: string
  bio: string
  futureGoal: string
  role: Role
  isSuperAdmin: boolean
  schoolId?: string
  schoolName?: string
  schoolShortName?: string
  isGlobalAdmin?: boolean
  status: "ACTIVE" | "INACTIVE"
  mustChangePassword: boolean
  classId: string | null
  className: string | null
  studentCode: string | null
  position: string | null
  phone: string
  email: string
}

export type Session = {
  tokenHash: string
  csrfHash: string
  csrfToken: string
  user: SessionUser
}

const databases = new Map<string, ReturnType<typeof postgres>>()

export function db() {
  const localUrl = localDatabaseUrl()
  const { schema, hideJunior = false } = currentSchool() as SchoolScope
  // Grades 5–7 are filtered by row-level security on connections opened with
  // intil.hide_junior=on, so such requests get a pool of their own.
  const key = hideJunior ? `${schema}:hide-junior` : schema
  let database = databases.get(key)
  if (database) return database
  database = postgres(localUrl ?? selfHostedDatabaseUrl() ?? getConnectionString(), {
    // NetlifyDB's local PostgreSQL bridge accepts one wire-protocol query at a
    // time. A larger pool can interleave bind messages and corrupt otherwise
    // valid parameterized queries. The dev server also runs each function call
    // in its own worker thread, so the local runners put
    // scripts/serial-database-proxy.mjs in front of the bridge to queue those
    // separate connections. Production databases support concurrency; the
    // per-process pool size comes from DB_POOL_MAX (see database-config.ts).
    max: localUrl ? 1 : databasePoolMax(),
    connection: { search_path: `${schema},pg_catalog`, ...(hideJunior ? { "intil.hide_junior": "on" } : {}) },
    idle_timeout: 20,
    connect_timeout: 10,
    prepare: false,
    onnotice: (notice) => {
      if (notice.severity === "WARNING") console.warn("Database warning", { code: notice.code })
    },
  })
  if (localUrl) database = localSchoolDatabase(database, schema, hideJunior)
  databases.set(key, database)
  return database
}

export function json(data: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers)
  headers.set("Content-Type", "application/json; charset=utf-8")
  headers.set("Cache-Control", "no-store")
  headers.set("X-Content-Type-Options", "nosniff")
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin")
  return new Response(JSON.stringify(data), { ...init, headers })
}

// Applied to every API response, including media, redirects and handler
// responses that build their own headers. A response that sets one of these
// deliberately (for example a cacheable image) keeps its own value.
export const API_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow",
}

export function hardenApiResponse(response: Response) {
  const headers = new Headers(response.headers)
  for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) {
    if (!headers.has(name)) headers.set(name, value)
  }
  // Response.redirect() and fetch responses carry immutable headers, so the
  // hardened copy is always a new Response around the same body stream.
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export function failure(status: number, message: string, code = "REQUEST_FAILED") {
  return json({ error: { code, message } }, { status })
}

// A key that is present but malformed is the same as no key: every MFA
// operation would throw. Both the login response and the session loader must
// agree on that, or an administrator is told "no MFA needed" at login and then
// gets 428 on every following request with no way forward.
export function mfaConfigured(env: Record<string, string | undefined> = process.env) {
  return /^[a-f0-9]{64}$/i.test(env.MFA_ENCRYPTION_KEY ?? '')
}

export function normalizeUsername(value: string) {
  return value.normalize("NFKC").trim().toLocaleLowerCase("en-US")
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex")
}

export function csrfTokenForSession(sessionToken: string) {
  return sha256(`intilschool-csrf:${sessionToken}`)
}

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url")
}

export function temporaryPassword() {
  return `${randomToken(15)}!A7`
}

/**
 * A password a pupil can read off a printed sheet and type without mistakes,
 * while still meeting the policy: 12+ characters, upper, lower, digit, symbol.
 */
export function printablePassword() {
  const words = ['Marhamat', 'Intilish', 'Bilimdon', 'Yulduzcha', 'Zakovat', 'Maktabim', 'Kelajak', 'Chaqqon']
  const letters = 'abdeksmrt'
  const word = words[randomInt(words.length)]
  const digits = String(randomInt(1000, 10000))
  const tail = letters[randomInt(letters.length)] + letters[randomInt(letters.length)]
  return `${word}!${digits}${tail}`
}

export function constantEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left)
  const rightBuffer = Buffer.from(right)
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
}

export function clientIp(request: Request, context: unknown) {
  const contextIp = (context as { ip?: string }).ip
  const candidate = contextIp ?? request.headers.get("x-nf-client-connection-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"
  // Never persist attacker-controlled control characters or unbounded proxy headers.
  const sanitized = candidate.replace(/[^0-9a-fA-F:.]/g, "").slice(0, 64)
  return sanitized || "unknown"
}

export function parseCookies(request: Request) {
  const cookieHeader = request.headers.get("cookie") ?? ""
  return Object.fromEntries(
    cookieHeader
      .split(";")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const separator = item.indexOf("=")
        if (separator === -1) return [item, ""]
        try {
          return [item.slice(0, separator), decodeURIComponent(item.slice(separator + 1))]
        } catch {
          return [item.slice(0, separator), ""]
        }
      }),
  )
}

function isSecureRequest(request: Request) {
  const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase()
  return new URL(request.url).protocol === "https:"
    || forwardedProtocol === "https"
    || process.env.URL?.startsWith("https://") === true
}

export function sessionCookieName(request: Request) {
  return isSecureRequest(request) ? "__Host-intilschool_session" : "intilschool_session"
}

function cookie(name: string, value: string, request: Request, options: { httpOnly?: boolean; maxAge: number }) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${options.maxAge}`,
    "SameSite=Strict",
    "Priority=High",
  ]
  if (options.httpOnly) parts.push("HttpOnly")
  if (isSecureRequest(request)) parts.push("Secure")
  return parts.join("; ")
}

export function withSessionCookies(response: Response, request: Request, sessionToken: string) {
  const headers = new Headers(response.headers)
  // Netlify's response bridge may collapse multiple Set-Cookie values. Keep a
  // single canonical cookie so login cannot be overwritten by a legacy clear.
  headers.set("Set-Cookie", cookie(sessionCookieName(request), sessionToken, request, { httpOnly: true, maxAge: SESSION_MAX_DAYS * 24 * 60 * 60 }))
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export function withClearedSession(response: Response, request: Request) {
  const headers = new Headers(response.headers)
  headers.set("Set-Cookie", cookie(sessionCookieName(request), "", request, { httpOnly: true, maxAge: 0 }))
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

export function verifyRequestOrigin(request: Request) {
  const origin = request.headers.get("origin")
  if (!origin) return true
  const host = request.headers.get("host")
  const requestOrigin = new URL(request.url).origin
  const configuredOrigin = process.env.URL?.replace(/\/$/, "")

  const isDevOrigin = /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/i.test(origin)
  const isDevTarget = /^(localhost|127\.0\.0\.1|\[?::1\]?|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/i.test(host ?? "")
  if (isDevOrigin && isDevTarget) return true

  return origin === requestOrigin
    || (host != null && (origin === `http://${host}` || origin === `https://${host}`))
    || (configuredOrigin != null && origin === configuredOrigin)
}

export function toPublicUser(row: Record<string, unknown>): SessionUser {
  const grade = row.grade as number | null
  const section = row.section as string | null
  const fullName = String(row.full_name || "")
  const parts = fullName.trim().split(/\s+/)
  const firstName = String(row.first_name || parts[0] || "")
  const lastName = String(row.last_name || parts[1] || "")
  const middleName = String(row.middle_name || parts.slice(2).join(" ") || "")

  return {
    id: String(row.id),
    username: currentSchool().globalUser?.id === row.id ? currentSchool().globalUser!.username : String(row.username),
    fullName,
    firstName,
    lastName,
    middleName,
    birthDate: String(row.birth_date ?? ""),
    pinfl: /^\d{14}$/.test(String(row.pinfl ?? "")) ? String(row.pinfl) : "",
    country: String(row.country || "O‘zbekiston"),
    region: String(row.region ?? ""),
    district: String(row.district ?? ""),
    address: String(row.address ?? ""),
    institutionName: String(row.institution_name || row.school_name || "INTILSCHOOL"),
    bio: String(row.bio ?? ""),
    futureGoal: String(row.future_goal ?? ""),
    role: row.role as Role,
    isSuperAdmin: row.is_super_admin === true,
    schoolId: currentSchool().id,
    schoolName: row.school_name ? String(row.school_name) : undefined,
    schoolShortName: row.school_short_name ? String(row.school_short_name) : undefined,
    isGlobalAdmin: currentSchool().schema === "public" ? row.is_super_admin === true : currentSchool().globalAdmin === true,
    status: row.status as "ACTIVE" | "INACTIVE",
    mustChangePassword: Boolean(row.must_change_password),
    classId: row.class_id ? String(row.class_id) : null,
    className: grade && section ? `${grade}-${section}` : null,
    studentCode: row.student_code ? String(row.student_code) : null,
    position: row.position ? String(row.position) : null,
    phone: String(row.phone ?? ""),
    email: String(row.email ?? ""),
  }
}

const sessionRequests = new WeakMap<Request, Promise<Session | null>>()

async function loadSession(request: Request): Promise<Session | null> {
  const cookies = parseCookies(request)
  const sessionToken = cookies[sessionCookieName(request)]
  if (!sessionToken) return null

  const tokenHash = sha256(sessionToken)
  const sql = db()
  const rows = await sql`
    SELECT
      s.token_hash,
      s.csrf_hash,
      s.last_seen_at,
      u.id,
      u.username,
      u.full_name,
      u.first_name,
      u.last_name,
      u.middle_name,
      u.birth_date,
      u.pinfl,
      u.country,
      u.region,
      u.district,
      u.address,
      u.institution_name,
      u.bio,
      u.future_goal,
      u.role,
      u.is_super_admin,
      u.status,
      u.must_change_password,
      u.class_id,
      u.student_code,
      u.position,
      u.phone,
      u.email,
      c.grade,
      c.section,
      sch.school_name,
      sch.school_short_name
    FROM sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN classes c ON c.id = u.class_id
    LEFT JOIN LATERAL (SELECT name AS school_name, short_name AS school_short_name FROM schools LIMIT 1) sch ON TRUE
    WHERE s.token_hash = ${tokenHash}
      AND s.expires_at > NOW()
      AND s.idle_expires_at > NOW()
      AND u.status = 'ACTIVE'
      AND u.archived_at IS NULL
    LIMIT 1
  `

  if (rows.length === 0) return null
  const row = rows[0]
  // A session is read on every protected request. Touching it on every read
  // doubles database traffic, so the idle window is extended at most once a
  // minute — and never by automatic polling, which is not a person at work.
  const lastSeenAt = new Date(String(row.last_seen_at)).getTime()
  const background = request.headers.get(BACKGROUND_REQUEST_HEADER) === "1"
  if (!background && (!Number.isFinite(lastSeenAt) || Date.now() - lastSeenAt >= SESSION_TOUCH_SECONDS * 1000)) {
    await sql`
      UPDATE sessions
      SET last_seen_at = NOW(), idle_expires_at = LEAST(expires_at, NOW() + make_interval(mins => ${SESSION_IDLE_MINUTES}))
      WHERE token_hash = ${tokenHash}
        AND last_seen_at < NOW() - make_interval(secs => ${SESSION_TOUCH_SECONDS})
    `
  }
  if (currentSchool().schema !== "public" && row.is_super_admin && !currentSchool().globalAdmin) return null
  const user=toPublicUser(row)
  return {
    tokenHash,
    csrfHash: String(row.csrf_hash),
    csrfToken: csrfTokenForSession(sessionToken),
    user,
  }
}

export function getSession(request: Request): Promise<Session | null> {
  const existing = sessionRequests.get(request)
  if (existing) return existing

  const pending = loadSession(request)
  sessionRequests.set(request, pending)
  return pending
}

export async function requireSession(request: Request, roles?: Role[]) {
  const session = await getSession(request)
  if (!session) return { response: failure(401, "Tizimga qayta kiring.", "UNAUTHENTICATED") } as const
  if (session.user.mustChangePassword) {
    return { response: failure(428, "Davom etishdan oldin vaqtinchalik parolni almashtiring.", "PASSWORD_CHANGE_REQUIRED") } as const
  }
  if (roles && !roles.includes(session.user.role)) {
    return { response: failure(403, "Bu amal uchun ruxsatingiz yo‘q.", "FORBIDDEN") } as const
  }
  return { session } as const
}

export function verifyCsrf(request: Request, session: Session) {
  if (!verifyRequestOrigin(request)) return false
  const header = request.headers.get("x-csrf-token") ?? ""
  return Boolean(header && constantEqual(sha256(header), session.csrfHash))
}

export async function audit(input: {
  actorId?: string | null
  action: string
  targetType: string
  targetId?: string | null
  result?: "SUCCESS" | "FAILURE"
  ipAddress?: string
  metadata?: Record<string, unknown>
}, sql: TransactionSql | ReturnType<typeof db> = db()) {
  await sql`
    INSERT INTO audit_logs (actor_id, action, target_type, target_id, result, ip_address, metadata)
    VALUES (
      ${input.actorId ?? null},
      ${input.action},
      ${input.targetType},
      ${input.targetId ?? null},
      ${input.result ?? "SUCCESS"},
      ${input.ipAddress ?? ""},
      ${sql.json(JSON.parse(JSON.stringify(input.metadata ?? {})))}
    )
  `
}

export function isUniqueViolation(error: unknown) {
  return (error as { code?: string }).code === "23505"
}

export function isForeignKeyViolation(error: unknown) {
  return (error as { code?: string }).code === "23503"
}

export class AccessError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}
// Serialize permission revocation with sensitive commits, not just request entry.
export async function assertLiveSession(sql: TransactionSql, session: Session, roles?: Role[]) {
  await sql`SELECT pg_advisory_xact_lock(360002)`
  if (currentSchool().globalAdmin && currentSchool().schema !== 'public') {
    const [global] = await sql`SELECT 1 FROM public.sessions s JOIN public.users u ON u.id=s.user_id WHERE s.token_hash=${session.tokenHash} AND u.is_super_admin AND u.status='ACTIVE' AND u.archived_at IS NULL AND s.expires_at>NOW() AND s.idle_expires_at>NOW()`
    if (!global) throw new AccessError(403, 'SESSION_CHANGED', 'Sessiya yoki vakolatingiz o‘zgargan. Qayta tizimga kiring.')
  }
  const [row] = await sql`SELECT u.role, u.must_change_password, u.is_super_admin, u.class_id FROM users u JOIN sessions s ON s.user_id=u.id
    WHERE u.id=${session.user.id} AND s.token_hash=${session.tokenHash} AND u.status='ACTIVE' AND u.archived_at IS NULL
    AND s.expires_at>NOW() AND s.idle_expires_at>NOW() FOR UPDATE OF u, s`
  if (!session.user.isGlobalAdmin) {
    const [ready] = await sql`SELECT to_regclass('public.global_platform_settings') IS NOT NULL AS ready`
    if (ready.ready) {
      const [global] = await sql`SELECT maintenance_enabled,maintenance_message FROM public.global_platform_settings WHERE singleton=TRUE`
      if (global?.maintenance_enabled) throw new AccessError(503, 'MAINTENANCE_MODE', String(global.maintenance_message))
    }
  }
  if (session.user.role !== 'ADMIN') {
    const [maintenance] = await sql`SELECT maintenance_enabled, maintenance_message FROM platform_settings WHERE singleton=TRUE`
    if (maintenance?.maintenance_enabled) throw new AccessError(503, 'MAINTENANCE_MODE', String(maintenance.maintenance_message))
  }
  if (!row || row.must_change_password || row.role !== session.user.role
    || row.is_super_admin !== session.user.isSuperAdmin || row.class_id !== session.user.classId
    || (roles && !roles.includes(row.role))) {
    throw new AccessError(403, 'SESSION_CHANGED', 'Sessiya yoki vakolatingiz o‘zgargan. Qayta tizimga kiring.')
  }
}
export function visibleUser(row: Record<string, unknown>, viewer: SessionUser) {
  const user = toPublicUser(row)
  if (viewer.role === 'ADMIN' || viewer.id === user.id) return user
  // A login is half of a credential: only the administrator, who issues them, sees other people's.
  return { ...user, username: '', pinfl: '', birthDate: '', address: '', phone: '', email: '', region: '', district: '' }
}
