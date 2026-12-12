import { describe, expect, it } from "vitest"
import { canDeleteAccount, canManageAccount } from "../shared/admin-policy"
import { quickActionsFor } from "../src/features/dashboard/quick-actions"
import { buildCsv, csvCell } from "../netlify/functions/export-utils"

describe("coordinator appointment and lifecycle policy", () => {
  const chief = { id: "chief", role: "ADMIN", isSuperAdmin: true, username: "admin" }
  const ordinaryAdmin = { id: "admin2", role: "ADMIN", isSuperAdmin: false, username: "admin2" }
  const coordinator = { id: "coord1", role: "COORDINATOR", isSuperAdmin: false, username: "coord" }
  const staff = { id: "staff1", role: "STAFF", isSuperAdmin: false, username: "staff" }

  it("allows both super admins and ordinary admins to manage or delete coordinators", () => {
    expect(canManageAccount(chief, coordinator)).toBe(true)
    expect(canDeleteAccount(chief, coordinator)).toBe(true)
    expect(canManageAccount(ordinaryAdmin, coordinator)).toBe(true)
    expect(canDeleteAccount(ordinaryAdmin, coordinator)).toBe(true)
    expect(canManageAccount(coordinator, staff)).toBe(false)
    expect(canDeleteAccount(coordinator, staff)).toBe(false)
  })
})

describe("coordinator quick actions", () => {
  it("gives achievement, certificate, skill, portfolio, and news shortcuts without admin/system shortcuts", () => {
    const keys = quickActionsFor("COORDINATOR").map((item) => item.key)
    expect(keys).toEqual(expect.arrayContaining(["giveXp", "reviewCertificates", "addCertificate", "assessSkills", "announcement", "portfolio"]))
    expect(keys).not.toContain("createAccount")
    expect(keys).not.toContain("backup")
    expect(keys).not.toContain("attendance")
  })
})

describe("csv export formatting and formula-injection neutralization", () => {
  it("escapes dangerous leading characters and quotes RFC-4180 cells with UTF-8 BOM", () => {
    expect(csvCell("=CMD()")).toBe("'=CMD()")
    expect(csvCell("+SUM(A1)")).toBe("'+SUM(A1)")
    expect(csvCell("-100")).toBe("'-100")
    expect(csvCell("@IMPORT")).toBe("'@IMPORT")
    expect(csvCell("Matematika, 1-o‘rin")).toBe("\"Matematika, 1-o‘rin\"")
    expect(csvCell('Quote "test"')).toBe('"Quote ""test"""')
    const csv = buildCsv(["Ism", "Izoh"], [["Ali", "=1+1"]])
    expect(csv.startsWith("\uFEFFIsm,Izoh\r\n")).toBe(true)
    expect(csv).toContain("Ali,'=1+1\r\n")
  })
})
