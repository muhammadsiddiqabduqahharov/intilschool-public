import { loginAdmission, acceptLoginAdmission, ACCOUNT_FAILURE_LIMIT, IP_FAILURE_LIMIT } from './login-admission'
import { currentSchool, inPrimarySchool } from "./school-scope"
import { SESSION_IDLE_MINUTES, SESSION_MAX_DAYS } from "../../shared/session-policy"
import { assertLiveSession } from './server'
import { reauthenticateUser /* , reserveSecurityAttempt, securityAttemptsAvailable — O‘CHIRILGAN (ikki bosqichli himoya kerak emas) */ } from './reauth-policy'
// import { hasTable } from './schema-probe' — O‘CHIRILGAN (ikki bosqichli himoya kerak emas)
import { strongPasswordSchema } from "./password-schema"
import { passwordRequirement } from "../../shared/password-policy"
import { normalizeBirthDate, PROFILE_FIELD_MESSAGES, PROFILE_LIMITS } from "../../shared/profile-fields"
import { schoolDate } from "../../shared/school-date"
import { randomUUID } from "node:crypto"

import bcrypt from "bcryptjs"
import { z } from "zod"

import {
  audit,
  clientIp,
  constantEqual,
  csrfTokenForSession,
  db,
  failure,
  getSession,
  json,
  normalizeUsername,
  randomToken,
  requireSession,
  sha256,
  toPublicUser,
  verifyCsrf,
  verifyRequestOrigin,
  withClearedSession,
  withSessionCookies,
} from "./server"
import { canAccessDuringMaintenance, getMaintenanceState, maintenanceResponse } from "./maintenance"

const username = z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/)
const strongPassword = strongPasswordSchema

const setupSchema = z.object({
  setupKey: z.string().min(16).max(256),
  fullName: z.string().trim().min(3).max(120),
  username,
  password: strongPassword,
  schoolName: z.string().trim().min(3).max(160),
})

const loginSchema = z.object({
  username,
  otp: z.string().trim().max(100).default(""),
  password: z.string().min(1).max(256),
})

const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(256),
  newPassword: strongPassword,
})

const dummyPasswordHash = "$2b$12$AKGK6zfKaqUe/31wov18ueKKQP1nusV/21fytDxhRicXpesQgxgNC"

// Failed-login ceilings inside a rolling 15 minute window. The account ceiling
// counts every address, so spreading the guessing over many IPs no longer buys
// the attacker a fresh allowance. The IP ceiling stays high because a whole
// school can share one connection.
export { ACCOUNT_FAILURE_LIMIT, IP_FAILURE_LIMIT } from './login-admission'


async function body(request: Request) {
  try {
    return await request.json()
  } catch {
    return null
  }
}

export async function setupStatus() {
  const sql = db()
  const [state] = await sql`
    SELECT EXISTS (SELECT 1 FROM users) AS initialized
  `
  const initialized = Boolean(state.initialized)
  return json({
    initialized,
    // SETUP_KEY readiness is useful only before the first administrator exists.
    // Do not disclose deployment configuration after initialization.
    ...(initialized ? {} : { setupReady: Boolean(process.env.SETUP_KEY) }),
  })
}

export async function initialize(request: Request, context: unknown) {
  if (!verifyRequestOrigin(request)) return failure(403, "So‘rov manbasi tasdiqlanmadi.", "INVALID_ORIGIN")
  const parsed = setupSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Kiritilgan sozlamalarni tekshiring.", "VALIDATION_ERROR")

  const configuredKey = process.env.SETUP_KEY ?? ""
  if (!configuredKey || !constantEqual(parsed.data.setupKey, configuredKey)) {
    return failure(403, "Boshlang‘ich sozlash kaliti noto‘g‘ri.", "INVALID_SETUP_KEY")
  }

  const sql = db()
  const adminId = randomUUID()
  const passwordHash = await bcrypt.hash(parsed.data.password, 12)
  const normalized = normalizeUsername(parsed.data.username)

  if (normalized !== "admin") return failure(400, "Bosh administrator logini admin bo‘lishi kerak.", "SUPER_ADMIN_USERNAME")

  try {
    await sql.begin(async (transaction) => {
      await transaction`SELECT pg_advisory_xact_lock(360001)`
      const [state] = await transaction`SELECT COUNT(*)::int AS count FROM users`
      if (Number(state.count) > 0) throw new Error("ALREADY_INITIALIZED")

      await transaction`
        INSERT INTO users (id, username, full_name, role, status, password_hash, must_change_password, is_super_admin)
        VALUES (${adminId}, ${normalized}, ${parsed.data.fullName}, 'ADMIN', 'ACTIVE', ${passwordHash}, FALSE, TRUE)
      `
      await transaction`
        UPDATE schools
        SET name = ${parsed.data.schoolName}, short_name = ${parsed.data.schoolName}, updated_by = ${adminId}, updated_at = NOW()
      `
      await transaction`
        INSERT INTO audit_logs (actor_id, action, target_type, target_id, result, ip_address)
        VALUES (${adminId}, 'INITIAL_SETUP', 'USER', ${adminId}, 'SUCCESS', ${clientIp(request, context)})
      `
    })
  } catch (error) {
    if ((error as Error).message === "ALREADY_INITIALIZED") {
      return failure(409, "Platforma avval sozlangan.", "ALREADY_INITIALIZED")
    }
    throw error
  }

  return json({ message: "Birinchi administrator yaratildi." }, { status: 201 })
}

export async function login(request: Request, context: unknown) {
  if (!verifyRequestOrigin(request)) return failure(403, "So‘rov manbasi tasdiqlanmadi.", "INVALID_ORIGIN")
  const parsed = loginSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Login yoki parol noto‘g‘ri.", "INVALID_CREDENTIALS")

  const sql = db()
  const normalized = normalizeUsername(parsed.data.username)
  const ipAddress = clientIp(request, context)
  // Reserve the attempt before password work so concurrent requests count too.
  const admission = loginAdmission.getStore()
  const attemptId = admission ? null : await sql.begin(async (tx) => {
    for (const key of [`login:account:${normalized}`, `login:ip:${ipAddress}`].sort()) {
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
    }
    const [state] = await tx`SELECT
      COUNT(*) FILTER (WHERE username = ${normalized})::int AS account_failures,
      COUNT(*) FILTER (WHERE ip_address = ${ipAddress})::int AS ip_failures
      FROM login_attempts WHERE succeeded = FALSE AND attempted_at > NOW() - INTERVAL '15 minutes'
      AND (username = ${normalized} OR ip_address = ${ipAddress})`
    if (Number(state.account_failures) >= ACCOUNT_FAILURE_LIMIT
      || Number(state.ip_failures) >= IP_FAILURE_LIMIT) return null
    const [attempt] = await tx`INSERT INTO login_attempts (username, ip_address, succeeded)
      VALUES (${normalized}, ${ipAddress}, FALSE) RETURNING id`
    return attempt.id
  })
  if (!admission && attemptId == null) {
    return json(
      { error: { code: "RATE_LIMITED", message: "Juda ko‘p noto‘g‘ri urinish. 15 daqiqadan keyin qayta urinib ko‘ring." } },
      { status: 429, headers: { "Retry-After": "900" } },
    )
  }

  const users = await sql`
    SELECT u.*, c.grade, c.section
    FROM users u
    LEFT JOIN classes c ON c.id = u.class_id
    WHERE u.username = ${normalized} AND u.archived_at IS NULL
    LIMIT 1
  `
  const row = users[0]
  const checked = admission?.passwords.get(currentSchool().schema)
  const passwordMatches = row && checked?.id === String(row.id) && checked.hash === String(row.password_hash)
    ? checked.matches : await bcrypt.compare(parsed.data.password, row ? String(row.password_hash) : dummyPasswordHash)

  if (!row || !passwordMatches || row.status !== "ACTIVE" || (currentSchool().schema !== "public" && row.is_super_admin)) {
    await audit({
      actorId: row?.id ? String(row.id) : null,
      action: "LOGIN",
      targetType: "SESSION",
      result: "FAILURE",
      ipAddress,
      metadata: { username: normalized },
    })
    return failure(401, "Login yoki parol noto‘g‘ri.", "INVALID_CREDENTIALS")
  }

  await acceptLoginAdmission()
  const maintenance = await getMaintenanceState()
  if (!canAccessDuringMaintenance(row.role, maintenance.enabled, maintenance.global, currentSchool().schema === "public" && row.is_super_admin)) {
    if (attemptId != null) await sql`UPDATE login_attempts SET succeeded = TRUE WHERE id = ${attemptId}`
    await audit({
      actorId: String(row.id),
      action: "LOGIN_BLOCKED_BY_MAINTENANCE",
      targetType: "SESSION",
      result: "FAILURE",
      ipAddress,
    })
    return maintenanceResponse(maintenance)
  }

  // O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
  // if(row.role==='ADMIN')await reserveSecurityAttempt(`mfa:${row.id}`)
  const sessionToken = randomToken()
  const csrfToken = csrfTokenForSession(sessionToken)
  const tokenHash = sha256(sessionToken)
  const csrfHash = sha256(csrfToken)
  const currentUser = await sql.begin(async (transaction) => {
    await transaction`SELECT pg_advisory_xact_lock(360002)`
    const [current] = await transaction`SELECT u.*, c.grade, c.section, sch.school_name, sch.school_short_name FROM users u
      LEFT JOIN classes c ON c.id = u.class_id
      LEFT JOIN LATERAL (SELECT name AS school_name, short_name AS school_short_name FROM schools LIMIT 1) sch ON TRUE
      WHERE u.id = ${row.id} FOR UPDATE OF u`
    if (!current || current.password_hash !== row.password_hash || current.username !== normalized || current.role !== row.role
      || current.status !== 'ACTIVE' || current.archived_at) return null
    // O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
    // // admin_mfa arrives with migration 0021; a database without it cannot have MFA enabled.
    // const [currentMfa]=current.role==='ADMIN' && await hasTable('admin_mfa', transaction)
      // ? await transaction`SELECT enabled FROM admin_mfa WHERE user_id=${current.id}`
      // : []

    // if (await securityAttemptsAvailable(transaction)) await transaction`DELETE FROM security_attempts WHERE key=${`mfa:${row.id}`}`
    await transaction`
      INSERT INTO sessions (
        token_hash, user_id, csrf_hash, user_agent, ip_address, idle_expires_at, expires_at
      ) VALUES (
        ${tokenHash}, ${row.id}, ${csrfHash}, ${(request.headers.get("user-agent") ?? "").slice(0, 500)}, ${ipAddress},
        NOW() + make_interval(mins => ${SESSION_IDLE_MINUTES}), NOW() + make_interval(days => ${SESSION_MAX_DAYS})
      )
    `
    await transaction`UPDATE users SET last_login_at = NOW() WHERE id = ${row.id}`
    if (attemptId != null) await transaction`UPDATE login_attempts SET succeeded = TRUE WHERE id = ${attemptId}`
    await transaction`DELETE FROM sessions WHERE expires_at <= NOW() OR idle_expires_at <= NOW()`
    await audit({ actorId: String(row.id), action: "LOGIN", targetType: "SESSION", targetId: tokenHash.slice(0, 12), ipAddress }, transaction)
    // O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
    // current.mfa_enabled = Boolean(currentMfa?.enabled)
    return current
  })
  if(currentUser instanceof Response)return currentUser
  if (!currentUser) return failure(401, "Login yoki parol o‘zgargan. Qayta kiring.", "INVALID_CREDENTIALS")
  await inPrimarySchool(() => db())`DELETE FROM login_attempts WHERE attempted_at < NOW() - INTERVAL '30 days'`.catch(() => {})
  const response = json({ user: toPublicUser(currentUser), csrfToken })
  return withSessionCookies(response, request, sessionToken)
}

export async function sessionStatus(request: Request) {
  const [session, maintenance] = await Promise.all([getSession(request), getMaintenanceState()])
  if (maintenance.enabled && (!session || !canAccessDuringMaintenance(session.user.role, maintenance.enabled, maintenance.global, session.user.isGlobalAdmin))) {
    return json({ user: null, csrfToken: null, maintenance })
  }
  return json({
    user: session?.user ?? null,
    csrfToken: session?.csrfToken ?? null,
    maintenance: null,
  })
}

export async function me(request: Request) {
  const session = await getSession(request)
  if (!session) return failure(401, "Tizimga qayta kiring.", "UNAUTHENTICATED")
  // CSRF is derived from the session token and its hash is persisted when the
  // session is created. Rewriting the same value on every page load is wasteful.
  return json({ user: session.user, csrfToken: session.csrfToken })
}

export async function logout(request: Request, context: unknown) {
  const session = await getSession(request)
  if (!session) return withClearedSession(json({ message: "Tizimdan chiqildi." }), request)
  if (!verifyCsrf(request, session)) return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")

  const sql = db()
  await sql`DELETE FROM sessions WHERE token_hash = ${session.tokenHash}`
  await audit({
    actorId: session.user.id,
    action: "LOGOUT",
    targetType: "SESSION",
    targetId: session.tokenHash.slice(0, 12),
    ipAddress: clientIp(request, context),
  })
  return withClearedSession(json({ message: "Tizimdan chiqildi." }), request)
}

export async function changePassword(request: Request, context: unknown) {
  const session = await getSession(request)
  if (!session) return failure(401, "Tizimga qayta kiring.", "UNAUTHENTICATED")
  if (!verifyCsrf(request, session)) return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")

  const parsed = passwordSchema.safeParse(await body(request))
  if (!parsed.success) {
    return failure(400, passwordRequirement, "WEAK_PASSWORD")
  }

  const sql = db()
  const [user] = await sql`SELECT password_hash FROM users WHERE id = ${session.user.id}`
  if (!user || !(await reauthenticateUser(session.user.id, parsed.data.currentPassword))) {
    return failure(400, "Amaldagi parol noto‘g‘ri.", "INVALID_CURRENT_PASSWORD")
  }
  if (await bcrypt.compare(parsed.data.newPassword, String(user.password_hash))) {
    return failure(400, "Yangi parol avvalgisidan farq qilishi kerak.", "PASSWORD_REUSED")
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12)
  const changed = await sql.begin(async (transaction) => {
    await transaction`SELECT pg_advisory_xact_lock(360002)`
    const [current] = await transaction`SELECT password_hash FROM users WHERE id = ${session.user.id}
      AND status = 'ACTIVE' AND archived_at IS NULL FOR UPDATE`
    const [liveSession] = await transaction`SELECT token_hash FROM sessions WHERE token_hash = ${session.tokenHash}
      AND expires_at > NOW() AND idle_expires_at > NOW() FOR UPDATE`
    if (!current || !liveSession || current.password_hash !== user.password_hash) return false
    await transaction`
      UPDATE users
      SET password_hash = ${passwordHash}, must_change_password = FALSE, updated_at = NOW()
      WHERE id = ${session.user.id}
    `
    await transaction`DELETE FROM sessions WHERE user_id = ${session.user.id}`
    await audit({ actorId: session.user.id, action: "PASSWORD_CHANGED", targetType: "USER",
      targetId: session.user.id, ipAddress: clientIp(request, context) }, transaction)
    return true
  })
  if (!changed) return failure(409, "Parol yoki sessiya o‘zgargan. Qayta tizimga kiring.", "CREDENTIALS_CHANGED")
  return withClearedSession(json({ message: "Parol yangilandi. Yangi parol bilan qayta kiring." }), request)
}

const profileSchema = z.object({
  firstName: z.string().trim().min(1).max(PROFILE_LIMITS.name),
  lastName: z.string().trim().max(PROFILE_LIMITS.name).default(""),
  middleName: z.string().trim().max(PROFILE_LIMITS.name).default(""),
  birthDate: z.preprocess(
    (value) => (typeof value === "string" ? normalizeBirthDate(value) : value ?? ""),
    z.union([z.literal(""), z.iso.date().refine((value) => value <= schoolDate())]),
  ),
  pinfl: z.string().trim().regex(/^(?:[0-9]{14})?$/).default(""),
  country: z.string().trim().max(PROFILE_LIMITS.place).default("O‘zbekiston"),
  region: z.string().trim().max(PROFILE_LIMITS.place).default(""),
  district: z.string().trim().max(PROFILE_LIMITS.place).default(""),
  // Must accept everything the Users page may store (240), or an address an
  // administrator saved there makes this form impossible to submit.
  address: z.string().trim().max(PROFILE_LIMITS.address).default(""),
  phone: z.string().trim().max(PROFILE_LIMITS.phone).default(""),
  email: z.union([z.literal(""), z.string().trim().max(PROFILE_LIMITS.email).email()]).default(""),
  position: z.string().trim().max(PROFILE_LIMITS.position).nullable().optional(),
})

export async function updateMyProfile(request: Request, context: unknown) {
  const auth = await requireSession(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  const session = auth.session
  if (!verifyCsrf(request, session)) return failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF")

  const parsed = profileSchema.safeParse(await body(request))
  if (!parsed.success) {
    // Name the first offending field so the form can point at it; a generic
    // message left people unable to find what was wrong.
    const field = String(parsed.error.issues[0]?.path[0] ?? "")
    return json({ error: {
      code: "VALIDATION_ERROR",
      field: field in PROFILE_FIELD_MESSAGES ? field : undefined,
      message: PROFILE_FIELD_MESSAGES[field] ?? "Profil ma’lumotlarini to‘g‘ri kiriting.",
    } }, { status: 400 })
  }

  const fullName = [parsed.data.firstName, parsed.data.lastName, parsed.data.middleName].filter(Boolean).join(" ")
  return db().begin(async sql => {
    await assertLiveSession(sql, auth.session, ['ADMIN'])

  await sql`
    UPDATE users SET
      full_name = ${fullName},
      first_name = ${parsed.data.firstName},
      last_name = ${parsed.data.lastName},
      middle_name = ${parsed.data.middleName},
      birth_date = ${parsed.data.birthDate},
      pinfl = ${parsed.data.pinfl},
      country = ${parsed.data.country},
      region = ${parsed.data.region},
      district = ${parsed.data.district},
      address = ${parsed.data.address},
      phone = ${parsed.data.phone},
      email = ${parsed.data.email},
      position = ${parsed.data.position ?? session.user.position},
      updated_at = NOW()
    WHERE id = ${session.user.id}
  `

  await audit({
    actorId: session.user.id,
    action: "PROFILE_UPDATED",
    targetType: "USER",
    targetId: session.user.id,
    ipAddress: clientIp(request, context),
  }, sql)

  return json({ message: "Profil ma’lumotlari muvaffaqiyatli saqlandi." })

  })
}

