export const CLASS_SECTIONS = ["A", "B", "V", "G", "D", "E", "J", "Z", "I", "K", "F"] as const

export type ClassSection = (typeof CLASS_SECTIONS)[number]

export const LOGIN_PREFIX_REGEX = /^[a-z0-9]{1,16}$/

export function normalizeLoginPrefix(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16)
}

export function prefixedUsernameStarter(prefix: string, role: string) {
  const clean = normalizeLoginPrefix(prefix)
  if (!clean) return ""
  return role === "STUDENT" ? `${clean}_st` : `${clean}_`
}

export function matchesSchoolPrefix(username: string, prefix: string) {
  const clean = normalizeLoginPrefix(prefix)
  if (!clean) return false
  const normalized = username.trim().toLowerCase()
  return normalized.startsWith(`${clean}_`) || normalized.startsWith(`${clean}.`) || normalized.startsWith(`${clean}-`)
}
