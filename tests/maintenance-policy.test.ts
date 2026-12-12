import { describe, expect, it } from "vitest"

import { canAccessDuringMaintenance } from "../netlify/functions/maintenance"

describe("maintenance access policy", () => {
  it("keeps every role available while maintenance is disabled", () => {
    expect(canAccessDuringMaintenance("ADMIN", false)).toBe(true)
    expect(canAccessDuringMaintenance("STAFF", false)).toBe(true)
    expect(canAccessDuringMaintenance("TEACHER", false)).toBe(true)
    expect(canAccessDuringMaintenance("STUDENT", false)).toBe(true)
  })

  it("allows only administrators while maintenance is enabled", () => {
    expect(canAccessDuringMaintenance("ADMIN", true)).toBe(true)
    expect(canAccessDuringMaintenance("STAFF", true)).toBe(false)
    expect(canAccessDuringMaintenance("TEACHER", true)).toBe(false)
    expect(canAccessDuringMaintenance("STUDENT", true)).toBe(false)
  })
})
