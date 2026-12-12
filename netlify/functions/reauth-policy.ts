import { currentSchool, inPrimarySchool } from "./school-scope"
import bcrypt from 'bcryptjs'
import type { TransactionSql } from 'postgres'
import { AccessError, db } from './server'

const securityAttemptsReady = new Set<string>()
let warnedMissingTable = false

/**
 * security_attempts arrives with migration 0022. The local school database is
 * never migrated automatically, and without this check signing in accepted the
 * right password and then failed with a 500. Only a positive answer is cached,
 * so the counter starts working as soon as the migration is applied. Login
 * itself stays rate limited through login_attempts either way.
 */
export async function securityAttemptsAvailable(sql: TransactionSql | ReturnType<typeof db> = db()) {
  const school = currentSchool().id
  if (securityAttemptsReady.has(school)) return true
  const [row] = await sql`SELECT to_regclass('security_attempts') IS NOT NULL AS ready`
  if (row?.ready) securityAttemptsReady.add(school)
  if (!row?.ready && !warnedMissingTable) {
    warnedMissingTable = true
    console.warn("security_attempts jadvali yo‘q (0022 migratsiyasi qo‘llanmagan): qo‘shimcha urinish hisoblagichi o‘tkazib yuborildi.")
  }
  return Boolean(row?.ready)
}

export async function reserveSecurityAttempt(key: string) {
  if (!await securityAttemptsAvailable()) return
  const allowed = await db().begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))`
    await tx`DELETE FROM security_attempts WHERE window_start < NOW()-INTERVAL '1 day'`
    const [row]=await tx`INSERT INTO security_attempts(key,failures) VALUES(${key},1)
      ON CONFLICT(key) DO UPDATE SET failures=CASE WHEN security_attempts.window_start<NOW()-INTERVAL '15 minutes' THEN 1 ELSE security_attempts.failures+1 END,
      window_start=CASE WHEN security_attempts.window_start<NOW()-INTERVAL '15 minutes' THEN NOW() ELSE security_attempts.window_start END RETURNING failures`
    return row.failures <= 10
  })
  if(!allowed)throw new AccessError(429,'RATE_LIMITED','Urinishlar limiti tugadi. 15 daqiqadan keyin qayta urinib ko‘ring.')
}
export async function reauthenticateUser(id: string, password: unknown) {
  if(typeof password!=='string'||!password.length||password.length>256)return null
  await reserveSecurityAttempt(`password:${id}`)
  const [user]=await db()`SELECT password_hash FROM users WHERE id=${id} AND status='ACTIVE' AND archived_at IS NULL`
  const [credential] = currentSchool().globalAdmin && currentSchool().schema !== 'public'
    ? await inPrimarySchool(() => db())`SELECT password_hash FROM users WHERE id=${id} AND is_super_admin AND status='ACTIVE' AND archived_at IS NULL`
    : [user]
  if(!user||!credential||!await bcrypt.compare(password,String(credential.password_hash)))return null
  if (await securityAttemptsAvailable()) await db()`DELETE FROM security_attempts WHERE key=${`password:${id}`}`
  return String(user.password_hash)
}
