import { shorthandSubject } from '../../shared/award-policy'
import { randomUUID } from "node:crypto"
import type { Row, TransactionSql } from "postgres"
import { z } from "zod"

import { MAX_IMAGE_DATA_URL_LENGTH } from "../../shared/image-limits"
import { dateOnly, schoolDate } from "../../shared/school-date"
import { EXPIRING_WINDOW_DAYS, MAX_CERTIFICATE_XP, MIN_REASON_LENGTH, addDays, defaultExpiry } from "../../shared/skills"
import { deleteStoredImage, persistDataImage, publicMediaPath } from "./media-handlers"
import { boundedBody, operationsAuth } from "./operations-common"
import { invalidateCache, invalidateLeagueCache } from "./response-cache"
import { hasTable } from "./schema-probe"
import { currentSchool } from "./school-scope"
import { AccessError, assertLiveSession, audit, clientIp, db, failure, isUniqueViolation, json, type SessionUser } from "./server"
import { csvResponse, jsonDownloadResponse } from "./export-utils"
import { CERTIFICATE_XP_RULE_ID, markCertificateRevoked, revokeXpEntry } from "./xp-ledger"
import {
  DEFAULT_XP_SCALES, certificateNeedsSubject, certificateRange, certificateXp, isValidCertificateResult, normalizeCertificateResult,
  resolveXpScale, validateXpScale, type XpScale,
} from "../../shared/certificate-xp"

/*
 * Who does what with a certificate:
 *   student's certificate → entered by the class teacher (sinf rahbari) or an admin,
 *                           approved by an admin or management;
 *   teacher's certificate → uploaded by the teacher or entered by an admin,
 *                           approved by an admin only.
 * Nobody approves a certificate they entered or that is their own. XP enters
 * the ledger only at approval (an admin's own entry counts as approved), and
 * a certificate reaches a profile only once verified.
 */

type Sql = ReturnType<typeof db>
type Holder = { id: string; role: string; classId: string | null; fullName: string }

const isManagement = (user: SessionUser) => user.role === "ADMIN" || user.role === "STAFF" || user.role === "COORDINATOR"
const isPrivileged = (user: SessionUser) => user.role === "ADMIN" || user.role === "COORDINATOR"

// Migrations only move forward, so each schema's readiness is cached per process.
const readySchemas = new Set<string>()
export async function certificatesReady() {
  const schema = currentSchool().schema
  if (readySchemas.has(schema)) return true
  if (!await hasTable("certificates")) return false
  const [row] = await db()`SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'certificates' AND column_name = 'holder_id'
  ) AS ready`
  if (row?.ready) {
    readySchemas.add(schema)
    return true
  }
  return false
}

const notReady = () => failure(503, "Sertifikatlar uchun 0024–0025 migratsiyalarini qo‘llash kerak.", "MIGRATION_REQUIRED")

async function loadHolder(sql: Sql | TransactionSql, holderId: string): Promise<Holder | null> {
  const [row] = await sql`SELECT id, role, class_id, full_name FROM users WHERE id = ${holderId} AND status = 'ACTIVE' AND archived_at IS NULL`
  if (!row || (row.role !== "STUDENT" && row.role !== "TEACHER")) return null
  return { id: String(row.id), role: String(row.role), classId: row.class_id ? String(row.class_id) : null, fullName: String(row.full_name) }
}

async function isHomeroomTeacherOf(sql: Sql | TransactionSql, teacherId: string, classId: string | null) {
  if (!classId) return false
  const [row] = await sql`SELECT 1 FROM classes WHERE id = ${classId} AND homeroom_teacher_id = ${teacherId} AND is_active`
  return Boolean(row)
}

async function canEnterFor(sql: Sql | TransactionSql, viewer: SessionUser, holder: Holder) {
  if (isPrivileged(viewer)) return true
  if (viewer.role !== "TEACHER") return false
  if (holder.role === "TEACHER") return holder.id === viewer.id
  return isHomeroomTeacherOf(sql, viewer.id, holder.classId)
}

function reviewRoles(holderRole: string) {
  return holderRole === "TEACHER" ? ["ADMIN", "COORDINATOR"] : ["ADMIN", "STAFF", "COORDINATOR"]
}

export function certificateSelect(sql: Sql | TransactionSql) {
  return sql`SELECT c.id, c.holder_id, holder.full_name AS holder_name, holder.role AS holder_role, cls.grade, cls.section,
      c.type_id, t.name AS type_name, t.code AS type_code, t.xp_scale, t.category, t.skill_id, c.subject_id, subj.name AS subject_name,
      c.title, c.issuer, c.result, c.credential_id,
      c.issued_on, c.expires_on, c.status, c.review_note, (c.image_url <> '') AS has_image,
      c.xp_suggested, c.xp_awarded, c.xp_note, c.achievement_id, c.revoke_reason, c.revoked_at,
      c.submitted_by, submitter.full_name AS submitted_by_name, reviewer.full_name AS reviewed_by_name, c.reviewed_at,
      revoker.full_name AS revoked_by_name, c.created_at
    FROM certificates c
    JOIN users holder ON holder.id = c.holder_id
    LEFT JOIN classes cls ON cls.id = holder.class_id
    JOIN certificate_types t ON t.id = c.type_id
    LEFT JOIN subjects subj ON subj.id = c.subject_id
    JOIN users submitter ON submitter.id = c.submitted_by
    LEFT JOIN users reviewer ON reviewer.id = c.reviewed_by
    LEFT JOIN users revoker ON revoker.id = c.revoked_by`
}

export function mapCertificate(row: Row) {
  const iso = (value: unknown) => (value ? new Date(String(value)).toISOString() : null)
  return {
    id: String(row.id),
    holderId: String(row.holder_id),
    holderName: String(row.holder_name),
    holderRole: String(row.holder_role),
    className: row.grade ? `${row.grade}-${row.section}` : null,
    typeId: String(row.type_id),
    typeName: String(row.type_name),
    category: String(row.category),
    skillId: row.skill_id ? String(row.skill_id) : null,
    title: String(row.title),
    issuer: String(row.issuer),
    result: String(row.result),
    typeCode: row.type_code ? String(row.type_code) : "",
    subjectId: row.subject_id ? String(row.subject_id) : null,
    subjectName: row.subject_name ? String(row.subject_name) : null,
    credentialId: String(row.credential_id),
    issuedOn: dateOnly(row.issued_on),
    expiresOn: row.expires_on ? dateOnly(row.expires_on) : null,
    status: String(row.status),
    reviewNote: String(row.review_note),
    hasImage: Boolean(row.has_image),
    // A certificate still waiting is judged by today's scale, whatever it was entered with.
    xpSuggested: row.status === "PENDING" && row.holder_role !== "TEACHER"
      ? certificateXp(resolveXpScale(String(row.type_code ?? ""), row.xp_scale), String(row.result), row.subject_name ? String(row.subject_name) : null) ?? Number(row.xp_suggested)
      : Number(row.xp_suggested),
    xpAwarded: row.xp_awarded == null ? null : Number(row.xp_awarded),
    xpNote: String(row.xp_note),
    achievementId: row.achievement_id ? String(row.achievement_id) : null,
    submittedById: String(row.submitted_by),
    submittedByName: String(row.submitted_by_name),
    reviewedByName: row.reviewed_by_name ? String(row.reviewed_by_name) : null,
    reviewedAt: iso(row.reviewed_at),
    revokedByName: row.revoked_by_name ? String(row.revoked_by_name) : null,
    revokedAt: iso(row.revoked_at),
    revokeReason: String(row.revoke_reason),
    createdAt: iso(row.created_at)!,
  }
}

/**
 * Rows a viewer may see. Management sees everything; a teacher sees their own
 * certificates, every state of their homeroom students' certificates, and the
 * verified ones of students they teach; a student sees only their verified ones.
 */
function visibleTo(sql: Sql | TransactionSql, viewer: SessionUser) {
  return sql`(
    ${isManagement(viewer)}
    OR (c.holder_id = ${viewer.id} AND (${viewer.role !== "STUDENT"} OR c.status = 'VERIFIED'))
    OR (${viewer.role === "TEACHER"} AND holder.role = 'STUDENT' AND (
      EXISTS (SELECT 1 FROM classes hc WHERE hc.id = holder.class_id AND hc.homeroom_teacher_id = ${viewer.id})
      OR (c.status = 'VERIFIED' AND EXISTS (SELECT 1 FROM timetable_entries lesson
        WHERE lesson.class_id = holder.class_id AND (lesson.teacher_id = ${viewer.id} OR lesson.co_teacher_id = ${viewer.id})))
    ))
  )`
}

const STATUS_FILTERS = ["", "PENDING", "VERIFIED", "REJECTED", "REVOKED", "EXPIRING"] as const

export async function listCertificates(request: Request) {
  const auth = await operationsAuth(request)
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const viewer = auth.session.user
  const url = new URL(request.url)
  const status = url.searchParams.get("status") ?? ""
  const holderId = url.searchParams.get("holderId") || null
  const holderRole = url.searchParams.get("holderRole") ?? ""
  if (!(STATUS_FILTERS as readonly string[]).includes(status)) return failure(400, "Holat filtri noto‘g‘ri.", "VALIDATION_ERROR")
  if (holderId && !z.string().uuid().safeParse(holderId).success) return failure(400, "Identifikator noto‘g‘ri.", "VALIDATION_ERROR")
  if (!["", "STUDENT", "TEACHER"].includes(holderRole)) return failure(400, "Egasi turi noto‘g‘ri.", "VALIDATION_ERROR")
  const today = schoolDate()
  const horizon = addDays(today, EXPIRING_WINDOW_DAYS)
  const sql = db()
  const rows = await sql`${certificateSelect(sql)}
    WHERE ${visibleTo(sql, viewer)}
      AND (${holderId}::uuid IS NULL OR c.holder_id = ${holderId}::uuid)
      AND (${holderRole}::text = '' OR holder.role = ${holderRole}::text)
      AND (${status}::text = ''
        OR (${status}::text = 'EXPIRING' AND c.status = 'VERIFIED' AND c.expires_on BETWEEN ${today}::date AND ${horizon}::date)
        OR (${status}::text <> 'EXPIRING' AND c.status = ${status}::text))
    ORDER BY (c.status = 'PENDING') DESC, c.created_at DESC
    LIMIT 300`
  const certificates = rows.map(mapCertificate)
  return json({
    certificates: certificates.map((item) => ({
      ...item,
      canReview: item.status === "PENDING" && reviewRoles(item.holderRole).includes(viewer.role)
        && item.submittedById !== viewer.id && item.holderId !== viewer.id,
      canRevoke: item.status === "VERIFIED" && isPrivileged(viewer),
      canEdit: isPrivileged(viewer) && item.status !== "REVOKED",
      canDelete: isPrivileged(viewer),
    })),
  })
}

/** People the viewer may enter certificates for: homeroom students, themself, or anyone for admin/coordinator. */
export async function certificateHolders(request: Request) {
  const auth = await operationsAuth(request)
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const viewer = auth.session.user
  const sql = db()
  const privileged = isPrivileged(viewer)
  if (!privileged && viewer.role !== "TEACHER") return json({ holders: [], homeroomClasses: [] })
  const homeroomClasses = await sql`SELECT id, grade, section FROM classes
    WHERE is_active AND (${privileged} OR homeroom_teacher_id = ${viewer.id}) ORDER BY grade, section`
  const rows = await sql`
    SELECT u.id, u.full_name, u.role, u.student_code, u.class_id, c.grade, c.section
    FROM users u LEFT JOIN classes c ON c.id = u.class_id
    WHERE u.status = 'ACTIVE' AND u.archived_at IS NULL AND (
      (${privileged} AND u.role IN ('STUDENT', 'TEACHER'))
      OR (u.role = 'STUDENT' AND c.homeroom_teacher_id = ${viewer.id} AND c.is_active)
      OR u.id = ${viewer.role === "TEACHER" ? viewer.id : null}::uuid
    )
    ORDER BY u.role DESC, c.grade NULLS LAST, c.section, u.full_name
    LIMIT 2000`
  return json({
    homeroomClasses: viewer.role === "TEACHER" ? homeroomClasses.map((row) => ({ id: String(row.id), name: `${row.grade}-${row.section}` })) : [],
    holders: rows.map((row) => ({
      id: String(row.id), fullName: String(row.full_name), role: String(row.role),
      classId: row.class_id ? String(row.class_id) : null, className: row.grade ? `${row.grade}-${row.section}` : null,
      studentCode: row.student_code ? String(row.student_code) : null,
    })),
  })
}

const xpNoteRule = (value: { xp?: number | null; xpNote: string }, suggested: number) =>
  value.xp == null || value.xp === suggested || value.xpNote.trim().length >= MIN_REASON_LENGTH

const certificateInput = z.object({
  id: z.string().uuid(),
  holderId: z.string().uuid().optional(),
  typeId: z.string().uuid(),
  title: z.string().trim().min(2).max(160),
  issuer: z.string().trim().max(160).default(""),
  result: z.string().trim().max(60).default(""),
  // A national certificate is for one subject; Ona tili earns on its own scale.
  subjectId: z.string().uuid().nullable().optional(),
  credentialId: z.string().trim().max(120).default(""),
  // Left empty, the certificate is dated the day it is entered.
  issuedOn: z.union([z.literal(""), z.string().date()]).default(""),
  expiresOn: z.union([z.literal(""), z.string().date()]).default(""),
  // Submitters upload bytes; they can never point at another record's stored key.
  imageData: z.string().max(MAX_IMAGE_DATA_URL_LENGTH)
    .refine((value) => value === "" || /^data:image\/(png|jpeg|webp);base64,/.test(value)).default(""),
  // Only an admin's own entry is approved on the spot, so only an admin sets XP here.
  xp: z.number().int().min(0).max(MAX_CERTIFICATE_XP).nullable().optional(),
  xpNote: z.string().trim().max(1000).default(""),
})

type CertificateRow = Row & { id: string }

// How an admin names a certificate in a manual award. Types without a
// recognisable name (olympiad, "other", …) are not matched.
const CERTIFICATE_WORDS: Record<string, RegExp> = {
  IELTS: /\bielts\b/i, SAT: /\bsat\b/i, CEFR_ENGLISH: /\b(cefr|multilevel)\b/i, TOEFL: /\btoefl\b/i, TOPIK: /\btopik\b/i,
  HSK: /\bhsk\b/i, JLPT: /\bjlpt\b/i, TORFL: /\btorfl\b/i, GERMAN_FRENCH: /\b(goethe|delf)\b/i,
  NATIONAL_SUBJECT: /\bmilliy\s+sertifikat/i, NATIONAL_LANGUAGE: /\bmilliy\s+sertifikat/i,
}

/** True when free text names a certificate that must go through the certificate register. */
export function mentionsCertificate(text: string) {
  return /sertifikat|certificate|сертификат/i.test(text) || Object.values(CERTIFICATE_WORDS).some((pattern) => pattern.test(text))
}

/**
 * Certificate XP given by hand before the register existed (or around it) would
 * be counted a second time by an approval. Returns the title of such an active
 * entry so the admin can revoke it first; nothing is cancelled automatically.
 */
async function manualCertificateXp(tx: TransactionSql, studentId: string, typeCode: string, typeName: string, subjectName?: string | null) {
  const pattern = CERTIFICATE_WORDS[typeCode]
  if (!pattern) return null
  // A pupil has few hand-given entries; the text match runs here, not in SQL regex.
  const rows = await tx`SELECT a.title, a.details FROM student_achievements a
    WHERE a.student_id = ${studentId} AND a.status = 'APPROVED' AND a.source IN ('ADMIN_REWARD', 'PRESET', 'LEGACY')`
  const match = rows.find((row) => pattern.test(`${row.title} ${row.details ?? ""}`) || String(row.title).toLowerCase().includes(typeName.toLowerCase()) || (subjectName && shorthandSubject(String(row.title)) === subjectName.toLowerCase()))
  return match ? String(match.title) : null
}

/** Verifies a certificate and, when XP is granted, writes the ledger row that explains it. */
async function approveCertificate(tx: TransactionSql, input: { certificate: CertificateRow; approver: SessionUser; xp: number; xpNote: string; reviewNote: string }) {
  const { certificate, approver } = input
  // Ustoz sertifikati profilga XP’siz tushadi — ustozlar uchun XP O‘CHIRILGAN (ustozlar ligasi kerak emas).
  const [holder] = await tx`SELECT role FROM users WHERE id = ${certificate.holder_id}`
  const xp = holder?.role === "STUDENT" ? input.xp : 0
  let achievementId: string | null = null
  // The ledger keeps both people: who entered the certificate (awarded_by) and who approved the XP (approved_by).
  if (xp > 0) {
    achievementId = randomUUID()
    const [names] = await tx`SELECT
      (SELECT full_name FROM users WHERE id = ${certificate.submitted_by}) AS submitter,
      (SELECT name FROM certificate_types WHERE id = ${certificate.type_id}) AS type_name`
    // XP counts in the month the certificate was issued, not the month it was approved.
    const issuedOn = dateOnly(certificate.issued_on) || schoolDate()
    const facts = [
      String(names.type_name),
      `berilgan sana: ${dateOnly(certificate.issued_on)}`,
      certificate.issuer ? `beruvchi: ${certificate.issuer}` : "",
      certificate.credential_id ? `raqami: ${certificate.credential_id}` : "",
      `kiritgan: ${names.submitter}`,
      `tasdiqlagan: ${approver.fullName}`,
      Number(certificate.xp_suggested) !== xp ? `tavsiya etilgan ${certificate.xp_suggested} XP o‘rniga ${xp} XP — ${input.xpNote}` : "",
    ].filter(Boolean).join(" · ")
    await tx`
      INSERT INTO student_achievements (id, student_id, rule_id, title, details, month_key, achievement_date, xp, status,
        awarded_by, approved_by, evidence_reference, image_url, source, certificate_id, metadata)
      VALUES (${achievementId}, ${certificate.holder_id}, ${CERTIFICATE_XP_RULE_ID},
        ${`Sertifikat: ${certificate.title}${certificate.result ? ` — ${certificate.result}` : ""}`.slice(0, 160)},
        ${facts}, ${issuedOn.slice(0, 7)}, ${issuedOn}, ${xp}, 'APPROVED', ${certificate.submitted_by}, ${approver.id},
        ${certificate.credential_id || null}, ${certificate.image_url || null}, 'CERTIFICATE', ${certificate.id},
        ${tx.json({ certificateId: certificate.id, submittedBy: String(certificate.submitted_by), xpSuggested: Number(certificate.xp_suggested), xpNote: input.xpNote })})`
  }
  await tx`
    UPDATE certificates SET status = 'VERIFIED', review_note = ${input.reviewNote}, reviewed_by = ${approver.id}, reviewed_at = NOW(),
      xp_awarded = ${xp}, xp_note = ${input.xpNote}, achievement_id = ${achievementId}, updated_at = NOW()
    WHERE id = ${certificate.id}`
  return achievementId
}

export async function submitCertificate(request: Request, context: unknown) {
  const auth = await operationsAuth(request)
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const viewer = auth.session.user
  if (!isPrivileged(viewer) && viewer.role !== "TEACHER") {
    return failure(403, "Sertifikatni faqat sinf rahbari, koordinator yoki admin kiritadi.", "FORBIDDEN")
  }
  const parsed = certificateInput.safeParse(await boundedBody(request, MAX_IMAGE_DATA_URL_LENGTH + 8000))
  if (!parsed.success) return failure(400, "Sertifikat turi, nomi va berilgan sanasini to‘g‘ri kiriting.", "VALIDATION_ERROR")
  if (!parsed.data.issuedOn) return failure(400, "Hujjatdagi berilgan sanani kiriting.", "ISSUED_DATE_REQUIRED")
  const input = { ...parsed.data }
  const admin = isPrivileged(viewer)
  const sql = db()
  const holder = await loadHolder(sql, input.holderId ?? viewer.id)
  if (!holder) return failure(400, "Sertifikat egasi faol o‘quvchi yoki ustoz bo‘lishi kerak.", "INVALID_HOLDER")
  if (!await canEnterFor(sql, viewer, holder)) {
    return failure(403, holder.role === "STUDENT"
      ? "O‘quvchi sertifikatini faqat uning sinf rahbari yoki admin kiritadi."
      : "Ustoz sertifikatini ustozning o‘zi yoki admin kiritadi.", "FORBIDDEN")
  }
  const today = schoolDate()
  if (input.issuedOn > today) return failure(400, "Berilgan sana kelajakda bo‘lishi mumkin emas.", "INVALID_DATE")
  if (input.expiresOn && input.expiresOn < input.issuedOn) return failure(400, "Amal qilish muddati berilgan sanadan oldin bo‘lishi mumkin emas.", "INVALID_DATE")
  if (!admin && !input.imageData) return failure(400, "Sertifikat nusxasini rasm sifatida biriktiring.", "IMAGE_REQUIRED")
  if (!admin && input.xp != null) return failure(403, "XP miqdorini tasdiqlovchi belgilaydi.", "FORBIDDEN")

  const [type] = await sql`SELECT code, name, validity_months, default_xp, audience, xp_scale FROM certificate_types WHERE id = ${input.typeId} AND is_active`
  if (!type) return failure(400, "Sertifikat turi topilmadi.", "INVALID_TYPE")
  if (type.audience !== "ALL" && type.audience !== holder.role) {
    return failure(400, holder.role === "TEACHER" ? "Bu tur o‘quvchilar uchun." : "Bu tur ustozlar uchun.", "TYPE_AUDIENCE")
  }
  const scale = resolveXpScale(String(type.code), type.xp_scale)
  // The level decides the XP, so it has to be one the scale knows.
  if (scale && !isValidCertificateResult(scale, input.result)) {
    const range = certificateRange(scale)
    return failure(400, range
      ? `Ballni ${range.min}–${range.max} oralig‘ida${range.step > 1 ? `, ${range.step} ga karrali qilib` : ""} kiriting.`
      : "Natija yoki darajani ro‘yxatdan tanlang.", "INVALID_RESULT")
  }
  input.result = normalizeCertificateResult(scale, input.result)
  let subjectName: string | null = null
  if (certificateNeedsSubject(scale)) {
    const [subject] = input.subjectId ? await sql`SELECT name FROM subjects WHERE id = ${input.subjectId} AND is_active` : []
    if (!subject) return failure(400, "Milliy sertifikat qaysi fandan ekanini tanlang.", "SUBJECT_REQUIRED")
    subjectName = String(subject.name)
  }
  // Ustozlar uchun XP O‘CHIRILGAN (ustozlar ligasi kerak emas): ularning sertifikatiga XP tavsiya qilinmaydi va berilmaydi.
  const suggested = holder.role === "TEACHER" ? 0 : certificateXp(scale, input.result, subjectName) ?? Number(type.default_xp)
  const xp = holder.role === "TEACHER" ? 0 : input.xp ?? suggested
  if (admin && !xpNoteRule({ xp, xpNote: input.xpNote }, suggested)) {
    return failure(400, `Tavsiya etilgan ${suggested} XP o‘zgartirilsa, sababini kamida ${MIN_REASON_LENGTH} belgida yozing.`, "XP_NOTE_REQUIRED")
  }
  const expiresOn = input.expiresOn || defaultExpiry(input.issuedOn, type.validity_months == null ? null : Number(type.validity_months))

  let image = ""
  try {
    image = input.imageData ? await persistDataImage(input.imageData, "certificates", input.id) : ""
  } catch (error) {
    if (error instanceof AccessError) return failure(error.status, error.message, error.code)
    return failure(400, "Rasm JPEG, PNG yoki WebP bo‘lsin.", "INVALID_IMAGE")
  }

  let stored = false
  try {
    const outcome = await sql.begin(async (tx) => {
      await assertLiveSession(tx, auth.session, ["ADMIN", "COORDINATOR", "TEACHER"])
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`certificate-holder:${holder.id}`}, 0))`
      const [existing] = await tx`SELECT submitted_by FROM certificates WHERE id = ${input.id}`
      if (existing) return { code: String(existing.submitted_by) === viewer.id ? "DUPLICATE" : "CONFLICT" } as const
      const live = await loadHolder(tx, holder.id)
      if (!live || live.role !== holder.role || !await canEnterFor(tx, viewer, live)) return { code: "HOLDER_CHANGED" } as const
      // The same certificate may not be counted twice, credential number or not. The subject
      // tells two national certificates apart; the date does not, or a re-entry with
      // another date would earn the same XP again.
      const subjectId = subjectName ? input.subjectId ?? null : null
      const [twin] = await tx`SELECT 1 FROM certificates WHERE holder_id = ${holder.id} AND type_id = ${input.typeId}
        AND subject_id IS NOT DISTINCT FROM ${subjectId} AND status IN ('PENDING', 'VERIFIED') LIMIT 1`
      if (twin) return { code: "TWIN" } as const
      const conflict = holder.role === "STUDENT" ? await manualCertificateXp(tx, holder.id, String(type.code), String(type.name), subjectName) : null
      if (conflict) return { code: "MANUAL_XP", conflict } as const

      await tx`INSERT INTO certificates (id, holder_id, type_id, title, issuer, result, credential_id, issued_on, expires_on,
          image_url, status, submitted_by, xp_suggested, subject_id)
        VALUES (${input.id}, ${holder.id}, ${input.typeId}, ${input.title}, ${input.issuer}, ${input.result}, ${input.credentialId},
          ${input.issuedOn}, ${expiresOn}, ${image}, 'PENDING', ${viewer.id}, ${suggested}, ${subjectName ? input.subjectId ?? null : null})`
      let achievementId: string | null = null
      if (admin) {
        const [row] = await tx`SELECT * FROM certificates WHERE id = ${input.id}`
        const autoNote = viewer.role === "COORDINATOR" ? "Koordinator tomonidan kiritildi va tasdiqlandi." : "Admin tomonidan kiritildi va tasdiqlandi."
        achievementId = await approveCertificate(tx, { certificate: row as CertificateRow, approver: viewer, xp, xpNote: input.xpNote, reviewNote: autoNote })
      }
      await audit({
        actorId: viewer.id, action: "CERTIFICATE_SUBMITTED", targetType: "USER", targetId: holder.id, ipAddress: clientIp(request, context),
        metadata: { certificateId: input.id, typeId: input.typeId, holderRole: holder.role, status: admin ? "VERIFIED" : "PENDING", xp: admin ? xp : null, achievementId },
      }, tx)
      stored = true
      return { code: admin ? "VERIFIED" : "PENDING", achievementId } as const
    })
    switch (outcome.code) {
      case "DUPLICATE": return json({ id: input.id, message: "Sertifikat avval yuborilgan." })
      case "CONFLICT": return failure(409, "Boshqa so‘rov identifikatoridan foydalaning.", "DUPLICATE_REQUEST")
      case "HOLDER_CHANGED": return failure(409, "Sinf rahbarligi yoki foydalanuvchi holati o‘zgargan. Sahifani yangilang.", "HOLDER_CHANGED")
      case "TWIN": return failure(409, "Bu tur va fan bo‘yicha sertifikat allaqachon kiritilgan. Avval mavjud yozuvni tekshiring.", "CERTIFICATE_EXISTS")
      case "MANUAL_XP": return failure(409, `Bu o‘quvchiga shu sertifikat uchun qo‘lda XP berilgan: “${outcome.conflict}”. Avval o‘sha yozuvni bekor qiling.`, "MANUAL_CERTIFICATE_XP")
      case "VERIFIED": return json({ id: input.id, status: "VERIFIED", xp, message: xp > 0 ? `Sertifikat tasdiqlandi va ${xp} XP qo‘shildi.` : "Sertifikat tasdiqlandi (XP berilmadi)." }, { status: 201 })
      // Ustozga XP berilmaydi, shuning uchun unga XP va’da qilinmaydi.
      default: return json({ id: input.id, status: "PENDING", message: holder.role === "TEACHER" ? "Sertifikat tekshiruvga yuborildi." : "Sertifikat tekshiruvga yuborildi. XP tasdiqlangandan keyin qo‘shiladi." }, { status: 201 })
    }
  } catch (error) {
    if (isUniqueViolation(error)) return failure(409, "Bu sertifikat (ID raqami bilan) allaqachon kiritilgan.", "CERTIFICATE_EXISTS")
    throw error
  } finally {
    if (!stored && image) await deleteStoredImage(image)
  }
}

const reviewInput = z.object({
  status: z.enum(["VERIFIED", "REJECTED"]),
  note: z.string().trim().max(1000).default(""),
  xp: z.number().int().min(0).max(MAX_CERTIFICATE_XP).nullable().optional(),
  xpNote: z.string().trim().max(1000).default(""),
  level: z.number().int().min(1).max(5).nullable().optional(),
}).refine((value) => value.status === "VERIFIED" || value.note.length >= MIN_REASON_LENGTH, "Rad etish sababini yozing.")
  .refine((value) => value.status === "REJECTED" || value.xp != null, "XP miqdorini belgilang.")

export async function reviewCertificate(request: Request, context: unknown, certificateId: string) {
  const auth = await operationsAuth(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const viewer = auth.session.user
  const parsed = reviewInput.safeParse(await boundedBody(request, 4000))
  if (!parsed.success) return failure(400, "Qaror va XP miqdorini belgilang; rad etishda sababini kamida 5 belgida yozing.", "VALIDATION_ERROR")
  const input = parsed.data

  const outcome = await db().begin(async (tx) => {
    await assertLiveSession(tx, auth.session, ["ADMIN", "STAFF", "COORDINATOR"])
    const [row] = await tx`SELECT c.*, t.skill_id, t.code AS type_code, t.name AS type_name, t.xp_scale, sub.name AS subject_name, holder.role AS holder_role FROM certificates c
      JOIN certificate_types t ON t.id = c.type_id JOIN users holder ON holder.id = c.holder_id
      LEFT JOIN subjects sub ON sub.id = c.subject_id
      WHERE c.id = ${certificateId} FOR UPDATE OF c`
    if (!row) return { code: "NOT_FOUND" } as const
    if (row.status !== "PENDING") return { code: "ALREADY_REVIEWED" } as const
    if (!reviewRoles(String(row.holder_role)).includes(viewer.role)) return { code: "ADMIN_ONLY" } as const
    if (String(row.submitted_by) === viewer.id || String(row.holder_id) === viewer.id) return { code: "SELF_REVIEW" } as const
    if (input.status === "REJECTED") {
      await tx`UPDATE certificates SET status = 'REJECTED', review_note = ${input.note}, reviewed_by = ${viewer.id}, reviewed_at = NOW(), updated_at = NOW()
        WHERE id = ${certificateId}`
      await audit({ actorId: viewer.id, action: "CERTIFICATE_REVIEWED", targetType: "USER", targetId: String(row.holder_id), ipAddress: clientIp(request, context), metadata: { certificateId, status: "REJECTED", note: input.note } }, tx)
      return { code: "REJECTED" } as const
    }
    // A certificate entered before the scale is judged by it now, as the list showed the reviewer.
    const scaled = row.holder_role === "TEACHER" ? null : certificateXp(resolveXpScale(String(row.type_code), row.xp_scale), String(row.result), row.subject_name ? String(row.subject_name) : null)
    if (scaled != null && scaled !== Number(row.xp_suggested)) {
      await tx`UPDATE certificates SET xp_suggested = ${scaled} WHERE id = ${certificateId}`
      row.xp_suggested = scaled
    }
    // Ustoz sertifikatiga XP berilmaydi — O‘CHIRILGAN (ustozlar ligasi kerak emas).
    const xp = row.holder_role === "TEACHER" ? 0 : input.xp!
    const conflict = xp > 0 ? await manualCertificateXp(tx, String(row.holder_id), String(row.type_code), String(row.type_name), row.subject_name ? String(row.subject_name) : null) : null
    if (conflict) return { code: "MANUAL_XP", conflict } as const
    if (!xpNoteRule({ xp, xpNote: input.xpNote }, Number(row.xp_suggested))) return { code: "XP_NOTE_REQUIRED", suggested: Number(row.xp_suggested) } as const
    const achievementId = await approveCertificate(tx, { certificate: row as CertificateRow, approver: viewer, xp, xpNote: input.xpNote, reviewNote: input.note })
    let assessmentId: string | null = null
    if (input.level && row.skill_id && row.holder_role === "STUDENT") {
      assessmentId = randomUUID()
      const evidence = `Tasdiqlangan sertifikat: ${row.title}${row.result ? ` (${row.result})` : ""}`.slice(0, 1000).padEnd(10, ".")
      await tx`INSERT INTO skill_assessments (id, student_id, skill_id, level, evidence, source, certificate_id, assessed_by, assessed_on)
        VALUES (${assessmentId}, ${row.holder_id}, ${row.skill_id}, ${input.level}, ${evidence}, 'CERTIFICATE', ${certificateId}, ${viewer.id}, ${row.issued_on})`
    }
    await audit({
      actorId: viewer.id, action: "CERTIFICATE_REVIEWED", targetType: "USER", targetId: String(row.holder_id), ipAddress: clientIp(request, context),
      metadata: { certificateId, status: "VERIFIED", xp, xpSuggested: Number(row.xp_suggested), xpNote: input.xpNote, achievementId, assessmentId },
    }, tx)
    return { code: "VERIFIED", xp } as const
  })

  switch (outcome.code) {
    case "NOT_FOUND": return failure(404, "Sertifikat topilmadi.", "NOT_FOUND")
    case "ALREADY_REVIEWED": return failure(409, "Sertifikat avval ko‘rib chiqilgan.", "ALREADY_REVIEWED")
    case "ADMIN_ONLY": return failure(403, "Ustoz sertifikatini faqat admin yoki koordinator tasdiqlaydi.", "ADMIN_ONLY")
    case "SELF_REVIEW": return failure(403, "O‘zingiz kiritgan yoki o‘zingizga tegishli sertifikatni tasdiqlay olmaysiz.", "SELF_REVIEW")
    case "XP_NOTE_REQUIRED": return failure(400, `Tavsiya etilgan ${outcome.suggested} XP o‘zgartirilsa, sababini kamida ${MIN_REASON_LENGTH} belgida yozing.`, "XP_NOTE_REQUIRED")
    case "MANUAL_XP": return failure(409, `Bu o‘quvchiga shu sertifikat uchun qo‘lda XP berilgan: “${outcome.conflict}”. Avval o‘sha yozuvni bekor qiling.`, "MANUAL_CERTIFICATE_XP")
    case "REJECTED": return json({ id: certificateId, status: "REJECTED", message: "Sertifikat rad etildi." })
    default: return json({ id: certificateId, status: "VERIFIED", xp: outcome.xp, message: outcome.xp > 0 ? `Sertifikat tasdiqlandi va ${outcome.xp} XP qo‘shildi.` : "Sertifikat tasdiqlandi (XP berilmadi)." })
  }
}

const revokeInput = z.object({ reason: z.string().trim().min(MIN_REASON_LENGTH).max(1000) })

export async function revokeCertificate(request: Request, context: unknown, certificateId: string) {
  const auth = await operationsAuth(request, ["ADMIN", "COORDINATOR"])
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const parsed = revokeInput.safeParse(await boundedBody(request, 4000))
  if (!parsed.success) return failure(400, `Bekor qilish sababini kamida ${MIN_REASON_LENGTH} belgida yozing.`, "VALIDATION_ERROR")
  const viewer = auth.session.user
  const outcome = await db().begin(async (tx) => {
    await assertLiveSession(tx, auth.session, ["ADMIN", "COORDINATOR"])
    const [row] = await tx`SELECT id, holder_id, status, achievement_id FROM certificates WHERE id = ${certificateId} FOR UPDATE`
    if (!row) return "NOT_FOUND"
    if (row.status !== "VERIFIED") return "NOT_VERIFIED"
    const [entry] = row.achievement_id ? await tx`SELECT status FROM student_achievements WHERE id = ${row.achievement_id}` : []
    if (entry?.status === "APPROVED") {
      // Revoking the XP revokes the certificate with it.
      return revokeXpEntry(tx, { achievementId: String(row.achievement_id), actor: viewer, reason: parsed.data.reason, ipAddress: clientIp(request, context) })
    }
    await markCertificateRevoked(tx, certificateId, viewer, parsed.data.reason)
    await audit({ actorId: viewer.id, action: "CERTIFICATE_REVOKED", targetType: "USER", targetId: String(row.holder_id), ipAddress: clientIp(request, context), metadata: { certificateId, reason: parsed.data.reason } }, tx)
    return "REVOKED"
  })
  if (outcome === "NOT_FOUND") return failure(404, "Sertifikat topilmadi.", "NOT_FOUND")
  if (outcome === "NOT_VERIFIED") return failure(409, "Faqat tasdiqlangan sertifikatni bekor qilish mumkin.", "NOT_VERIFIED")
  if (outcome !== "REVOKED") return failure(409, "Sertifikat XP yozuvi holati o‘zgargan. Sahifani yangilang.", outcome)
  return json({ id: certificateId, status: "REVOKED", message: "Sertifikat va unga berilgan XP bekor qilindi." })
}

const issuedOnInput = z.object({ issuedOn: z.string().date() })

/**
 * Super administrators correct a certificate's issue date. The XP follows the
 * date into its month, and an expiry that was derived from the old date is
 * derived again; an expiry typed in by hand is kept.
 */
export async function changeCertificateIssuedOn(request: Request, context: unknown, certificateId: string) {
  const auth = await operationsAuth(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!auth.session.user.isSuperAdmin) return failure(403, "Berilgan sanani faqat super admin o‘zgartiradi.", "SUPER_ADMIN_REQUIRED")
  if (!await certificatesReady()) return notReady()
  const parsed = issuedOnInput.safeParse(await boundedBody(request, 1000))
  if (!parsed.success) return failure(400, "Berilgan sanani to‘g‘ri kiriting.", "VALIDATION_ERROR")
  const issuedOn = parsed.data.issuedOn
  if (issuedOn > schoolDate()) return failure(400, "Berilgan sana kelajakda bo‘lishi mumkin emas.", "INVALID_DATE")
  const viewer = auth.session.user
  const outcome = await db().begin(async (tx) => {
    await assertLiveSession(tx, auth.session, ["ADMIN"])
    const [row] = await tx`SELECT c.id, c.holder_id, c.status, c.issued_on, c.expires_on, c.achievement_id, t.validity_months
      FROM certificates c JOIN certificate_types t ON t.id = c.type_id WHERE c.id = ${certificateId} FOR UPDATE OF c`
    if (!row) return { code: "NOT_FOUND" } as const
    if (row.status !== "PENDING" && row.status !== "VERIFIED") return { code: "NOT_EDITABLE" } as const
    const previous = dateOnly(row.issued_on)
    const months = row.validity_months == null ? null : Number(row.validity_months)
    const oldExpiry = dateOnly(row.expires_on) || null
    const expiresOn = oldExpiry === defaultExpiry(previous, months) ? defaultExpiry(issuedOn, months) : oldExpiry
    if (expiresOn && expiresOn < issuedOn) return { code: "EXPIRES_BEFORE" } as const
    await tx`UPDATE certificates SET issued_on = ${issuedOn}, expires_on = ${expiresOn}, updated_at = NOW() WHERE id = ${certificateId}`
    if (row.achievement_id) {
      await tx`UPDATE student_achievements SET month_key = ${issuedOn.slice(0, 7)}, achievement_date = ${issuedOn},
          details = replace(details, ${`berilgan sana: ${previous}`}, ${`berilgan sana: ${issuedOn}`}), updated_at = NOW()
        WHERE id = ${row.achievement_id}`
    }
    await tx`UPDATE skill_assessments SET assessed_on = ${issuedOn} WHERE certificate_id = ${certificateId}`
    await audit({
      actorId: viewer.id, action: "CERTIFICATE_DATE_CHANGED", targetType: "USER", targetId: String(row.holder_id), ipAddress: clientIp(request, context),
      metadata: { certificateId, from: previous, to: issuedOn, expiresFrom: oldExpiry, expiresTo: expiresOn },
    }, tx)
    return { code: "CHANGED" } as const
  })
  if (outcome.code === "NOT_FOUND") return failure(404, "Sertifikat topilmadi.", "NOT_FOUND")
  if (outcome.code === "NOT_EDITABLE") return failure(409, "Faqat tekshiruvdagi yoki tasdiqlangan sertifikat sanasini o‘zgartirish mumkin.", "NOT_EDITABLE")
  if (outcome.code === "EXPIRES_BEFORE") return failure(400, "Amal qilish muddati yangi berilgan sanadan oldin bo‘lib qoladi.", "INVALID_DATE")
  invalidateLeagueCache()
  return json({ id: certificateId, issuedOn, message: "Berilgan sana o‘zgartirildi; XP shu oyga o‘tkazildi." })
}

export async function certificateImage(request: Request, certificateId: string) {
  const auth = await operationsAuth(request)
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const sql = db()
  const [row] = await sql`SELECT c.image_url FROM certificates c JOIN users holder ON holder.id = c.holder_id
    WHERE c.id = ${certificateId} AND ${visibleTo(sql, auth.session.user)}`
  if (!row?.image_url) return failure(404, "Sertifikat nusxasi topilmadi.", "NOT_FOUND")
  return json({ imageData: publicMediaPath(String(row.image_url)) })
}

/** Used by media access checks: may this viewer see this certificate's copy? */
export async function canSeeCertificateImage(viewer: SessionUser, key: string) {
  if (!await certificatesReady()) return false
  const sql = db()
  const [row] = await sql`SELECT 1 FROM certificates c JOIN users holder ON holder.id = c.holder_id
    WHERE c.image_url = ${key} AND ${visibleTo(sql, viewer)} LIMIT 1`
  if (row) return true
  // A copy also appears on its XP ledger row, whose owner and management may see it.
  const [ledger] = await sql`SELECT 1 FROM student_achievements WHERE image_url = ${key}
    AND (student_id = ${viewer.id} OR ${isManagement(viewer)}) LIMIT 1`
  return Boolean(ledger)
}

/**
 * A changed XP table applies to every certificate of that type, not only to
 * new ones: pending certificates get the new suggestion, and approved ones get
 * the new amount on both the certificate and its XP ledger row. Teachers earn
 * no XP, and a result the table cannot price keeps its current amount.
 */
async function recalculateCertificateXp(tx: TransactionSql, typeCode: string, scale: XpScale, approverId: string) {
  const rows = await tx`SELECT c.id, c.holder_id, c.type_id, c.title, c.issuer, c.credential_id, c.issued_on, c.image_url,
      c.status, c.result, c.xp_suggested, c.xp_awarded, c.achievement_id, c.submitted_by, c.reviewed_by,
      t.name AS type_name, sub.name AS subject_name, a.status AS entry_status,
      submitter.full_name AS submitter_name, COALESCE(reviewer.full_name, submitter.full_name) AS reviewer_name
    FROM certificates c
    JOIN certificate_types t ON t.id = c.type_id
    JOIN users holder ON holder.id = c.holder_id
    LEFT JOIN users submitter ON submitter.id = c.submitted_by
    LEFT JOIN users reviewer ON reviewer.id = c.reviewed_by
    LEFT JOIN subjects sub ON sub.id = c.subject_id
    LEFT JOIN student_achievements a ON a.id = c.achievement_id
    WHERE t.code = ${typeCode} AND holder.role = 'STUDENT' AND c.status IN ('PENDING', 'VERIFIED')
    FOR UPDATE OF c`
  const changed: { certificateId: string; status: string; from: number; to: number }[] = []
  for (const row of rows) {
    const xp = certificateXp(scale, String(row.result ?? ""), row.subject_name ? String(row.subject_name) : null)
    if (xp == null) continue
    if (row.status === "PENDING") {
      if (Number(row.xp_suggested) === xp) continue
      await tx`UPDATE certificates SET xp_suggested = ${xp}, updated_at = NOW() WHERE id = ${row.id}`
      changed.push({ certificateId: String(row.id), status: "PENDING", from: Number(row.xp_suggested), to: xp })
      continue
    }
    const previousXp = Number(row.xp_awarded ?? 0)
    // Only XP that still counts follows the table; revoked entries stay as history.
    if (row.achievement_id && row.entry_status !== "APPROVED") continue
    if (previousXp === xp && Number(row.xp_suggested) === xp && (xp === 0 || Boolean(row.achievement_id))) continue

    if (row.achievement_id && xp > 0) {
      await tx`UPDATE certificates SET xp_suggested = ${xp}, xp_awarded = ${xp}, updated_at = NOW() WHERE id = ${row.id}`
      await tx`UPDATE student_achievements SET xp = ${xp}, updated_at = NOW() WHERE id = ${row.achievement_id}`
    } else if (!row.achievement_id && xp > 0) {
      const achievementId = randomUUID()
      const issuedOn = dateOnly(row.issued_on) || schoolDate()
      const facts = [
        String(row.type_name),
        `berilgan sana: ${issuedOn}`,
        row.issuer ? `beruvchi: ${String(row.issuer)}` : "",
        row.credential_id ? `raqami: ${String(row.credential_id)}` : "",
        `kiritgan: ${String(row.submitter_name ?? "")}`,
        `tasdiqlagan: ${String(row.reviewer_name ?? "")}`,
      ].filter(Boolean).join(" · ")
      await tx`
        INSERT INTO student_achievements (id, student_id, rule_id, title, details, month_key, achievement_date, xp, status,
          awarded_by, approved_by, evidence_reference, image_url, source, certificate_id, metadata)
        VALUES (${achievementId}, ${row.holder_id}, ${CERTIFICATE_XP_RULE_ID},
          ${`Sertifikat: ${String(row.title)}${row.result ? ` — ${String(row.result)}` : ""}`.slice(0, 160)},
          ${facts}, ${issuedOn.slice(0, 7)}, ${issuedOn}, ${xp}, 'APPROVED', ${row.submitted_by},
          ${row.reviewed_by ?? approverId}, ${row.credential_id || null}, ${row.image_url || null}, 'CERTIFICATE', ${row.id},
          ${tx.json({ certificateId: String(row.id), submittedBy: String(row.submitted_by), xpSuggested: xp, xpNote: "" })})`
      await tx`UPDATE certificates SET xp_suggested = ${xp}, xp_awarded = ${xp}, achievement_id = ${achievementId}, updated_at = NOW() WHERE id = ${row.id}`
    } else if (row.achievement_id && xp === 0) {
      await tx`UPDATE certificates SET xp_suggested = 0, xp_awarded = 0, achievement_id = NULL, updated_at = NOW() WHERE id = ${row.id}`
      await tx`DELETE FROM student_achievements WHERE id = ${row.achievement_id}`
    } else {
      await tx`UPDATE certificates SET xp_suggested = ${xp}, xp_awarded = ${xp}, updated_at = NOW() WHERE id = ${row.id}`
    }
    changed.push({ certificateId: String(row.id), status: "VERIFIED", from: previousXp, to: xp })
  }
  return changed
}

/** Admin management for certificate XP tables. */
export async function getXpScales(request: Request) {
  const auth = await operationsAuth(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const sql = db()
  const rows = await sql`SELECT id, code, name, category, default_xp, xp_scale FROM certificate_types WHERE is_active ORDER BY sort_order, name`
  const scales = rows
    .filter((row) => Boolean(DEFAULT_XP_SCALES[String(row.code)]))
    .map((row) => {
      const code = String(row.code)
      const def = DEFAULT_XP_SCALES[code]
      const cur = resolveXpScale(code, row.xp_scale)
      return {
        id: String(row.id),
        code,
        name: String(row.name),
        category: String(row.category),
        defaultScale: def,
        currentScale: cur,
        isCustom: row.xp_scale != null,
      }
    })
  return json({ scales })
}

export async function updateXpScale(request: Request, context: unknown, typeCode: string) {
  const auth = await operationsAuth(request, ["ADMIN"])
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const viewer = auth.session.user
  if (!DEFAULT_XP_SCALES[typeCode]) {
    return failure(400, "Bu sertifikat turi uchun XP jadvali mavjud emas.", "INVALID_TYPE")
  }
  const body = (await boundedBody(request, 8000)) as { scale?: unknown } | null
  if (!body || typeof body !== "object" || !("scale" in body)) return failure(400, "XP jadvali yuborilmadi.", "INVALID_BODY")
  let scaleToSave: XpScale | null = null
  if (body.scale !== null && body.scale !== undefined) {
    const checked = validateXpScale(typeCode, body.scale)
    if ("error" in checked) return failure(400, checked.error, "VALIDATION_ERROR")
    scaleToSave = checked.scale
  }
  const sql = db()
  const recalculated = await sql.begin(async (tx) => {
    await assertLiveSession(tx, auth.session, ["ADMIN"])
    await tx`UPDATE certificate_types SET xp_scale = ${scaleToSave ? tx.json(scaleToSave) : null} WHERE code = ${typeCode}`
    const changed = await recalculateCertificateXp(tx, typeCode, scaleToSave ?? DEFAULT_XP_SCALES[typeCode], viewer.id)
    await audit({
      actorId: viewer.id,
      action: "CERTIFICATE_XP_SCALE_UPDATED",
      targetType: "SYSTEM",
      targetId: typeCode,
      ipAddress: clientIp(request, context),
      metadata: { typeCode, isReset: scaleToSave === null, scale: scaleToSave, recalculated: changed },
    }, tx)
    return changed
  })
  invalidateCache("skills:framework")
  if (recalculated.length) invalidateLeagueCache()
  const awarded = recalculated.filter((item) => item.status === "VERIFIED").length
  return json({
    recalculated: recalculated.length,
    message: (scaleToSave ? "XP jadvali saqlandi." : "XP jadvali standart holatga qaytarildi.")
      + (recalculated.length ? ` ${awarded} ta tasdiqlangan sertifikat XP si yangi jadval bo‘yicha qayta hisoblandi.` : ""),
    scale: scaleToSave ?? DEFAULT_XP_SCALES[typeCode],
    isCustom: scaleToSave !== null,
  })
}

const updateCertificateInput = z.object({
  typeId: z.string().uuid(),
  title: z.string().trim().min(2).max(160),
  issuer: z.string().trim().max(160).default(""),
  result: z.string().trim().max(60).default(""),
  subjectId: z.string().uuid().nullable().optional(),
  credentialId: z.string().trim().max(120).default(""),
  issuedOn: z.string().date(),
  expiresOn: z.union([z.literal(""), z.string().date()]).default(""),
  imageData: z.union([
    z.literal(""),
    z.string().max(MAX_IMAGE_DATA_URL_LENGTH).refine((value) => /^data:image\/(png|jpeg|webp);base64,/.test(value)),
  ]).optional(),
  xp: z.number().int().min(0).max(MAX_CERTIFICATE_XP).nullable().optional(),
  xpNote: z.string().trim().max(1000).default(""),
})

/** Full certificate editing for administrators and coordinators, keeping linked XP & skills in sync. */
export async function updateCertificate(request: Request, context: unknown, certificateId: string) {
  const auth = await operationsAuth(request, ["ADMIN", "COORDINATOR"])
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const viewer = auth.session.user
  const parsed = updateCertificateInput.safeParse(await boundedBody(request, MAX_IMAGE_DATA_URL_LENGTH + 8000))
  if (!parsed.success) return failure(400, "Sertifikat ma’lumotlari va berilgan sanasini to‘g‘ri kiriting.", "VALIDATION_ERROR")
  const input = { ...parsed.data }
  const today = schoolDate()
  if (input.issuedOn > today) return failure(400, "Berilgan sana kelajakda bo‘lishi mumkin emas.", "INVALID_DATE")
  if (input.expiresOn && input.expiresOn < input.issuedOn) return failure(400, "Amal qilish muddati berilgan sanadan oldin bo‘lishi mumkin emas.", "INVALID_DATE")

  const sql = db()
  const [existingPre] = await sql`SELECT c.id, c.holder_id, holder.role AS holder_role FROM certificates c JOIN users holder ON holder.id = c.holder_id WHERE c.id = ${certificateId}`
  if (!existingPre) return failure(404, "Sertifikat topilmadi.", "NOT_FOUND")
  const [type] = await sql`SELECT code, name, validity_months, default_xp, audience, xp_scale, skill_id FROM certificate_types WHERE id = ${input.typeId} AND is_active`
  if (!type) return failure(400, "Sertifikat turi topilmadi.", "INVALID_TYPE")
  const holderRole = String(existingPre.holder_role)
  if (type.audience !== "ALL" && type.audience !== holderRole) {
    return failure(400, holderRole === "TEACHER" ? "Bu tur o‘quvchilar uchun." : "Bu tur ustozlar uchun.", "TYPE_AUDIENCE")
  }
  const scale = resolveXpScale(String(type.code), type.xp_scale)
  if (scale && !isValidCertificateResult(scale, input.result)) {
    const range = certificateRange(scale)
    return failure(400, range
      ? `Ballni ${range.min}–${range.max} oralig‘ida${range.step > 1 ? `, ${range.step} ga karrali qilib` : ""} kiriting.`
      : "Natija yoki darajani ro‘yxatdan tanlang.", "INVALID_RESULT")
  }
  input.result = normalizeCertificateResult(scale, input.result)
  let subjectName: string | null = null
  if (certificateNeedsSubject(scale)) {
    const [subject] = input.subjectId ? await sql`SELECT name FROM subjects WHERE id = ${input.subjectId} AND is_active` : []
    if (!subject) return failure(400, "Milliy sertifikat qaysi fandan ekanini tanlang.", "SUBJECT_REQUIRED")
    subjectName = String(subject.name)
  }
  const subjectId = subjectName ? input.subjectId ?? null : null
  const suggested = holderRole === "TEACHER" ? 0 : certificateXp(scale, input.result, subjectName) ?? Number(type.default_xp)
  const expiresOn = input.expiresOn || defaultExpiry(input.issuedOn, type.validity_months == null ? null : Number(type.validity_months))

  let newImage = ""
  if (typeof input.imageData === "string" && input.imageData.length > 0) {
    try {
      newImage = await persistDataImage(input.imageData, "certificates", randomUUID())
    } catch (error) {
      if (error instanceof AccessError) return failure(error.status, error.message, error.code)
      return failure(400, "Rasm JPEG, PNG yoki WebP bo‘lsin.", "INVALID_IMAGE")
    }
  }

  let oldImageToDelete = ""
  let committed = false
  try {
    const outcome = await sql.begin(async (tx) => {
      await assertLiveSession(tx, auth.session, ["ADMIN", "COORDINATOR"])
      const [row] = await tx`SELECT c.*, holder.role AS holder_role FROM certificates c JOIN users holder ON holder.id = c.holder_id WHERE c.id = ${certificateId} FOR UPDATE OF c`
      if (!row) return { code: "NOT_FOUND" } as const
      if (row.status === "REVOKED") return { code: "REVOKED" } as const
      await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`certificate-holder:${row.holder_id}`}, 0))`

      const [twin] = await tx`SELECT 1 FROM certificates WHERE id <> ${certificateId} AND holder_id = ${row.holder_id}
        AND type_id = ${input.typeId} AND subject_id IS NOT DISTINCT FROM ${subjectId} AND status IN ('PENDING', 'VERIFIED') LIMIT 1`
      if (twin) return { code: "TWIN" } as const

      const isVerifiedStudent = row.status === "VERIFIED" && String(row.holder_role) === "STUDENT"
      const resolvedXp = String(row.holder_role) === "TEACHER"
        ? 0
        : isVerifiedStudent
          ? (input.xp ?? (row.xp_awarded == null ? suggested : Number(row.xp_awarded)))
          : null

      if (resolvedXp != null) {
        if (!xpNoteRule({ xp: resolvedXp, xpNote: input.xpNote }, suggested)) {
          return { code: "XP_NOTE_REQUIRED", suggested } as const
        }
        if (resolvedXp > 0 && isVerifiedStudent) {
          const conflict = await manualCertificateXp(tx, String(row.holder_id), String(type.code), String(type.name), subjectName)
          if (conflict) return { code: "MANUAL_XP", conflict } as const
        }
      }

      const nextImageUrl = input.imageData === undefined ? String(row.image_url ?? "") : (input.imageData === "" ? "" : newImage)
      if (input.imageData !== undefined && row.image_url && String(row.image_url) !== nextImageUrl) {
        oldImageToDelete = String(row.image_url)
      }

      let nextAchievementId: string | null = row.achievement_id ? String(row.achievement_id) : null
      if (isVerifiedStudent) {
        const [names] = await tx`SELECT
          (SELECT full_name FROM users WHERE id = ${row.submitted_by}) AS submitter,
          (SELECT full_name FROM users WHERE id = ${row.reviewed_by ?? viewer.id}) AS reviewer`
        const facts = [
          String(type.name),
          `berilgan sana: ${input.issuedOn}`,
          input.issuer ? `beruvchi: ${input.issuer}` : "",
          input.credentialId ? `raqami: ${input.credentialId}` : "",
          `kiritgan: ${names?.submitter ?? "—"}`,
          `tasdiqlagan: ${names?.reviewer ?? viewer.fullName}`,
          suggested !== resolvedXp ? `tavsiya etilgan ${suggested} XP o‘rniga ${resolvedXp} XP — ${input.xpNote}` : "",
        ].filter(Boolean).join(" · ")
        const ledgerTitle = `Sertifikat: ${input.title}${input.result ? ` — ${input.result}` : ""}`.slice(0, 160)

        if (resolvedXp && resolvedXp > 0) {
          if (nextAchievementId) {
            await tx`
              UPDATE student_achievements SET
                title = ${ledgerTitle}, details = ${facts}, month_key = ${input.issuedOn.slice(0, 7)}, achievement_date = ${input.issuedOn},
                xp = ${resolvedXp}, evidence_reference = ${input.credentialId || null}, image_url = ${nextImageUrl || null},
                metadata = ${tx.json({ certificateId, submittedBy: String(row.submitted_by), xpSuggested: suggested, xpNote: input.xpNote })},
                updated_at = NOW()
              WHERE id = ${nextAchievementId} AND status = 'APPROVED'`
          } else {
            nextAchievementId = randomUUID()
            await tx`
              INSERT INTO student_achievements (id, student_id, rule_id, title, details, month_key, achievement_date, xp, status,
                awarded_by, approved_by, evidence_reference, image_url, source, certificate_id, metadata)
              VALUES (${nextAchievementId}, ${row.holder_id}, ${CERTIFICATE_XP_RULE_ID}, ${ledgerTitle}, ${facts},
                ${input.issuedOn.slice(0, 7)}, ${input.issuedOn}, ${resolvedXp}, 'APPROVED', ${row.submitted_by}, ${row.reviewed_by ?? viewer.id},
                ${input.credentialId || null}, ${nextImageUrl || null}, 'CERTIFICATE', ${certificateId},
                ${tx.json({ certificateId, submittedBy: String(row.submitted_by), xpSuggested: suggested, xpNote: input.xpNote })})`
          }
        } else if (nextAchievementId) {
          const unlinkId = nextAchievementId
          nextAchievementId = null
          await tx`UPDATE certificates SET achievement_id = NULL WHERE id = ${certificateId}`
          await tx`UPDATE school_requests SET achievement_id = NULL WHERE achievement_id = ${unlinkId}`
          await tx`DELETE FROM teacher_choices WHERE achievement_id = ${unlinkId}`
          await tx`DELETE FROM student_achievements WHERE source = 'TEACHER_FROM_STUDENT' AND metadata->>'sourceAchievementId' = ${unlinkId}`
          await tx`DELETE FROM student_achievements WHERE id = ${unlinkId}`
        }
      }

      await tx`
        UPDATE certificates SET
          type_id = ${input.typeId}, subject_id = ${subjectId}, title = ${input.title}, issuer = ${input.issuer},
          result = ${input.result}, credential_id = ${input.credentialId}, issued_on = ${input.issuedOn}, expires_on = ${expiresOn},
          image_url = ${nextImageUrl}, xp_suggested = ${suggested},
          xp_awarded = ${row.status === "VERIFIED" ? (resolvedXp ?? 0) : null},
          xp_note = ${row.status === "VERIFIED" ? input.xpNote : String(row.xp_note ?? "")},
          achievement_id = ${nextAchievementId}, updated_at = NOW()
        WHERE id = ${certificateId}`

      if (type.skill_id) {
        const evidence = `Tasdiqlangan sertifikat: ${input.title}${input.result ? ` (${input.result})` : ""}`.slice(0, 1000).padEnd(10, ".")
        await tx`UPDATE skill_assessments SET skill_id = ${type.skill_id}, assessed_on = ${input.issuedOn}, evidence = ${evidence}
          WHERE certificate_id = ${certificateId} AND source = 'CERTIFICATE'`
      } else {
        await tx`DELETE FROM skill_assessments WHERE certificate_id = ${certificateId} AND source = 'CERTIFICATE'`
      }

      await audit({
        actorId: viewer.id,
        action: "CERTIFICATE_UPDATED",
        targetType: "USER",
        targetId: String(row.holder_id),
        ipAddress: clientIp(request, context),
        metadata: { certificateId, title: input.title, issuedOn: input.issuedOn, xp: resolvedXp },
      }, tx)
      committed = true
      return { code: "UPDATED" } as const
    })

    if (outcome.code === "NOT_FOUND") return failure(404, "Sertifikat topilmadi.", "NOT_FOUND")
    if (outcome.code === "REVOKED") return failure(409, "Bekor qilingan sertifikatni tahrirlab bo‘lmaydi.", "REVOKED")
    if (outcome.code === "TWIN") return failure(409, "Bu tur va fan bo‘yicha sertifikat allaqachon mavjud.", "CERTIFICATE_EXISTS")
    if (outcome.code === "XP_NOTE_REQUIRED") return failure(400, `Tavsiya etilgan ${outcome.suggested} XP o‘zgartirilsa, sababini kamida ${MIN_REASON_LENGTH} belgida yozing.`, "XP_NOTE_REQUIRED")
    if (outcome.code === "MANUAL_XP") return failure(409, `Bu o‘quvchiga shu sertifikat uchun qo‘lda XP berilgan: “${outcome.conflict}”. Avval o‘sha yozuvni bekor qiling.`, "MANUAL_CERTIFICATE_XP")

    if (oldImageToDelete) await deleteStoredImage(oldImageToDelete)
    invalidateLeagueCache()
    invalidateCache("skills:")
    return json({ id: certificateId, message: "Sertifikat ma’lumotlari yangilandi." })
  } catch (error) {
    if (isUniqueViolation(error)) return failure(409, "Bu sertifikat (ID raqami bilan) allaqachon kiritilgan.", "CERTIFICATE_EXISTS")
    throw error
  } finally {
    if (!committed && newImage) await deleteStoredImage(newImage)
  }
}

/** Permanently deletes an erroneous certificate and cleans up any linked XP ledger / skill records. */
export async function deleteCertificate(request: Request, context: unknown, certificateId: string) {
  const auth = await operationsAuth(request, ["ADMIN", "COORDINATOR"])
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const viewer = auth.session.user
  let imageToDelete = ""
  const outcome = await db().begin(async (tx) => {
    await assertLiveSession(tx, auth.session, ["ADMIN", "COORDINATOR"])
    const [row] = await tx`SELECT id, holder_id, title, type_id, status, xp_awarded, achievement_id, image_url FROM certificates WHERE id = ${certificateId} FOR UPDATE`
    if (!row) return "NOT_FOUND"
    imageToDelete = row.image_url ? String(row.image_url) : ""
    await tx`DELETE FROM skill_assessments WHERE certificate_id = ${certificateId} AND source = 'CERTIFICATE'`
    await tx`UPDATE skill_assessments SET certificate_id = NULL WHERE certificate_id = ${certificateId}`
    if (row.achievement_id) {
      const linkedAchievementId = String(row.achievement_id)
      await tx`UPDATE certificates SET achievement_id = NULL WHERE id = ${certificateId}`
      await tx`UPDATE school_requests SET achievement_id = NULL WHERE achievement_id = ${linkedAchievementId}`
      await tx`DELETE FROM teacher_choices WHERE achievement_id = ${linkedAchievementId}`
      await tx`DELETE FROM student_achievements WHERE source = 'TEACHER_FROM_STUDENT' AND metadata->>'sourceAchievementId' = ${linkedAchievementId}`
      await tx`DELETE FROM student_achievements WHERE id = ${linkedAchievementId}`
    }
    await tx`DELETE FROM student_achievements WHERE certificate_id = ${certificateId}`
    await tx`DELETE FROM certificates WHERE id = ${certificateId}`
    await audit({
      actorId: viewer.id,
      action: "CERTIFICATE_DELETED",
      targetType: "USER",
      targetId: String(row.holder_id),
      ipAddress: clientIp(request, context),
      metadata: {
        certificateId,
        title: String(row.title),
        status: String(row.status),
        xpAwarded: row.xp_awarded == null ? null : Number(row.xp_awarded),
      },
    }, tx)
    return "DELETED"
  })
  if (outcome === "NOT_FOUND") return failure(404, "Sertifikat topilmadi.", "NOT_FOUND")
  if (imageToDelete) await deleteStoredImage(imageToDelete)
  invalidateLeagueCache()
  invalidateCache("skills:")
  return json({ id: certificateId, message: "Sertifikat va bog‘liq yozuvlar o‘chirildi." })
}

/** Downloads the filtered certificate register as Excel-friendly CSV or structured JSON. */
export async function exportCertificates(request: Request, context: unknown) {
  const auth = await operationsAuth(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth.response
  if (!await certificatesReady()) return notReady()
  const viewer = auth.session.user
  const url = new URL(request.url)
  const format = (url.searchParams.get("format") ?? "csv").toLowerCase()
  const status = url.searchParams.get("status") ?? ""
  const holderId = url.searchParams.get("holderId") || null
  const holderRole = url.searchParams.get("holderRole") ?? ""
  if (format !== "csv" && format !== "json") return failure(400, "Eksport formati csv yoki json bo‘lishi kerak.", "VALIDATION_ERROR")
  if (!(STATUS_FILTERS as readonly string[]).includes(status)) return failure(400, "Holat filtri noto‘g‘ri.", "VALIDATION_ERROR")
  if (holderId && !z.string().uuid().safeParse(holderId).success) return failure(400, "Identifikator noto‘g‘ri.", "VALIDATION_ERROR")
  if (!["", "STUDENT", "TEACHER"].includes(holderRole)) return failure(400, "Egasi turi noto‘g‘ri.", "VALIDATION_ERROR")
  const today = schoolDate()
  const horizon = addDays(today, EXPIRING_WINDOW_DAYS)
  const sql = db()
  const rows = await sql`${certificateSelect(sql)}
    WHERE ${visibleTo(sql, viewer)}
      AND (${holderId}::uuid IS NULL OR c.holder_id = ${holderId}::uuid)
      AND (${holderRole}::text = '' OR holder.role = ${holderRole}::text)
      AND (${status}::text = ''
        OR (${status}::text = 'EXPIRING' AND c.status = 'VERIFIED' AND c.expires_on BETWEEN ${today}::date AND ${horizon}::date)
        OR (${status}::text <> 'EXPIRING' AND c.status = ${status}::text))
    ORDER BY c.issued_on DESC, c.created_at DESC
    LIMIT 5000`
  const items = rows.map(mapCertificate)
  await audit({
    actorId: viewer.id,
    action: "CERTIFICATES_EXPORTED",
    targetType: "CERTIFICATE",
    ipAddress: clientIp(request, context),
    metadata: { format, status: status || "ALL", holderRole: holderRole || "ALL", count: items.length },
  }, sql)
  if (format === "json") {
    return jsonDownloadResponse(`sertifikatlar-${today}.json`, { exportedAt: new Date().toISOString(), count: items.length, certificates: items })
  }
  return csvResponse(
    `sertifikatlar-${today}.csv`,
    ["ID", "Egasi", "Rol", "Sinf", "Tur", "Nomi", "Fan", "Natija", "Beruvchi tashkilot", "Sertifikat raqami", "Berilgan sana", "Amal qilish muddati", "Holat", "Tavsiya XP", "Berilgan XP", "Kiritgan", "Tasdiqlagan"],
    items.map((item) => [
      item.id, item.holderName, item.holderRole, item.className ?? "", item.typeName, item.title, item.subjectName ?? "",
      item.result, item.issuer, item.credentialId, item.issuedOn, item.expiresOn ?? "", item.status,
      item.xpSuggested, item.xpAwarded ?? "", item.submittedByName, item.reviewedByName ?? "",
    ]),
  )
}


