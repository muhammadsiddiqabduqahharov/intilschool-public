import { z } from 'zod'
import { db, failure, requireSession, verifyCsrf, type Role } from './server'

export async function operationsAuth(request: Request, roles?: Role[]) {
  const auth = await requireSession(request, roles)
  if ('response' in auth) return auth
  if (request.method !== 'GET' && !verifyCsrf(request, auth.session)) return { response: failure(403, 'Xavfsizlik tekshiruvi muvaffaqiyatsiz.', 'INVALID_CSRF') } as const
  return auth
}

export async function boundedBody(request: Request, limit = 2_000_000) {
  if (!request.body) return null
  const reader = request.body.getReader()
  const parts: Uint8Array[] = []
  let bytes = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > limit) { await reader.cancel(); return null }
      parts.push(value)
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch { return null } finally { reader.releaseLock() }
}

export const dateInput = z.string().date()
export const uuidInput = z.string().uuid()
export const missingMigration = () => failure(503, 'Bu bo‘lim uchun migratsiya hali qo‘llanmagan. Avval backup va alohida sinov talab qilinadi.', 'MIGRATION_REQUIRED')
export async function operationsReady() {
  const [row] = await db()`SELECT to_regclass('lesson_occurrences') IS NOT NULL AS ready`
  return Boolean(row.ready)
}

// Explicit allow-list: secrets and arbitrary request bodies never enter diffs.
export const auditFields = ['username', 'full_name', 'role', 'status', 'class_id', 'student_code', 'position', 'phone', 'email', 'first_name', 'last_name', 'middle_name', 'birth_date', 'country', 'region', 'district', 'address', 'institution_name', 'bio', 'future_goal', 'public_profile_enabled'] as const
export function profileDiff(before: Record<string, unknown>, after: Record<string, unknown>) {
  return Object.fromEntries(auditFields.filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key])).map(key => [key, { before: before[key] ?? null, after: after[key] ?? null }]))
}

export function pageOffset(request:Request,size:number){const page=Number(new URL(request.url).searchParams.get('page')??1);return (Number.isInteger(page)?Math.max(1,Math.min(page,10000))-1:0)*size}
