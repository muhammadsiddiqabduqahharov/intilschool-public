export const ACADEMIC_MONTH_ORDER = [9, 10, 11, 12, 1, 2, 3, 4, 5, 6, 7, 8] as const

export function academicYearStart(date = new Date()) {
  return schoolYearStart(date)
}

export function academicYearLabel(startYear: string | number) {
  const year = Number(startYear)
  return Number.isInteger(year) ? `${year}–${year + 1}` : String(startYear)
}

export function academicYearMonths(startYear: string | number) {
  const year = Number(startYear)
  if (!Number.isInteger(year)) return []
  return ACADEMIC_MONTH_ORDER.map((month) => ({
    month,
    monthKey: `${month >= 9 ? year : year + 1}-${String(month).padStart(2, "0")}`,
  }))
}
import { schoolYearStart } from "../../shared/school-date"

/** The academic year (by its starting calendar year) a month belongs to: 2027-03 → 2026. */
export function academicYearOfMonth(monthKey: string) {
  const [year, month] = monthKey.split("-").map(Number)
  return month >= 9 ? year : year - 1
}
