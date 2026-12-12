import { describe, expect, it } from "vitest"
import { classLeaderboards } from "../shared/league-rankings"
import {
  CLASS_SECTIONS,
  LOGIN_PREFIX_REGEX,
  matchesSchoolPrefix,
  normalizeLoginPrefix,
  prefixedUsernameStarter,
} from "../shared/school-codes"

describe("school codes and login prefixes", () => {
  it("supports extended class sections D and E alongside A, B, V, G", () => {
    expect(CLASS_SECTIONS).toContain("A")
    expect(CLASS_SECTIONS).toContain("B")
    expect(CLASS_SECTIONS).toContain("V")
    expect(CLASS_SECTIONS).toContain("G")
    expect(CLASS_SECTIONS).toContain("D")
    expect(CLASS_SECTIONS).toContain("E")
  })

  it("normalizes login prefixes safely", () => {
    expect(normalizeLoginPrefix(" 47-Maktab ")).toBe("47maktab")
    expect(normalizeLoginPrefix("47")).toBe("47")
    expect(LOGIN_PREFIX_REGEX.test(normalizeLoginPrefix("47"))).toBe(true)
    expect(LOGIN_PREFIX_REGEX.test("")).toBe(false)
  })

  it("generates student logins starting with <prefix>_st without class names", () => {
    expect(prefixedUsernameStarter("47", "STUDENT")).toBe("47_st")
    expect(prefixedUsernameStarter("47", "STAFF")).toBe("47_")
    expect(prefixedUsernameStarter("47", "ADMIN")).toBe("47_")
    expect(prefixedUsernameStarter("", "STUDENT")).toBe("")
  })

  it("detects matching school prefixes on login", () => {
    expect(matchesSchoolPrefix("47_st001", "47")).toBe(true)
    expect(matchesSchoolPrefix("47_admin", "47")).toBe(true)
    expect(matchesSchoolPrefix("470_st001", "47")).toBe(false)
    expect(matchesSchoolPrefix("st.10a.01", "47")).toBe(false)
  })

  it("orders class leaderboards across A, B, V, G, D, E sections", () => {
    const boards = classLeaderboards([
      { studentId: "1", fullName: "Student E", className: "9-E", totalXp: 10 },
      { studentId: "2", fullName: "Student D", className: "9-D", totalXp: 20 },
      { studentId: "3", fullName: "Student G", className: "9-G", totalXp: 30 },
      { studentId: "4", fullName: "Student B", className: "9-B", totalXp: 40 },
    ])
    expect(boards.map((board) => board.className)).toEqual(["9-B", "9-G", "9-D", "9-E"])
  })
})
