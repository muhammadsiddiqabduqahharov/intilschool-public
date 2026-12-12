import { AsyncLocalStorage } from 'node:async_hooks'
import { z } from 'zod'
import { clientIp, db, failure, json, normalizeUsername, verifyRequestOrigin } from './server'
import { inPrimarySchool } from './school-scope'

export const ACCOUNT_FAILURE_LIMIT = 10
export const IP_FAILURE_LIMIT = 500
type CheckedPassword = { id: string; hash: string; matches: boolean }
export const loginAdmission = new AsyncLocalStorage<{ passwords: Map<string, CheckedPassword>; attemptId: number }>()
const credentials = z.object({ username: z.string().trim().min(3).max(50).regex(/^[a-zA-Z0-9._-]+$/), password: z.string().min(1).max(256) })

/** Reserve globally before school discovery, including concurrent requests. */
export async function admitLogin(request: Request, context: unknown, work: () => Promise<Response>) {
  if (!verifyRequestOrigin(request)) return failure(403, 'So‘rov manbasi tasdiqlanmadi.', 'INVALID_ORIGIN')
  const parsed = credentials.safeParse(await request.clone().json().catch(() => null))
  if (!parsed.success) return failure(400, 'Login yoki parol noto‘g‘ri.', 'INVALID_CREDENTIALS')
  const normalized = normalizeUsername(parsed.data.username), ip = clientIp(request, context)
  const sql = inPrimarySchool(() => db())
  const attemptId = await sql.begin(async tx => {
    for (const key of [`login:account:${normalized}`, `login:ip:${ip}`].sort()) await tx`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`
    const [state] = await tx`SELECT count(*) FILTER (WHERE username=${normalized})::int AS account,
      count(*) FILTER (WHERE ip_address=${ip})::int AS ip FROM login_attempts
      WHERE NOT succeeded AND attempted_at > NOW() - INTERVAL '15 minutes' AND (username=${normalized} OR ip_address=${ip})`
    if (Number(state.account) >= ACCOUNT_FAILURE_LIMIT || Number(state.ip) >= IP_FAILURE_LIMIT) return null
    const [attempt] = await tx`INSERT INTO login_attempts (username,ip_address,succeeded) VALUES (${normalized},${ip},FALSE) RETURNING id`
    return Number(attempt.id)
  })
  if (attemptId == null) return json({ error: { code: 'RATE_LIMITED', message: 'Juda ko‘p noto‘g‘ri urinish. 15 daqiqadan keyin qayta urinib ko‘ring.' } }, { status: 429, headers: { 'Retry-After': '900' } })
  return loginAdmission.run({ passwords: new Map(), attemptId }, work)
}

export async function acceptLoginAdmission() {
  const admission = loginAdmission.getStore()
  if (admission) await inPrimarySchool(() => db())`UPDATE login_attempts SET succeeded=TRUE WHERE id=${admission.attemptId}`
}
