import { currentSchool } from "./school-scope"
import type { TransactionSql } from "postgres"
import { canDeleteAccount, canManageAccount } from "../../shared/admin-policy"
import { failure } from "./server"

export async function lockAccountChange(sql: TransactionSql, actorId: string, targetId: string, deleting = false) {
  await sql`SELECT pg_advisory_xact_lock(360002)`
  const [actor] = await sql`SELECT * FROM users WHERE id = ${actorId} AND status = 'ACTIVE' AND archived_at IS NULL FOR UPDATE`
  const [target] = await sql`SELECT * FROM users WHERE id = ${targetId} AND archived_at IS NULL FOR UPDATE`
  if (target?.is_super_admin && currentSchool().schema !== "public") throw new Error("ACCOUNT_FORBIDDEN")
  if (!target) throw new Error("ACCOUNT_NOT_FOUND")
  if (!actor || actor.role !== "ADMIN") throw new Error("ACCOUNT_FORBIDDEN")
  const viewer = { id: String(actor.id), role: String(actor.role), username: String(actor.username), isSuperAdmin: Boolean(actor.is_super_admin) }
  const subject = { id: String(target.id), role: String(target.role), username: String(target.username), isSuperAdmin: Boolean(target.is_super_admin) }
  if (!(deleting ? canDeleteAccount(viewer, subject) : canManageAccount(viewer, subject))) throw new Error("ACCOUNT_FORBIDDEN")
  return target
}

export function accountError(error: unknown) {
  const code = (error as Error).message
  if (code === "ACCOUNT_NOT_FOUND") return failure(404, "Foydalanuvchi topilmadi.", code)
  if (code === "ACCOUNT_FORBIDDEN") return failure(403, "Bu admin akkaunti uchun amal ruxsat etilmagan. Administratorlarni faqat bosh admin boshqaradi.", code)
  if (code === "SUPER_ADMIN_PROTECTED") return failure(409, "Bosh adminning admin logini, roli va faol holati o‘zgartirilmaydi.", code)
  if (code === "TEACHER_SUBJECT_IN_TIMETABLE") return failure(409, "Jadvalda ishlatilayotgan fanlarni ustozdan olib tashlab bo‘lmaydi.", code)
  if (code === "TEACHER_IN_SCHEDULE") return failure(409, "Avval bu ustozning darslarini boshqa ustozga o‘tkazing va faol to‘garaklarini yangilang.", code)
  return null
}
