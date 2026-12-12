import { currentSchool, PRIMARY_SCHOOL_ID } from "./school-scope"
import { reauthenticateUser as reauthenticate } from './reauth-policy'
import { validateMfaRecovery } from './mfa-handlers'
import { normalizeAcademicYear } from '../../shared/school-date'
import { createHash, randomUUID } from 'node:crypto'
import { gzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { z } from 'zod'
import type { TransactionSql } from 'postgres'
import { AccessError, assertLiveSession, audit, clientIp, db, failure, json, requireSession, verifyCsrf, type Session } from './server'
import { deleteStoredImage, readStoredImage, restoreStoredImage } from './media-handlers'
import { CHUNK_BYTES, MAX_RECOVERY_BYTES, hasRecoveryAdmin, mediaReferences, normalizeRecoveryUsers, recoverySchema, recoveryTables, replaceMedia, type RecoveryData } from './recovery-format'

const zip = promisify(gzip)
const unzip = promisify(gunzip)

async function availableTables(sql: any) {
  const result: Record<string,string> = {}
  for (const [key,table] of Object.entries(recoveryTables)) {
    const [row] = await sql`SELECT to_regclass(${table}) IS NOT NULL AS present`
    if (row.present) result[key]=table
  }
  return result
}

async function authAdmin(request: Request) {
  const auth = await requireSession(request, ['ADMIN'])
  if ('response' in auth) return auth
  if (request.method !== 'GET' && !verifyCsrf(request, auth.session)) return { response: failure(403, 'Xavfsizlik tekshiruvi muvaffaqiyatsiz.', 'INVALID_CSRF') } as const
  return auth
}

async function readBody(request: Request, limit = 800_000) {
  // Count actual bytes, including requests without Content-Length.
  if (!request.body) return null
  const reader = request.body.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > limit) { await reader.cancel(); return null }
      parts.push(value)
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'))
  } catch { return null } finally { reader.releaseLock() }
}


export async function recoveryData(session?: Session, verifiedHash?: string) {
  const owner=randomUUID()
  let keys: string[]=[]
  try {
    const data=await db().begin(async sql=>{
      if(session){
        await assertLiveSession(sql,session,['ADMIN'])
        const [actor]=await sql`SELECT password_hash FROM users WHERE id=${session.user.id}`
        if(actor.password_hash!==verifiedHash)throw new AccessError(403,'SESSION_CHANGED','Parol yoki sessiya o‘zgargan.')
      }
      const tables=await availableTables(sql)
      await sql.unsafe(`LOCK TABLE ${Object.values(tables).join(',')} IN SHARE MODE`)
      const data={} as RecoveryData
      for(const [key,table] of Object.entries(recoveryTables))data[key as keyof RecoveryData]=tables[key]?Array.from(await sql.unsafe(`SELECT * FROM ${table}`)):[]
      if(Buffer.byteLength(JSON.stringify(data))>MAX_RECOVERY_BYTES)throw new Error('Backup too large')
      keys=[...mediaReferences(data)]
      for(const key of keys)await sql`INSERT INTO media_leases(owner,media_key,expires_at) VALUES(${owner},${key},NOW()+INTERVAL '15 minutes')`
      return data
    })
    // Immutable image keys are leased; no business table locks during network I/O.
    const media: Record<string,{data:string;contentType:string}>={}
    let size=Buffer.byteLength(JSON.stringify(data))
    for(let offset=0;offset<keys.length;offset+=4){
      const batch=await Promise.all(keys.slice(offset,offset+4).map(async key=>({key,image:await readStoredImage(key)})))
      for(const {key,image} of batch){media[key]=image;size+=image.data.length}
      if(size>MAX_RECOVERY_BYTES)throw new Error('Backup too large')
    }
    return Buffer.from(JSON.stringify({format:'intilschool-recovery-backup',schemaVersion:2,schoolId:currentSchool().id,exportedAt:new Date().toISOString(),data,media}))
  } finally {
    await db()`DELETE FROM media_leases WHERE owner=${owner} OR expires_at<NOW()`
    for(const key of keys)await deleteStoredImage(key)
  }
}

async function newTransfer(session: Session, direction: 'UPLOAD' | 'DOWNLOAD', count: number) {
  const ownerId=session.user.id
  const id = randomUUID()
  const sql = db()
  await sql`DELETE FROM recovery_transfers WHERE expires_at < NOW()`
  await sql.begin(async (tx) => {
    await assertLiveSession(tx,session,['ADMIN'])
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`recovery:${ownerId}`}, 0))`
    const [state] = await tx`SELECT COUNT(*)::int AS count FROM recovery_transfers WHERE owner_id = ${ownerId}`
    if (Number(state.count) >= 3) throw new Error('Bir vaqtda ko‘pi bilan 3 ta backup uzatish mumkin. Oldingisini yakunlang.')
    await tx`INSERT INTO recovery_transfers (id, owner_id, direction, chunk_count) VALUES (${id}, ${ownerId}, ${direction}, ${count})`
  })
  return id
}

export async function exportRecoveryBackup(request: Request, context: unknown) {
  const auth = await authAdmin(request)
  if ('response' in auth) return auth.response
  const input = await readBody(request)
  const verifiedHash = await reauthenticate(auth.session.user.id, input?.currentPassword)
  if (!verifiedHash) return failure(403, 'Amaldagi admin paroli noto‘g‘ri.', 'INVALID_CURRENT_PASSWORD')
  try {
    const compressed = await zip(await recoveryData(auth.session, verifiedHash))
    const count = Math.ceil(compressed.byteLength / CHUNK_BYTES)
    if (count > 256) return failure(413, 'Backup juda katta.', 'BACKUP_TOO_LARGE')
    const id = await newTransfer(auth.session, 'DOWNLOAD', count)
    try {
      for (let index = 0; index < count; index++) await db()`INSERT INTO recovery_chunks (transfer_id, chunk_index, payload) VALUES (${id}, ${index}, ${compressed.subarray(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES)})`
    } catch (error) { await db()`DELETE FROM recovery_transfers WHERE id = ${id}`; throw error }
    await audit({ actorId: auth.session.user.id, action: 'RECOVERY_BACKUP_EXPORTED', targetType: 'BACKUP', ipAddress: clientIp(request, context) })
    return json({ transferId: id, chunkCount: count, bytes: compressed.byteLength, filename: `intilschool-recovery-${new Date().toISOString().slice(0, 10)}.json.gz` })
  } catch (error) {
    if(error instanceof AccessError)throw error
    console.error('Recovery export failed', error)
    return failure(409, 'Backup tayyorlanmadi. Rasmlar mavjudligini va uzatish hajmini tekshiring.', 'BACKUP_EXPORT_FAILED')
  }
}

export async function beginRecoveryUpload(request: Request) {
  const auth = await authAdmin(request)
  if ('response' in auth) return auth.response
  if ((!auth.session.user.isSuperAdmin && currentSchool().schema === "public")) return failure(403, 'Butun bazani almashtirishni faqat bosh admin bajaradi.', 'SUPER_ADMIN_REQUIRED')
  const parsed = z.object({ chunkCount: z.number().int().min(1).max(256) }).safeParse(await readBody(request))
  if (!parsed.success) return failure(400, 'Backup hajmi noto‘g‘ri.', 'INVALID_BACKUP_FILE')
  try { return json({ transferId: await newTransfer(auth.session, 'UPLOAD', parsed.data.chunkCount) }) }
  catch(error) { if(error instanceof AccessError)throw error; return failure(409, 'Avval boshlangan backup uzatishini yakunlang.', 'TRANSFER_LIMIT') }
}

export async function recoveryChunk(request: Request, id: string, index: number) {
  const auth = await authAdmin(request)
  if ('response' in auth) return auth.response
  const [transfer] = await db()`SELECT * FROM recovery_transfers WHERE id = ${id} AND owner_id = ${auth.session.user.id} AND expires_at > NOW()`
  if (!transfer || !Number.isInteger(index) || index < 0 || index >= Number(transfer.chunk_count)) return failure(404, 'Backup uzatishi topilmadi.', 'TRANSFER_NOT_FOUND')
  if (request.method === 'GET' && transfer.direction === 'DOWNLOAD') {
    const [chunk] = await db()`SELECT payload FROM recovery_chunks WHERE transfer_id = ${id} AND chunk_index = ${index}`
    return chunk ? json({ data: Buffer.from(chunk.payload).toString('base64') }) : failure(404, 'Backup qismi topilmadi.', 'CHUNK_NOT_FOUND')
  }
  if (request.method === 'PUT' && transfer.direction === 'UPLOAD' && (auth.session.user.isSuperAdmin || currentSchool().schema !== "public")) {
    const parsed = z.object({ data: z.string().max(700_000).regex(/^[A-Za-z0-9+/]*={0,2}$/) }).safeParse(await readBody(request))
    if (!parsed.success) return failure(400, 'Backup qismi noto‘g‘ri.', 'INVALID_CHUNK')
    const bytes = Buffer.from(parsed.data.data, 'base64')
    if (!bytes.length || bytes.length > CHUNK_BYTES) return failure(400, 'Backup qismi hajmi noto‘g‘ri.', 'INVALID_CHUNK')
    await db()`INSERT INTO recovery_chunks (transfer_id, chunk_index, payload) VALUES (${id}, ${index}, ${bytes}) ON CONFLICT (transfer_id, chunk_index) DO UPDATE SET payload = EXCLUDED.payload`
    return json({ saved: true })
  }
  return failure(403, 'Bu amal ruxsat etilmagan.', 'FORBIDDEN')
}

export async function removeRecoveryTransfer(request: Request, id: string) {
  const auth = await authAdmin(request)
  if ('response' in auth) return auth.response
  await db()`DELETE FROM recovery_transfers WHERE id = ${id} AND owner_id = ${auth.session.user.id}`
  return json({ removed: true })
}

async function restoreTable(sql: TransactionSql, table: string, rows: Record<string, unknown>[]) {
  // Insert only supplied columns so old backups receive new-column defaults.
  const columns = new Set((await sql`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ${table}`).map((r) => String(r.column_name)))
  const groups = new Map<string, Record<string, unknown>[]>()
  for (const row of rows) {
    const keys = Object.keys(row).sort()
    if (!keys.length || keys.some((key) => !columns.has(key))) throw new Error('Unknown backup column')
    const key = keys.join(',')
    const group = groups.get(key) ?? []
    group.push(row); groups.set(key, group)
  }
  for (const [keys, group] of groups) {
    const selected = keys.split(',').map((key) => `"${key.replaceAll('"', '""')}"`).join(',')
    for (let offset = 0; offset < group.length; offset += 250) {
      await sql.unsafe(`INSERT INTO ${table} (${selected}) SELECT ${selected} FROM jsonb_populate_recordset(NULL::${table}, $1::text::jsonb)`, [JSON.stringify(group.slice(offset, offset + 250))])
    }
  }
}

export async function restoreRecoveryBackup(request: Request, context: unknown) {
  const auth = await authAdmin(request)
  if ('response' in auth) return auth.response
  if ((!auth.session.user.isSuperAdmin && currentSchool().schema === "public")) return failure(403, 'Butun bazani almashtirishni faqat bosh admin bajaradi.', 'SUPER_ADMIN_REQUIRED')
  const input = await readBody(request, 26 * 1024 * 1024)
  if (input?.confirmation !== 'TIKLASH') return failure(400, 'Tiklashni tasdiqlang.', 'CONFIRMATION_REQUIRED')
  const verifiedHash = await reauthenticate(auth.session.user.id, input?.currentPassword)
  if (!verifiedHash) return failure(403, 'Amaldagi admin paroli noto‘g‘ri.', 'INVALID_CURRENT_PASSWORD')
  const verifyOnly=new URL(request.url).pathname.endsWith('/verify')
  let checksum='',sourceYear=''
  const newImages: string[] = []
  let committed = false
  try {
    let backup: unknown = input.backup
    if (input.transferId) {
      if (!z.string().uuid().safeParse(input.transferId).success) throw new Error('Invalid transfer')
      const [transfer] = await db()`SELECT * FROM recovery_transfers WHERE id = ${input.transferId} AND owner_id = ${auth.session.user.id} AND direction = 'UPLOAD' AND expires_at > NOW()`
      const chunks = await db()`SELECT chunk_index, payload FROM recovery_chunks WHERE transfer_id = ${input.transferId} ORDER BY chunk_index`
      if (!transfer || chunks.length !== Number(transfer.chunk_count) || chunks.some((c, i) => Number(c.chunk_index) !== i)) throw new Error('Incomplete upload')
      const bytes = Buffer.concat(chunks.map((c) => Buffer.from(c.payload)))
      const raw = bytes[0] === 31 && bytes[1] === 139 ? await unzip(bytes, { maxOutputLength: MAX_RECOVERY_BYTES }) : bytes
      if (raw.byteLength > MAX_RECOVERY_BYTES) throw new Error('Backup too large')
      checksum=createHash('sha256').update(bytes).digest('hex')
      backup = JSON.parse(raw.toString('utf8'))
    }
    const parsed = recoverySchema.parse(backup)
    if ((parsed.schoolId ?? PRIMARY_SCHOOL_ID) !== currentSchool().id) throw new Error('Backup belongs to another school')
    const data = parsed.data as RecoveryData
    // Old archives may contain staff/teacher XP; keep it as revoked history.
    const studentIds = new Set(data.users.filter(user => user.role === 'STUDENT').map(user => user.id))
    data.achievements = data.achievements.map(row => row.status === 'APPROVED' && !studentIds.has(row.student_id)
      ? { ...row, status: 'REVOKED', revoked_at: new Date().toISOString(), revoke_reason: 'XP faqat o‘quvchilar uchun.' } : row)
    sourceYear=normalizeAcademicYear(String(data.school[0]?.academic_year??''))
    checksum ||= createHash('sha256').update(JSON.stringify(parsed)).digest('hex')
    data.users = normalizeRecoveryUsers(data.users)
    if (!hasRecoveryAdmin(data.users) || data.school.length !== 1) throw new Error('Valid admin and one school required')
    validateMfaRecovery(data.adminMfa)
    const replacements = new Map<string, string>()
    for (const key of mediaReferences(data)) {
      // v1 has no embedded media: it is usable only while its source file exists.
      const image = parsed.media[key] ?? await readStoredImage(key)
      // Every namespace mediaReferences() collects, certificates included.
      if (!/^media\/(news|podcasts|team|achievements|requests|certificates)\/[0-9a-f-]+\.(jpg|png|webp)$/i.test(key)) throw new Error('Invalid image key')
      const restored = await restoreStoredImage(key, image)
      replacements.set(key, restored)
      if (restored.startsWith('media/')) newImages.push(restored)
    }
    replaceMedia(data, replacements)
    await db().begin(async (sql) => {
      await sql`SELECT pg_advisory_xact_lock(360002)`
      const tables=await availableTables(sql)
      for(const key of Object.keys(recoveryTables)) if(!tables[key] && data[key as keyof RecoveryData].length) throw new Error('Migrate target schema before restore')
      await sql.unsafe(`LOCK TABLE ${Object.values(tables).join(',')} IN ACCESS EXCLUSIVE MODE`)
      const [actor] = await sql`SELECT password_hash FROM users WHERE id = ${auth.session.user.id} AND (is_super_admin = TRUE OR ${currentSchool().schema !== 'public'}) AND role='ADMIN' AND status = 'ACTIVE' AND archived_at IS NULL`
      const [liveSession] = await sql`SELECT 1 FROM sessions WHERE token_hash = ${auth.session.tokenHash} AND user_id = ${auth.session.user.id} AND expires_at > NOW() AND idle_expires_at > NOW() FOR UPDATE`
      if (!actor || !liveSession || actor.password_hash !== verifiedHash) throw new Error('Admin session changed')
      const [maintenance] = await sql`SELECT * FROM platform_settings WHERE singleton = TRUE`
      // Audit is operational history, not part of the user-supplied backup.
      // Preserve it server-side, including actors no longer in the restored DB.
      await sql.unsafe('LOCK TABLE audit_logs, backups IN ACCESS EXCLUSIVE MODE')
      await sql.unsafe(`CREATE TEMP TABLE recovery_audit_history ON COMMIT DROP AS
        SELECT log.*, actor.username AS actor_username FROM audit_logs log LEFT JOIN users actor ON actor.id = log.actor_id`)
      await sql.unsafe('CREATE TEMP TABLE recovery_backup_history ON COMMIT DROP AS SELECT * FROM backups')
      await sql.unsafe('SET CONSTRAINTS ALL DEFERRED')
      await sql.unsafe(`TRUNCATE TABLE ${Object.values(tables).join(',')} RESTART IDENTITY CASCADE`)
      // Constraints and timetable triggers stay enabled throughout restoration.
      for (const [key, table] of Object.entries(recoveryTables)) {
        if (key !== 'platformSettings' && tables[key]) await restoreTable(sql, table, data[key as keyof RecoveryData])
      }
      const setting = maintenance ?? data.platformSettings[0] ?? { singleton: true, maintenance_enabled: false }
      await restoreTable(sql, 'platform_settings', [{ ...setting, updated_by: null }])
      await sql.unsafe(`INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, result, ip_address, metadata, created_at)
        SELECT history.id, actor.id, history.action, history.target_type, history.target_id, history.result, history.ip_address,
        history.metadata || jsonb_build_object('originalActorId', COALESCE(history.metadata->'originalActorId', to_jsonb(history.actor_id)), 'originalActorUsername', COALESCE(history.metadata->'originalActorUsername', to_jsonb(history.actor_username))), history.created_at
        FROM recovery_audit_history history LEFT JOIN users actor ON actor.id = history.actor_id`)
      await sql.unsafe(`SELECT setval(pg_get_serial_sequence('audit_logs','id'), COALESCE((SELECT MAX(id) FROM audit_logs), 0) + 1, FALSE)`)
      await sql.unsafe(`INSERT INTO backups SELECT history.* FROM recovery_backup_history history JOIN users actor ON actor.id = history.requested_by`)
      await sql.unsafe(`INSERT INTO audit_logs (action, target_type, target_id, result, metadata, created_at)
        SELECT 'BACKUP_HISTORY_PRESERVED', 'BACKUP', history.id::text, 'SUCCESS', to_jsonb(history), history.created_at
        FROM recovery_backup_history history WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = history.requested_by)`)
      const [conflict] = await sql`SELECT EXISTS (
        SELECT 1 FROM club_schedule_entries club JOIN timetable_entries lesson
          ON lesson.weekday = club.weekday AND (lesson.class_id = club.class_id OR lesson.teacher_id = club.teacher_id OR lesson.co_teacher_id = club.teacher_id)
        JOIN time_slots slot ON slot.id = lesson.time_slot_id
        WHERE club.is_active AND club.start_time < COALESCE(lesson.custom_end_time, slot.end_time) AND club.end_time > COALESCE(lesson.custom_start_time, slot.start_time)
      ) OR EXISTS (
        SELECT 1 FROM club_schedule_entries a JOIN club_schedule_entries b ON a.id < b.id AND a.weekday = b.weekday
        AND (a.teacher_id = b.teacher_id OR a.class_id = b.class_id) AND a.start_time < b.end_time AND a.end_time > b.start_time
        WHERE a.is_active AND b.is_active
      ) AS invalid`
      if (conflict.invalid) throw new Error('Conflicting club schedule')
      await sql.unsafe('SET CONSTRAINTS ALL IMMEDIATE')
      if(verifyOnly)throw new Error('VERIFIED_ONLY')
      await sql`INSERT INTO audit_logs (actor_id, action, target_type, result, ip_address, metadata)
        VALUES (NULL, 'RECOVERY_BACKUP_RESTORED', 'BACKUP', 'SUCCESS', ${clientIp(request, context)}, ${sql.json({ restoredBy: auth.session.user.username, exportedAt: parsed.exportedAt })})`
    })
    committed = true
    if (input.transferId) await db()`DELETE FROM recovery_transfers WHERE id = ${input.transferId}`.catch(() => {})
    return json({ message: 'Backup rasmlari bilan tiklandi. Texnik tanaffus holati saqlandi. admin login bilan qayta kiring.' })
  } catch (error) {
    if (!committed) for (const key of newImages) await deleteStoredImage(key)
    if(verifyOnly && (error as Error).message==='VERIFIED_ONLY'){
      await db()`INSERT INTO backup_verifications(checksum,verified_by,source_year) VALUES(${checksum},${auth.session.user.id},${sourceYear})
        ON CONFLICT(checksum) DO UPDATE SET verified_at=NOW(),verified_by=EXCLUDED.verified_by,source_year=EXCLUDED.source_year`
      if(input.transferId)await db()`DELETE FROM recovery_transfers WHERE id=${input.transferId}`
      return json({checksum,message:'Fayl to‘liq tiklash tekshiruvidan o‘tdi. Joriy ma’lumotlar o‘zgarmadi.'})
    }
    console.error('Recovery restore rejected', error)
    // The administrator cannot fix what the message does not name.
    const reason = String((error as Error)?.message ?? '')
    const explained =
      reason === 'Conflicting club schedule' ? 'Backupdagi to‘garak jadvalida to‘qnashuv bor: bitta ustoz yoki sinf bir vaqtda ikki joyda. To‘garak vaqtlarini to‘g‘rilab, yangi backup oling.'
      : reason === 'Backup belongs to another school' ? 'Bu backup boshqa maktabniki. O‘z maktabingiz backupini tanlang.'
      : reason === 'Valid admin and one school required' ? 'Backupda bosh administrator yoki maktab yozuvi yo‘q. Fayl to‘liq emas.'
      : reason === 'Migrate target schema before restore' ? 'Baza tuzilmasi backupdan eski. Avval yangilanishlarni qo‘llang (npm run db:migrate), keyin tiklang.'
      : reason === 'Admin session changed' ? 'Kirish ma’lumotlaringiz o‘zgardi. Qaytadan kiring va tiklashni boshidan bajaring.'
      : reason === 'Backup too large' ? 'Backup hajmi ruxsat etilganidan katta.'
      : reason === 'Incomplete upload' || reason === 'Invalid transfer' ? 'Fayl to‘liq yuklanmadi. Qaytadan urinib ko‘ring.'
      : reason === 'Unknown backup column' || reason === 'Invalid image key' ? 'Backup fayli buzilgan yoki boshqa versiyadan. Boshqa nusxani sinab ko‘ring.'
      : 'Backup tiklanmadi: fayl, bog‘lanishlar, jadval yoki admin ma’lumotlari noto‘g‘ri. Mavjud baza saqlandi.'
    return failure(400, explained, 'RESTORE_FAILED')
  }
}

export async function verifiedBackups(request:Request){
  const auth=await authAdmin(request);if('response'in auth)return auth.response
  return json({verifications:await db()`SELECT checksum,source_year,verified_at FROM backup_verifications WHERE verified_at>NOW()-INTERVAL '24 hours' ORDER BY verified_at DESC`})
}
