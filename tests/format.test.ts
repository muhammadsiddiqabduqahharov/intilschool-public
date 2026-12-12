import { describe, expect, it } from "vitest"
import { formatDateTimeValue, formatDateValue, formatMonthKey } from "../src/lib/format"

describe("school-time formatting", () => {
  it("keeps a timestamp on its Tashkent calendar day after midnight", () => {
    // 01:30 on 15 September in Tashkent is still 14 September in UTC.
    const instant = new Date("2026-09-15T01:30:00+05:00")
    expect(formatDateValue(instant, "uz")).toBe("15-sentabr, 2026")
    expect(formatDateTimeValue(instant, "uz")).toBe("15-sentabr, 2026 · 01:30")
  })

  it("keeps a late-evening timestamp on the same day", () => {
    const instant = new Date("2026-09-14T23:45:00+05:00")
    expect(formatDateTimeValue(instant, "uz")).toBe("14-sentabr, 2026 · 23:45")
  })

  it("reads a stored ISO timestamp string the same way as a Date", () => {
    const iso = "2026-01-01T02:00:00+05:00"
    expect(formatDateTimeValue(iso, "uz")).toBe(formatDateTimeValue(new Date(iso), "uz"))
    expect(formatDateValue(iso, "uz")).toBe("1-yanvar, 2026")
  })

  it("treats a plain calendar date as a calendar date, not an instant", () => {
    // Achievement dates are stored as YYYY-MM-DD and must never shift.
    expect(formatDateValue("2026-09-14", "uz")).toBe("14-sentabr, 2026")
    expect(formatDateValue("2026-01-01", "en")).toBe("January 1, 2026")
  })

  it("renders each supported language", () => {
    expect(formatDateValue("2026-09-14", "ru")).toBe("14 сентября 2026 г.")
    expect(formatDateValue("2026-09-14", "en")).toBe("September 14, 2026")
    expect(formatMonthKey("2026-09", "uz")).toBe("sentabr 2026")
    expect(formatMonthKey("not-a-month", "uz")).toBe("not-a-month")
  })

  it("returns the original text for an unparsable value", () => {
    expect(formatDateValue("qachondir", "uz")).toBe("qachondir")
    expect(formatDateTimeValue("qachondir", "uz")).toBe("qachondir")
  })
})
