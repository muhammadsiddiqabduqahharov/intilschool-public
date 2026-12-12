// O‘CHIRILGAN (ikki bosqichli himoya kerak emas): /account/mfa manzili routes.ts da izohga olingan, kirishda kod so‘ralmaydi.
// Bu fayldan faqat validateMfaRecovery ishlatiladi — eski backuplardagi admin_mfa jadvalini tekshirish uchun.
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { z } from 'zod'
import type { TransactionSql } from 'postgres'
import { AccessError, assertLiveSession, audit, constantEqual, db, failure, getSession, json, mfaConfigured, sha256, verifyCsrf } from './server'
import { boundedBody } from './operations-common'
import { reauthenticateUser, reserveSecurityAttempt } from './reauth-policy'

export { mfaConfigured } from './server'
function encryptionKey() {
  if(!mfaConfigured())throw new AccessError(503,'MFA_NOT_CONFIGURED','Administrator MFA kaliti serverda sozlanmagan.')
  return Buffer.from(process.env.MFA_ENCRYPTION_KEY!, 'hex')
}
export function totp(secret: Buffer, counter: number, digits=6) {
  const moving=Buffer.alloc(8); moving.writeBigUInt64BE(BigInt(counter))
  const hash=createHmac('sha1',secret).update(moving).digest()
  const offset=hash[hash.length-1]&15
  return String((hash.readUInt32BE(offset)&0x7fffffff)%10**digits).padStart(digits,'0')
}
function base32(bytes:Buffer) {
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';let bits=0,value=0,result=''
  for(const byte of bytes){value=(value<<8)|byte;bits+=8;while(bits>=5){bits-=5;result+=alphabet[(value>>>bits)&31]}}
  if(bits)result+=alphabet[(value<<(5-bits))&31]
  return result
}
function seal(secret:Buffer, userId:string) {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',encryptionKey(),iv)
  cipher.setAAD(Buffer.from(userId))
  return Buffer.concat([iv,cipher.update(secret),cipher.final(),cipher.getAuthTag()]).toString('base64')
}
function unseal(value:string,userId:string){
  const bytes=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',encryptionKey(),bytes.subarray(0,12))
  cipher.setAAD(Buffer.from(userId));cipher.setAuthTag(bytes.subarray(-16))
  return Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()])
}
export function validateMfaRecovery(rows: Record<string, unknown>[]) {
  for (const row of rows) {
    if (!row.enabled) continue
    if (typeof row.user_id !== 'string' || typeof row.encrypted_secret !== 'string'
      || unseal(row.encrypted_secret,row.user_id).length !== 20
      || !Array.isArray(row.recovery_hashes) || row.recovery_hashes.some(hash=>typeof hash!=='string'||! /^[a-f0-9]{64}$/.test(hash))) {
      throw new Error('Invalid MFA backup or encryption key')
    }
  }
}
export async function verifyMfa(userId:string, code:string, enrolling=false) {
  await reserveSecurityAttempt(`mfa:${userId}`)
  const valid=await db().begin(async tx=>{
    await tx`SELECT pg_advisory_xact_lock(360002)`
    return verifyMfaInTransaction(tx,userId,code,enrolling)
  })
  if(valid)await db()`DELETE FROM security_attempts WHERE key=${`mfa:${userId}`}`
  return valid
}

// The code, secret and the operation it authorizes share one transaction.
export async function verifyMfaInTransaction(tx:TransactionSql,userId:string,code:string,enrolling=false) {
    const [row]=await tx`SELECT * FROM admin_mfa WHERE user_id=${userId} FOR UPDATE`
    if(!row||(!row.enabled&&!enrolling))return false
    const recovery=Array.isArray(row.recovery_hashes)?row.recovery_hashes as string[]:[]
    const recoveryIndex=recovery.findIndex(hash=>constantEqual(hash,sha256(code.trim())))
    if(row.enabled&&recoveryIndex>=0){
      recovery.splice(recoveryIndex,1)
      await tx`UPDATE admin_mfa SET recovery_hashes=${tx.json(recovery)} WHERE user_id=${userId}`
      return true
    }
    if(!/^\d{6}$/.test(code))return false
    const secret=unseal(row.encrypted_secret,userId),counter=Math.floor(Date.now()/30000)
    for(const step of [counter-1,counter,counter+1]){
      if(step>Number(row.last_counter)&&constantEqual(totp(secret,step),code)){
        await tx`UPDATE admin_mfa SET last_counter=${step} WHERE user_id=${userId}`
        return true
      }
    }
    return false
}
export async function accountMfa(request:Request){
  const session=await getSession(request)
  if(!session||session.user.role!=='ADMIN')return failure(403,'Faqat administrator uchun.','FORBIDDEN')
  if(session.user.mustChangePassword)return failure(428,'Avval vaqtinchalik parolni almashtiring.','PASSWORD_CHANGE_REQUIRED')
  const [row]=await db()`SELECT enabled FROM admin_mfa WHERE user_id=${session.user.id}`
  if(request.method==='GET')return json({configured:mfaConfigured(),enabled:Boolean(row?.enabled)})
  if(!verifyCsrf(request,session))return failure(403,'Xavfsizlik tekshiruvi muvaffaqiyatsiz.','INVALID_CSRF')
  const parsed=z.object({action:z.enum(['begin','confirm']),currentPassword:z.string().max(256),code:z.string().max(100).default('')}).safeParse(await boundedBody(request,2000))
  if(!parsed.success)return failure(400,'Ma’lumotlarni tekshiring.','VALIDATION_ERROR')
  const verifiedHash=await reauthenticateUser(session.user.id,parsed.data.currentPassword)
  if(!verifiedHash)return failure(403,'Amaldagi parol noto‘g‘ri.','INVALID_CURRENT_PASSWORD')
  if(parsed.data.action==='confirm')await reserveSecurityAttempt(`mfa:${session.user.id}`)
  return db().begin(async tx=>{
  await assertLiveSession(tx,session,['ADMIN'])
  const [actor]=await tx`SELECT password_hash FROM users WHERE id=${session.user.id}`
  if(actor.password_hash!==verifiedHash)throw new AccessError(403,'SESSION_CHANGED','Parol yoki sessiya o‘zgargan. Qayta kiring.')
  const [current]=await tx`SELECT enabled FROM admin_mfa WHERE user_id=${session.user.id} FOR UPDATE`
  if(current?.enabled)return failure(409,'MFA allaqachon yoqilgan.','MFA_ENABLED')
  if(parsed.data.action==='begin'){
    const secret=randomBytes(20),encrypted=seal(secret,session.user.id)
    const changed=await tx`INSERT INTO admin_mfa(user_id,encrypted_secret) VALUES(${session.user.id},${encrypted})
      ON CONFLICT(user_id) DO UPDATE SET encrypted_secret=EXCLUDED.encrypted_secret,last_counter=-1 WHERE NOT admin_mfa.enabled RETURNING user_id`
    if(!changed.length)return failure(409,'MFA holati o‘zgardi.','MFA_ENABLED')
    const encoded=base32(secret)
    return json({secret:encoded,uri:`otpauth://totp/INTILSCHOOL:${encodeURIComponent(session.user.username)}?secret=${encoded}&issuer=INTILSCHOOL&algorithm=SHA1&digits=6&period=30`})
  }
  if(!await verifyMfaInTransaction(tx,session.user.id,parsed.data.code,true))return failure(400,'Tasdiqlash kodi noto‘g‘ri yoki ishlatilgan.','INVALID_MFA')
  const recoveryCodes=Array.from({length:10},()=>randomBytes(12).toString('hex'))
    await tx`UPDATE admin_mfa SET enabled=TRUE,recovery_hashes=${tx.json(recoveryCodes.map(sha256))} WHERE user_id=${session.user.id}`
    await tx`DELETE FROM security_attempts WHERE key=${`mfa:${session.user.id}`}`
    await tx`DELETE FROM sessions WHERE user_id=${session.user.id} AND token_hash<>${session.tokenHash}`
    await audit({actorId:session.user.id,action:'MFA_ENABLED',targetType:'USER',targetId:session.user.id},tx)
  return json({enabled:true,recoveryCodes})
  })
}
