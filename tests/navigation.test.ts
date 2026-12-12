import { describe, expect, it } from "vitest"

import { safeReturnPath } from "../src/auth/navigation"

describe("authenticated return path", () => {
  it("preserves a local deep link", () => {
    expect(safeReturnPath("/portfolio?studentId=123#results")).toBe("/portfolio?studentId=123#results")
  })

  it("rejects external and recursive login redirects", () => {
    expect(safeReturnPath("https://evil.example/path")).toBe("/dashboard")
    expect(safeReturnPath("//evil.example/path")).toBe("/dashboard")
    expect(safeReturnPath("/login?from=/admin")).toBe("/dashboard")
  })
})
