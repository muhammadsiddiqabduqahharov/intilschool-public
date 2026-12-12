import { tr } from "./text"
// Skills and certificates are observed, not graded. Shared by the API and the
// interface so both describe levels and certificate validity identically.

export const SKILL_LEVELS = [
  { level: 1, name: tr("Boshlang‘ich"), description: tr("Ko‘nikmani ustoz yordami bilan, tanish vaziyatda qo‘llaydi.") },
  { level: 2, name: "Rivojlanayotgan", description: tr("Oddiy vazifalarda mustaqil, murakkabida yo‘l-yo‘riq kerak.") },
  { level: 3, name: "Mustaqil", description: tr("Turli vaziyatlarda o‘zi to‘g‘ri va barqaror qo‘llaydi.") },
  { level: 4, name: tr("Ilg‘or"), description: tr("Murakkab, notanish vazifalarda qo‘llaydi va boshqalarga tushuntira oladi.") },
  { level: 5, name: "Namunaviy", description: tr("Tashqi e’tirofi bor (musobaqa, sertifikat, loyiha) va boshqalarga namuna.") },
] as const

export type SkillLevel = (typeof SKILL_LEVELS)[number]["level"]

export function skillLevelName(level: number) {
  return SKILL_LEVELS.find((item) => item.level === level)?.name ?? "—"
}

export const ASSESSMENT_SOURCES = {
  OBSERVATION: tr("Kuzatuv"),
  PROJECT: tr("Loyiha yoki ish"),
  COMPETITION: tr("Musobaqa yoki tanlov"),
  CERTIFICATE: tr("Tasdiqlangan sertifikat"),
} as const

export type AssessmentSource = keyof typeof ASSESSMENT_SOURCES
/** Sources a person may choose; CERTIFICATE is only created when a certificate is verified. */
export const MANUAL_ASSESSMENT_SOURCES = ["OBSERVATION", "PROJECT", "COMPETITION"] as const

export const CERTIFICATE_CATEGORIES = {
  LANGUAGE: tr("Til sertifikatlari"),
  SUBJECT: tr("Fan sertifikatlari"),
  OLYMPIAD: tr("Olimpiada diplomlari"),
  DIGITAL: tr("Raqamli va IT"),
  ARTS_SPORTS: tr("San’at va sport"),
  OTHER: tr("Boshqa"),
} as const

export type CertificateCategory = keyof typeof CERTIFICATE_CATEGORIES

export const CERTIFICATE_STATUS_LABELS = {
  PENDING: tr("Tekshiruvda"),
  VERIFIED: tr("Tasdiqlangan"),
  REJECTED: tr("Rad etilgan"),
  REVOKED: tr("Bekor qilingan"),
} as const

export type CertificateAudience = "STUDENT" | "TEACHER" | "ALL"

/** Largest XP a reviewer may grant for one certificate. */
export const MAX_CERTIFICATE_XP = 500
/** A reviewer who departs from the suggested XP, or revokes, must say why in at least this many characters. */
export const MIN_REASON_LENGTH = 5

/** Where an XP entry came from. Every ledger row carries exactly one. */
export const XP_SOURCE_LABELS = {
  CERTIFICATE: tr("Tasdiqlangan sertifikat"),
  ADMIN_REWARD: tr("Admin mukofoti"),
  PRESET: tr("Yutuq qoidasi"),
  REQUEST: tr("Tasdiqlangan ariza"),
  TEACHER_CHOICE: tr("Teacher’s Choice"),
  TEACHER_FROM_STUDENT: tr("O‘quvchi natijasi uchun ustozga"),
  LEGACY: tr("Oldingi tizimdan"),
} as const

export type XpSource = keyof typeof XP_SOURCE_LABELS
// Expiry never touches the XP ledger: an expired certificate keeps the XP it
// earned and only shows that the credential needs renewing. XP leaves the
// ledger solely through an explicit, reasoned revocation.

export type CertificateStatus = keyof typeof CERTIFICATE_STATUS_LABELS

/** A verified certificate this close to expiry needs renewing. */
export const EXPIRING_WINDOW_DAYS = 60
/** Observations older than this no longer describe the student's current level. */
export const MAX_ASSESSMENT_AGE_DAYS = 366

export type CertificateValidity = "PERMANENT" | "VALID" | "EXPIRING" | "EXPIRED"

export const CERTIFICATE_VALIDITY_LABELS: Record<CertificateValidity, string> = {
  PERMANENT: tr("Muddatsiz"),
  VALID: tr("Amal qiladi"),
  EXPIRING: tr("Muddati tugayapti"),
  EXPIRED: tr("Muddati tugagan"),
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)
}

export function addDays(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export function certificateValidity(expiresOn: string | null | undefined, today: string): CertificateValidity {
  if (!expiresOn) return "PERMANENT"
  if (expiresOn < today) return "EXPIRED"
  return daysBetween(today, expiresOn) <= EXPIRING_WINDOW_DAYS ? "EXPIRING" : "VALID"
}

/** Default expiry from a certificate type's validity period; month ends are clamped (31 Jan + 1 month → 28/29 Feb). */
export function defaultExpiry(issuedOn: string, validityMonths: number | null | undefined) {
  if (!validityMonths) return null
  const [year, month, day] = issuedOn.split("-").map(Number)
  const lastDay = new Date(Date.UTC(year, month - 1 + validityMonths + 1, 0)).getUTCDate()
  const result = new Date(Date.UTC(year, month - 1 + validityMonths, Math.min(day, lastDay)))
  return result.toISOString().slice(0, 10)
}

export function averageLevel(levels: number[]) {
  if (levels.length === 0) return null
  return Math.round((levels.reduce((sum, level) => sum + level, 0) / levels.length) * 10) / 10
}
