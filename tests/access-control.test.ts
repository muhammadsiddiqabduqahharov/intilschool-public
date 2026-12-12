import { describe, expect, it } from "vitest"

import {
  ADMIN_ONLY_ROLES,
  MANAGEMENT_ROLES,
  hasRole,
} from "../src/auth/access-control"

describe("role visibility policy", () => {
  it("keeps administrator modules administrator-only", () => {
    expect(hasRole("ADMIN", ADMIN_ONLY_ROLES)).toBe(true)
    expect(hasRole("STAFF", ADMIN_ONLY_ROLES)).toBe(false)
    expect(hasRole("TEACHER", ADMIN_ONLY_ROLES)).toBe(false)
    expect(hasRole("STUDENT", ADMIN_ONLY_ROLES)).toBe(false)
  })

  it("keeps management modules restricted", () => {
    expect(hasRole("STAFF", MANAGEMENT_ROLES)).toBe(true)
    expect(hasRole("TEACHER", MANAGEMENT_ROLES)).toBe(false)
  })
})
