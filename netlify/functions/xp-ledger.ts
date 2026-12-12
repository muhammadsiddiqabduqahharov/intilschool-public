import type { TransactionSql } from "postgres"

import { audit } from "./server"

/** System rule that carries certificate XP; the amount is stored on each ledger row. */
export const CERTIFICATE_XP_RULE_ID = "40000000-0000-4000-8000-000000000028"

export type RevokeOutcome = "REVOKED" | "NOT_FOUND" | "ALREADY_REVOKED" | "LINKED_TEACHER_REWARD"

type Actor = { id: string }

/**
 * Takes XP back. The row stays in the ledger as REVOKED with who, when and why;
 * rewards derived from it (subject teachers' XP) and the certificate it came
 * from are revoked with it, in the same transaction.
 */
export async function revokeXpEntry(tx: TransactionSql, input: { achievementId: string; actor: Actor; reason: string; ipAddress?: string }): Promise<RevokeOutcome> {
  const [entry] = await tx`SELECT id, student_id, xp, status, source, certificate_id FROM student_achievements WHERE id = ${input.achievementId} FOR UPDATE`
  if (!entry) return "NOT_FOUND"
  if (entry.status !== "APPROVED") return "ALREADY_REVOKED"
  if (entry.source === "TEACHER_FROM_STUDENT") return "LINKED_TEACHER_REWARD"

  await tx`DELETE FROM teacher_choices WHERE achievement_id = ${input.achievementId}`
  const derived = await tx`
    UPDATE student_achievements
    SET status = 'REVOKED', revoked_by = ${input.actor.id}, revoked_at = NOW(), updated_at = NOW(),
      revoke_reason = ${`Asosiy yutuq bekor qilindi: ${input.reason}`.slice(0, 1000)}
    WHERE source = 'TEACHER_FROM_STUDENT' AND metadata->>'sourceAchievementId' = ${input.achievementId} AND status = 'APPROVED'
    RETURNING id`
  await tx`
    UPDATE student_achievements
    SET status = 'REVOKED', revoked_by = ${input.actor.id}, revoked_at = NOW(), revoke_reason = ${input.reason}, updated_at = NOW()
    WHERE id = ${input.achievementId}`

  if (entry.certificate_id) await markCertificateRevoked(tx, String(entry.certificate_id), input.actor, input.reason)

  await audit({
    actorId: input.actor.id, action: "XP_REVOKED", targetType: "ACHIEVEMENT", targetId: input.achievementId, ipAddress: input.ipAddress,
    metadata: { userId: String(entry.student_id), xp: Number(entry.xp), source: String(entry.source), reason: input.reason, certificateId: entry.certificate_id ?? null, revokedDerived: derived.length },
  }, tx)
  return "REVOKED"
}

/** Hides a verified certificate from profiles and removes the skill level it granted. */
export async function markCertificateRevoked(tx: TransactionSql, certificateId: string, actor: Actor, reason: string) {
  await tx`
    UPDATE certificates
    SET status = 'REVOKED', revoked_by = ${actor.id}, revoked_at = NOW(), revoke_reason = ${reason}, updated_at = NOW()
    WHERE id = ${certificateId} AND status = 'VERIFIED'`
  await tx`DELETE FROM skill_assessments WHERE certificate_id = ${certificateId} AND source = 'CERTIFICATE'`
}
