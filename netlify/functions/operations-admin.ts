import { assertLiveSession } from './server'
import { z } from 'zod'
import { canDeleteAccount } from '../../shared/admin-policy'
import { audit, db, failure, json, sha256 } from './server'
import { accountError, lockAccountChange } from './account-policy'
import { boundedBody, operationsAuth, pageOffset } from './operations-common'
import { invalidateCache, invalidateLeagueCache } from './response-cache'

export async function qualityReport(request: Request) {
  const auth = await operationsAuth(request, ['ADMIN'])
  if ('response' in auth) return auth.response
  const sql = db()
  const issues = await sql`
    SELECT u.id::text AS id, 'STUDENT_CLASS' AS code, u.full_name AS label, 'Faol sinf biriktirilmagan' AS reason, '/users' AS href
    FROM users u LEFT JOIN classes c ON c.id=u.class_id
    WHERE u.role='STUDENT' AND u.status='ACTIVE' AND u.archived_at IS NULL AND (c.id IS NULL OR NOT c.is_active)
    UNION ALL SELECT u.id::text, 'TEACHER_SUBJECT', u.full_name, 'Faol fan biriktirilmagan', '/users'
    FROM users u WHERE u.role='TEACHER' AND u.status='ACTIVE' AND u.archived_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM teacher_subjects ts JOIN subjects s ON s.id=ts.subject_id WHERE ts.teacher_id=u.id AND s.is_active)
    UNION ALL SELECT u.id::text, 'SIMILAR_NAME', u.full_name, 'Ismi bir xil akkauntlar bor — qo‘lda tekshiring', '/users'
    FROM users u WHERE u.archived_at IS NULL AND EXISTS (SELECT 1 FROM users other WHERE other.id<>u.id AND other.archived_at IS NULL AND lower(trim(other.full_name))=lower(trim(u.full_name)))
    UNION ALL SELECT c.id::text, 'EMPTY_TIMETABLE', c.grade::text || '-' || c.section, 'Dars jadvali kiritilmagan', '/timetable?classId=' || c.id::text
    FROM classes c WHERE c.is_active AND NOT EXISTS (SELECT 1 FROM timetable_entries t WHERE t.class_id=c.id)
    UNION ALL SELECT a.id::text, 'TIMETABLE_CONFLICT', c.grade::text || '-' || c.section, 'Dars vaqti yoki ustoz to‘qnashuvi', '/timetable?classId=' || c.id::text
    FROM timetable_entries a JOIN classes c ON c.id=a.class_id JOIN time_slots sa ON sa.id=a.time_slot_id
    WHERE c.is_active AND EXISTS (SELECT 1 FROM timetable_entries b JOIN classes cb ON cb.id=b.class_id JOIN time_slots sb ON sb.id=b.time_slot_id
      WHERE cb.is_active AND a.id<>b.id AND a.weekday=b.weekday
      AND (a.class_id=b.class_id OR a.teacher_id IN (b.teacher_id,b.co_teacher_id) OR a.co_teacher_id IN (b.teacher_id,b.co_teacher_id))
      AND COALESCE(a.custom_start_time,sa.start_time)<COALESCE(b.custom_end_time,sb.end_time)
      AND COALESCE(a.custom_end_time,sa.end_time)>COALESCE(b.custom_start_time,sb.start_time))
    UNION ALL SELECT sub.id::text, 'BROKEN_SUBSTITUTION', c.grade::text || '-' || c.section || ' · ' || to_char(sub.lesson_date,'YYYY-MM-DD'),
      'Kelajakdagi o‘rinbosarlik yaroqsiz — ustoz bo‘sh emas yoki fanga biriktirilmagan', '/operations'
    FROM lesson_substitutions sub
    JOIN timetable_entries source ON source.id=sub.lesson_id
    JOIN classes c ON c.id=source.class_id
    WHERE sub.lesson_date >= (NOW() AT TIME ZONE 'Asia/Tashkent')::date
      AND NOT EXISTS (SELECT 1 FROM users u JOIN teacher_subjects ts ON ts.teacher_id=u.id
        WHERE u.id=sub.teacher_id AND u.role IN ('TEACHER','STAFF') AND u.status='ACTIVE' AND u.archived_at IS NULL AND ts.subject_id=source.subject_id)
    ORDER BY code,label LIMIT 500`
  return json({ issues, limit: 500 })
}

export async function archivedUsers(request: Request) {
  const auth = await operationsAuth(request, ['ADMIN'])
  if ('response' in auth) return auth.response
  const rows = await db()`SELECT id, username, full_name, role, archived_at FROM users WHERE archived_at IS NOT NULL ORDER BY full_name,id LIMIT 500 OFFSET ${pageOffset(request,500)}`
  return json({ users: rows.map(row => ({ ...row, canRestore: !String(row.username).startsWith('deleted.') && (row.role !== 'ADMIN' || auth.session.user.isSuperAdmin) })) })
}

export async function archiveAccount(request: Request, id: string, restore: boolean) {
  const auth = await operationsAuth(request, ['ADMIN'])
  if ('response' in auth) return auth.response
  const parsed = z.object({ confirm: z.literal(true) }).safeParse(await boundedBody(request, 1000))
  if (!parsed.success) return failure(400, 'Amalni tasdiqlang.', 'CONFIRM_REQUIRED')
  try {
    await db().begin(async tx => {
    await assertLiveSession(tx, auth.session, ['ADMIN'])
      await tx`SELECT pg_advisory_xact_lock(360002)`
      const [actor] = await tx`SELECT * FROM users WHERE id=${auth.session.user.id} AND role='ADMIN' AND status='ACTIVE' AND archived_at IS NULL FOR UPDATE`
      const [target] = await tx`SELECT * FROM users WHERE id=${id} FOR UPDATE`
      if (!target) throw new Error('ACCOUNT_NOT_FOUND')
      if (!actor || !canDeleteAccount({ id: actor.id, role: actor.role, isSuperAdmin: actor.is_super_admin }, { id: target.id, role: target.role, isSuperAdmin: target.is_super_admin })) throw new Error('ACCOUNT_FORBIDDEN')
      if (restore && String(target.username).startsWith('deleted.')) throw new Error('LEGACY_DELETED')
      if (restore && target.role === 'STUDENT') {
        const [classRow] = await tx`SELECT 1 FROM classes WHERE id=${target.class_id} AND is_active`
        if (!classRow) throw new Error('INACTIVE_CLASS')
      }
      if (!restore) {
        await lockAccountChange(tx, actor.id, id, true)
        const [scheduled] = await tx`SELECT EXISTS (SELECT 1 FROM timetable_entries WHERE teacher_id=${id} OR co_teacher_id=${id}) OR EXISTS (SELECT 1 FROM club_schedule_entries WHERE teacher_id=${id} AND is_active) OR EXISTS(SELECT 1 FROM lesson_substitutions WHERE teacher_id=${id} AND lesson_date >= (NOW() AT TIME ZONE 'Asia/Tashkent')::date) AS used`
        if (scheduled.used) throw new Error('TEACHER_IN_SCHEDULE')
      }
      if (restore === (target.archived_at == null)) return
      await tx`UPDATE users SET archived_at=${restore ? null : new Date()}, status=${restore ? 'ACTIVE' : 'INACTIVE'}, updated_at=NOW() WHERE id=${id}`
      await tx`DELETE FROM sessions WHERE user_id=${id}`
      await audit({ actorId: actor.id, action: restore ? 'USER_RESTORED' : 'USER_ARCHIVED', targetType: 'USER', targetId: id, metadata: { before: target.status, after: restore ? 'ACTIVE' : 'INACTIVE' } }, tx)
    })
  } catch (error) {
    const denied = accountError(error); if (denied) return denied
    if ((error as Error).message === 'LEGACY_DELETED') return failure(409, 'Oldingi o‘chirishda login o‘zgartirilgan. Avval administrator bilan identifikatsiyani tiklash kerak.', 'LEGACY_DELETED')
    if ((error as Error).message === 'INACTIVE_CLASS') return failure(409, 'O‘quvchining sinfi faol emas. Bitiruvchini avtomatik faollashtirib bo‘lmaydi.', 'INACTIVE_CLASS')
    throw error
  }
  invalidateCache('public-site')
  invalidateLeagueCache()
  return json({ message: restore ? 'Akkaunt qayta faollashtirildi.' : 'Akkaunt arxivlandi. Ma’lumotlari saqlandi.' })
}

// Only the owner sees their sessions; hashes used as opaque row IDs are never credentials.
export async function accountSessions(request: Request, id?: string) {
  const auth = await operationsAuth(request)
  if ('response' in auth) return auth.response
  const rows = await db()`SELECT token_hash, user_agent, ip_address, created_at, last_seen_at, expires_at FROM sessions
    WHERE user_id=${auth.session.user.id} AND expires_at>NOW() AND idle_expires_at>NOW() ORDER BY last_seen_at DESC`
  const publicId = (token: string) => sha256(`session-list:${token}`)
  // DELETE /account/sessions — sign out every other device, keep this one.
  if (request.method === 'DELETE' && !id) {
    const closed = await db().begin(async tx => {
      await assertLiveSession(tx, auth.session, undefined)
      const removed = await tx`DELETE FROM sessions WHERE user_id=${auth.session.user.id} AND token_hash<>${auth.session.tokenHash} RETURNING 1`
      await audit({ actorId: auth.session.user.id, action: 'SESSIONS_REVOKED_OTHERS', targetType: 'SESSION', metadata: { count: removed.length } }, tx)
      return removed.length
    })
    return json({ closed })
  }
  if (request.method === 'DELETE') {
    const row = rows.find(row => publicId(row.token_hash) === id)
    if (!row) return failure(404, 'Sessiya topilmadi.', 'NOT_FOUND')
    await db().begin(async tx => {
    await assertLiveSession(tx, auth.session, undefined)
      await tx`DELETE FROM sessions WHERE token_hash=${row.token_hash} AND user_id=${auth.session.user.id}`
      await audit({ actorId: auth.session.user.id, action: 'SESSION_REVOKED', targetType: 'SESSION', targetId: id }, tx)
    })
    return json({ current: row.token_hash === auth.session.tokenHash })
  }
  return json({ sessions: rows.map(row => ({ id: publicId(row.token_hash), userAgent: row.user_agent, ip: row.ip_address, createdAt: row.created_at, lastSeenAt: row.last_seen_at, current: row.token_hash === auth.session.tokenHash })) })
}

export async function auditHistory(request: Request) {
  const auth = await operationsAuth(request, ['ADMIN'])
  if ('response' in auth) return auth.response
  const rows = await db()`SELECT a.id, a.action, a.target_type, a.target_id, a.created_at, a.result,
    COALESCE(u.username,'system') AS actor, a.metadata->'changes' AS changes
    FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 200 OFFSET ${pageOffset(request,200)}`
  return json({ entries: rows })
}

/** An administrator signs a person out on every device (lost phone, shared computer). */
export async function forceLogout(request: Request, userId: string) {
  const auth = await operationsAuth(request, ['ADMIN'])
  if ('response' in auth) return auth.response
  const closed = await db().begin(async tx => {
    await assertLiveSession(tx, auth.session, ['ADMIN'])
    const [target] = await tx`SELECT id FROM users WHERE id=${userId}`
    if (!target) return null
    const removed = await tx`DELETE FROM sessions WHERE user_id=${userId} AND token_hash<>${auth.session.tokenHash} RETURNING 1`
    await audit({ actorId: auth.session.user.id, action: 'SESSIONS_FORCE_LOGOUT', targetType: 'USER', targetId: userId, metadata: { count: removed.length } }, tx)
    return removed.length
  })
  if (closed === null) return failure(404, 'Foydalanuvchi topilmadi.', 'NOT_FOUND')
  return json({ closed, message: closed ? `${closed} ta sessiya yopildi.` : 'Ochiq sessiya yo‘q edi.' })
}
