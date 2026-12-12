import { describe, expect, it } from "vitest"

import { attendanceRate, previousMonth } from "../netlify/functions/dashboard-insights"
import { matchRoute } from "../netlify/functions/routes"
import { lessonProgress, percentDelta } from "../src/features/dashboard/metrics"
import { QUICK_ACTIONS, quickActionsFor } from "../src/features/dashboard/quick-actions"
import { sanitizeFavorites } from "../src/features/favorites/use-favorites"

describe("home insights endpoint", () => {
  it("is routed and read-only", () => {
    expect(matchRoute("/dashboard/insights", "GET").kind).toBe("found")
    expect(matchRoute("/dashboard/insights", "POST").kind).toBe("method-not-allowed")
  })

  it("steps back across a year boundary", () => {
    expect(previousMonth("2026-01")).toBe("2025-12")
    expect(previousMonth("2026-10")).toBe("2026-09")
  })

  it("reports no attendance rate without records", () => {
    expect(attendanceRate(0, 0)).toBeNull()
    expect(attendanceRate(941, 1000)).toBe(94.1)
  })
})

describe("home metrics", () => {
  it("never invents a comparison without a baseline", () => {
    expect(percentDelta(120, 0)).toBeNull()
    expect(percentDelta(110, 100)).toEqual({ direction: "up", label: "+10%" })
    expect(percentDelta(90, 100)).toEqual({ direction: "down", label: "−10%" })
    expect(percentDelta(100, 100)).toEqual({ direction: "flat", label: "0%" })
  })

  it("clamps lesson progress and rejects broken times", () => {
    expect(lessonProgress("10:20", "11:05", "10:42")).toBe(49)
    expect(lessonProgress("10:20", "11:05", "12:00")).toBe(100)
    expect(lessonProgress("10:20", "10:20", "10:20")).toBeNull()
    expect(lessonProgress(null, "11:05", "10:30")).toBeNull()
  })
})

describe("quick actions", () => {
  it("only offers actions whose page admits the role", () => {
    expect(quickActionsFor("STUDENT").map((action) => action.path)).not.toContain("/users")
    expect(quickActionsFor("TEACHER").map((action) => action.path)).not.toContain("/backups")
    expect(quickActionsFor("ADMIN").map((action) => action.key)).toContain("backup")
    expect(quickActionsFor(undefined)).toEqual([])
  })

  it("has a unique key for every action", () => {
    expect(new Set(QUICK_ACTIONS.map((action) => action.key)).size).toBe(QUICK_ACTIONS.length)
  })
})

describe("sidebar favorites", () => {
  it("drops unknown, duplicate and forbidden paths from storage", () => {
    expect(sanitizeFavorites(["/users", "/users", "/javascript:alert(1)", "/timetable"], "STUDENT")).toEqual(["/timetable"])
    expect(sanitizeFavorites(["/users", "/timetable"], "ADMIN")).toEqual(["/users", "/timetable"])
    expect(sanitizeFavorites("not-a-list", "STUDENT")).toEqual(["/dashboard", "/timetable", "/achievements"])
  })
})
