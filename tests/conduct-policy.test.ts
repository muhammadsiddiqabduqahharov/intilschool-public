import { describe, expect, it } from "vitest"

import { canBeConductNominator, canNominateConduct, conductListProblem, isConductPeriod, isFutureConductPeriod } from "../shared/conduct-policy"

describe("conduct nomination policy", () => {
  const classA = "10000000-0000-4000-8000-000000000001"
  const classB = "10000000-0000-4000-8000-000000000002"

  it("lets the administrator decide everything without an appointment", () => {
    expect(canNominateConduct({ role: "ADMIN" }, [], "SCHOOL", null)).toBe(true)
    expect(canNominateConduct({ role: "ADMIN" }, [], "CLASS", classA)).toBe(true)
  })

  it("keeps a class nominator to their own class and away from the school TOP-5", () => {
    const grants = [{ classId: classA }]
    expect(canNominateConduct({ role: "TEACHER" }, grants, "CLASS", classA)).toBe(true)
    expect(canNominateConduct({ role: "TEACHER" }, grants, "CLASS", classB)).toBe(false)
    expect(canNominateConduct({ role: "TEACHER" }, grants, "SCHOOL", null)).toBe(false)
  })

  it("gives a school-wide nominator every class and the school list", () => {
    const grants = [{ classId: null }]
    expect(canNominateConduct({ role: "STAFF" }, grants, "SCHOOL", null)).toBe(true)
    expect(canNominateConduct({ role: "STAFF" }, grants, "CLASS", classB)).toBe(true)
  })

  it("never lets a student or an unappointed teacher nominate", () => {
    expect(canNominateConduct({ role: "STUDENT" }, [{ classId: null }], "CLASS", classA)).toBe(false)
    expect(canNominateConduct({ role: "TEACHER" }, [], "CLASS", classA)).toBe(false)
    expect(canBeConductNominator("STUDENT")).toBe(false)
    expect(canBeConductNominator("ADMIN")).toBe(false)
    expect(canBeConductNominator("TEACHER")).toBe(true)
  })

  it("limits lists to 3 per class and 5 for the school, without repeats", () => {
    expect(conductListProblem("CLASS", ["a", "b", "c"])).toBeNull()
    expect(conductListProblem("CLASS", ["a", "b", "c", "d"])).toMatch(/3/)
    expect(conductListProblem("SCHOOL", ["a", "b", "c", "d", "e"])).toBeNull()
    expect(conductListProblem("SCHOOL", ["a", "b", "c", "d", "e", "f"])).toMatch(/5/)
    expect(conductListProblem("SCHOOL", ["a", "a"])).toMatch(/ikki marta/)
  })

  it("accepts months and academic years, never a period that has not started", () => {
    expect(isConductPeriod("2026-09")).toBe(true)
    expect(isConductPeriod("2026")).toBe(true)
    expect(isConductPeriod("2026-13")).toBe(false)
    expect(isFutureConductPeriod("2026-10", "2026-09-18")).toBe(true)
    expect(isFutureConductPeriod("2026-09", "2026-09-18")).toBe(false)
    // In August the 2025–2026 academic year is still running; 2026–2027 starts in September.
    expect(isFutureConductPeriod("2026", "2026-08-20")).toBe(true)
    expect(isFutureConductPeriod("2026", "2026-09-01")).toBe(false)
  })
})
