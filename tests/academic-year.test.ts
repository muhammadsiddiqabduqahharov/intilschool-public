import { describe, expect, it } from "vitest"

import { academicYearLabel, academicYearMonths, academicYearStart } from "../src/lib/academic-year"

describe("academic year", () => {
  it("starts in September and ends in August of the following year", () => {
    expect(academicYearMonths("2026").map((item) => item.monthKey)).toEqual([
      "2026-09", "2026-10", "2026-11", "2026-12",
      "2027-01", "2027-02", "2027-03", "2027-04",
      "2027-05", "2027-06", "2027-07", "2027-08",
    ])
    expect(academicYearLabel("2026")).toBe("2026–2027")
  })

  it("selects the correct academic start year around September", () => {
    expect(academicYearStart(new Date(2026, 8, 1))).toBe(2026)
    expect(academicYearStart(new Date(2026, 7, 31))).toBe(2025)
  })
})
