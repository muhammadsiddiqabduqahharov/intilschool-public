export function schoolDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tashkent", year: "numeric", month: "2-digit", day: "2-digit" }).format(date)
}

export function schoolMonth(date = new Date()) { return schoolDate(date).slice(0, 7) }

export function schoolYearStart(date = new Date()) {
  const [year, month] = schoolDate(date).split("-").map(Number)
  return month >= 9 ? year : year - 1
}

export function academicPeriod(month: string) {
  const [year, number] = month.split("-").map(Number)
  const start = number >= 9 ? year : year - 1
  return { year: String(start), start: `${start}-09`, end: `${start + 1}-08` }
}

export function dateOnly(value: unknown) {
  if (!value) return ''
  const str = String(value)
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10)
  const d = value instanceof Date ? value : new Date(str)
  if (!Number.isNaN(d.getTime())) {
    // Convert to YYYY-MM-DD using local time to avoid UTC shift
    const y = d.getFullYear(), m = String(d.getMonth() + 1).padStart(2, '0'), day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }
  return str.slice(0, 10)
}
export function normalizeAcademicYear(value: string) { return value.trim().replace('-', '–') }
export function validAcademicYear(value: string) {
  const match = normalizeAcademicYear(value).match(/^(20\d{2})–(20\d{2})$/)
  return Boolean(match && Number(match[2]) === Number(match[1]) + 1)
}
export function daysInMonth(month: string) {
  const [year, number] = month.split('-').map(Number)
  return new Date(Date.UTC(year, number, 0)).getUTCDate()
}
