import { describe, expect, it } from "vitest"

import { findNavEntry, canSee } from "../src/app/navigation"
import { quickActionsFor } from "../src/features/dashboard/quick-actions"
import {
  SKILL_LEVELS,
  addDays,
  averageLevel,
  certificateValidity,
  daysBetween,
  defaultExpiry,
  skillLevelName,
} from "../shared/skills"

describe("skill rubric", () => {
  it("is a five-step mastery scale, not a mark", () => {
    expect(SKILL_LEVELS.map((item) => item.level)).toEqual([1, 2, 3, 4, 5])
    expect(skillLevelName(1)).toBe(SKILL_LEVELS[0].name)
    expect(averageLevel([])).toBeNull()
    expect(averageLevel([3, 4, 4])).toBe(3.7)
  })
})

describe("certificate dates", () => {
  const today = "2026-09-17"

  it("classifies validity with a 60-day warning window", () => {
    expect(certificateValidity(null, today)).toBe("PERMANENT")
    expect(certificateValidity("2026-09-16", today)).toBe("EXPIRED")
    expect(certificateValidity(today, today)).toBe("EXPIRING")
    expect(certificateValidity(addDays(today, 60), today)).toBe("EXPIRING")
    expect(certificateValidity(addDays(today, 61), today)).toBe("VALID")
  })

  it("adds calendar months and clamps month ends", () => {
    expect(defaultExpiry("2026-01-31", 1)).toBe("2026-02-28")
    expect(defaultExpiry("2027-12-31", 2)).toBe("2028-02-29")
    expect(defaultExpiry("2026-05-10", 24)).toBe("2028-05-10")
    expect(defaultExpiry("2026-05-10", null)).toBeNull()
  })

  it("counts days across a month boundary", () => {
    expect(daysBetween("2026-02-27", "2026-03-02")).toBe(3)
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28")
  })
})

describe("skills navigation", () => {
  it("opens the skills page for every school role", () => {
    const entry = findNavEntry("/skills")
    expect(entry).toBeTruthy()
    for (const role of ["ADMIN", "STAFF", "TEACHER", "STUDENT"] as const) expect(canSee(entry!.item, role)).toBe(true)
  })

  it("offers each role only its own skills shortcut", () => {
    const keys = (role: "ADMIN" | "STAFF" | "TEACHER" | "STUDENT") => quickActionsFor(role).map((action) => action.key)
    expect(keys("ADMIN")).toEqual(expect.arrayContaining(["assessSkills", "reviewCertificates", "giveXp"]))
    expect(keys("STAFF")).not.toContain("giveXp")
    // Class teachers enter certificates; students never do.
    expect(keys("TEACHER")).toEqual(expect.arrayContaining(["assessSkills", "addCertificate"]))
    expect(keys("TEACHER")).not.toContain("reviewCertificates")
    expect(keys("STUDENT")).not.toContain("addCertificate")
    expect(keys("STUDENT")).not.toContain("assessSkills")
  })
})
