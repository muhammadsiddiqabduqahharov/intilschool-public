import { describe, expect, it } from "vitest"

import { NAVIGATION, canSee, findNavEntry, visibleNavigation } from "../src/app/navigation"
import { DEFAULT_ACCESSIBILITY, parseAccessibilitySettings } from "../src/features/accessibility/accessibility-context"
import { IDLE_COUNTDOWN_SECONDS, IDLE_WARNING_AFTER_MS, idlePhase } from "../src/features/session/idle-session-guard"
import { shellTranslations } from "../src/i18n/shell-translations"

const allItems = NAVIGATION.flatMap((group) => group.items)

describe("navigation as the single source of truth", () => {
  it("has unique paths and labels", () => {
    expect(new Set(allItems.map((item) => item.path)).size).toBe(allItems.length)
    expect(new Set(allItems.map((item) => item.labelKey)).size).toBe(allItems.length)
  })

  it("follows the agreed role matrix", () => {
    // A = admin, M = management (direktor), C = coordinator, T = teacher, S = student.
    const matrix: Record<string, string> = {
      "/dashboard": "AMCTS", "/operations": "AMCTS", "/news": "AMCTS",
      "/timetable": "AMCTS", "/club-schedule": "AMCTS", "/league": "AMCTS", "/achievements": "AMCS", "/skills": "AMCTS",
      "/portfolio": "AMCTS", "/teachers": "AMCTS", "/podcasts": "AMCTS", "/team": "AMCTS", /* "/teacher-awards": "AMT" — o‘chirilgan (ustozlar ligasi) */ "/conduct": "AMCTS",
      "/users": "AMC", "/classes": "AMC", "/subjects": "AMC",
      "/admin": "A", "/school": "A", "/backups": "A",
      "/security": "AMCTS", "/profile": "AMCTS",
    }
    const roles = { A: "ADMIN", M: "STAFF", C: "COORDINATOR", T: "TEACHER", S: "STUDENT" } as const
    expect(allItems.map((item) => item.path).sort()).toEqual(Object.keys(matrix).sort())
    for (const item of allItems) {
      for (const [letter, role] of Object.entries(roles)) {
        expect(canSee(item, role), `${role} ${item.path}`).toBe(matrix[item.path].includes(letter))
      }
    }
  })

  it("never shows a restricted entry when the role is unknown", () => {
    const visible = visibleNavigation(undefined).flatMap((group) => group.items)
    expect(visible.every((item) => !item.roles)).toBe(true)
  })

  it("resolves nested paths to their section for breadcrumbs", () => {
    expect(findNavEntry("/users")?.item.labelKey).toBe("users")
    expect(findNavEntry("/portfolio/123")?.item.labelKey).toBe("portfolio")
    expect(findNavEntry("/usersx")).toBeNull()
  })
})

describe("accessibility preferences", () => {
  it("rejects malformed or tampered storage values", () => {
    expect(parseAccessibilitySettings(null)).toEqual(DEFAULT_ACCESSIBILITY)
    expect(parseAccessibilitySettings("{not json")).toEqual(DEFAULT_ACCESSIBILITY)
    expect(parseAccessibilitySettings(JSON.stringify({ fontScale: 900, contrast: "yes" }))).toEqual(DEFAULT_ACCESSIBILITY)
    expect(parseAccessibilitySettings(JSON.stringify({ fontScale: 125, contrast: true }))).toEqual({ ...DEFAULT_ACCESSIBILITY, fontScale: 125, contrast: true })
  })
})

describe("idle session protection", () => {
  const start = 1_000_000
  it("stays active before the warning threshold", () => {
    // Warning plus countdown ends exactly at the server's one-hour idle limit.
    expect(IDLE_WARNING_AFTER_MS + IDLE_COUNTDOWN_SECONDS * 1000).toBe(60 * 60 * 1000)
    expect(idlePhase(start, start + IDLE_WARNING_AFTER_MS - 1).phase).toBe("active")
  })
  it("counts down, then expires", () => {
    expect(idlePhase(start, start + IDLE_WARNING_AFTER_MS)).toEqual({ phase: "warning", secondsLeft: IDLE_COUNTDOWN_SECONDS })
    expect(idlePhase(start, start + IDLE_WARNING_AFTER_MS + IDLE_COUNTDOWN_SECONDS * 1000).phase).toBe("expired")
  })
})

describe("shell translations", () => {
  it("covers every language with the same keys", () => {
    const shape = (value: unknown): unknown =>
      value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, shape(inner)])) : typeof value
    const reference = shape(shellTranslations.uz)
    for (const language of ["ru", "en", "kaa"] as const) expect(shape(shellTranslations[language]), language).toEqual(reference)
  })
})
