import { describe, expect, it } from "vitest"

import { canViewPersonalResults } from "../netlify/functions/privacy-policy"

describe("personal result privacy", () => {
  it("allows students to view only their own results", () => {
    expect(canViewPersonalResults({ id: "student-a", role: "STUDENT" }, "student-a")).toBe(true)
    expect(canViewPersonalResults({ id: "student-a", role: "STUDENT" }, "student-b")).toBe(false)
  })

  it("allows teachers to view only their own personal results", () => {
    expect(canViewPersonalResults({ id: "teacher-a", role: "TEACHER" }, "teacher-a")).toBe(true)
    expect(canViewPersonalResults({ id: "teacher-a", role: "TEACHER" }, "teacher-b")).toBe(false)
  })

  it("allows authorized school management to inspect user results", () => {
    expect(canViewPersonalResults({ id: "admin", role: "ADMIN" }, "student-a")).toBe(true)
    expect(canViewPersonalResults({ id: "director", role: "STAFF" }, "teacher-a")).toBe(true)
  })
})
