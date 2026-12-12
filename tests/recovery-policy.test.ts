import { describe, expect, it } from "vitest"
import { canDeleteAccount, canManageAccount } from "../shared/admin-policy"
import { academicPeriod, schoolDate, schoolYearStart } from "../shared/school-date"
import { hasRecoveryAdmin, normalizeRecoveryUsers, recoverySchema, recoveryTables } from "../netlify/functions/recovery-format"

describe("chief administrator policy", () => {
  const chief = { id: "chief", role: "ADMIN", isSuperAdmin: true }
  const admin = { id: "ordinary", role: "ADMIN" }
  const other = { id: "other", role: "ADMIN" }
  it("allows only chief to delete another administrator", () => {
    expect(canDeleteAccount(chief, admin)).toBe(true)
    expect(canDeleteAccount(admin, other)).toBe(false)
    expect(canDeleteAccount(other, admin)).toBe(false)
    expect(canDeleteAccount(admin, chief)).toBe(false)
    expect(canDeleteAccount(chief, chief)).toBe(false)
  })
  it("protects chief credentials without disabling ordinary account management", () => {
    expect(canManageAccount(admin, chief)).toBe(false)
    expect(canManageAccount(chief, chief)).toBe(true)
    expect(canManageAccount(admin, other)).toBe(true)
    expect(canDeleteAccount(admin, { id: "student", role: "STUDENT" })).toBe(true)
    expect(canDeleteAccount({ id: "staff", role: "STAFF" }, other)).toBe(false)
  })
})

describe("Uzbekistan academic dates", () => {
  it("crosses into September at 19:00 UTC", () => {
    expect(schoolDate(new Date("2026-08-31T18:59:59Z"))).toBe("2026-08-31")
    expect(schoolDate(new Date("2026-08-31T19:00:00Z"))).toBe("2026-09-01")
    expect(schoolYearStart(new Date("2026-08-31T19:00:00Z"))).toBe(2026)
  })
  it("keeps January in the school year that started last September", () => {
    expect(academicPeriod("2027-01")).toEqual({ year: "2026", start: "2026-09", end: "2027-08" })
  })
})

describe("recovery format", () => {
  it("accepts more than 10,000 records and legacy optional tables", () => {
    const data = Object.fromEntries(Object.keys(recoveryTables).map((key) => [key, []]))
    data.achievements = Array.from({ length: 10_001 }, () => ({ xp: 10 })) as never[]
    delete data.platformSettings
    expect(recoverySchema.safeParse({ format: "intilschool-recovery-backup", schemaVersion: 1, exportedAt: new Date().toISOString(), data }).success).toBe(true)
  })
  it("preserves active super admins and rejects placeholder password hashes", () => {
    const users = normalizeRecoveryUsers([{ username: "not-chief", role: "ADMIN", status: "ACTIVE", is_super_admin: true }])
    expect(users[0].is_super_admin).toBe(true)
    expect(hasRecoveryAdmin([{ username: "admin", role: "ADMIN", status: "ACTIVE", password_hash: "$2b$fake" }])).toBe(false)
  })
})
