import { currentLanguage } from "@/i18n/runtime"
import type { Language } from "@/i18n/types"

const monthNames: Record<Language, string[]> = {
  uz: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr"],
  kaa: ["yanvar", "fevral", "mart", "aprel", "may", "iyun", "iyul", "avgust", "sentyabr", "oktyabr", "noyabr", "dekabr"],
  ru: ["январь", "февраль", "март", "апрель", "май", "июнь", "июль", "август", "сентябрь", "октябрь", "ноябрь", "декабрь"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
}

const russianDateMonths = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]

export function monthName(month: number, language: Language = currentLanguage()) {
  return monthNames[language]?.[month - 1] ?? String(month)
}

export function formatMonthKey(monthKey: string, language: Language = currentLanguage()) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monthKey)
  if (!match) return monthKey
  const year = Number(match[1])
  const month = Number(match[2])
  const name = monthName(month, language)
  return language === "ru" ? `${name} ${year} г.` : `${name} ${year}`
}

const SCHOOL_TIME_ZONE = "Asia/Tashkent"

// Every timestamp the API returns is an instant, and the school operates in a
// single fixed zone. Rendering through toISOString() reported the UTC calendar
// day, so between 00:00 and 05:00 local time the date was shown one day early.
const schoolDayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: SCHOOL_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
})
const schoolClockFormat = new Intl.DateTimeFormat("en-GB", {
  timeZone: SCHOOL_TIME_ZONE, hour: "2-digit", minute: "2-digit", hour12: false,
})

function dateParts(value: string | Date) {
  // A plain YYYY-MM-DD string is already a calendar day: reading it as an
  // instant would shift it by the zone offset, so match it before parsing.
  const raw = value instanceof Date ? "" : String(value)
  const literal = /^(\d{4})-(\d{2})-(\d{2})(?!T)/.exec(raw)
  if (literal) return { year: Number(literal[1]), month: Number(literal[2]), day: Number(literal[3]) }

  const date = value instanceof Date ? value : new Date(raw)
  if (Number.isNaN(date.getTime())) return null
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(schoolDayFormat.format(date))
  if (!match) return null
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) }
}

export function formatDateValue(value: string | Date, language: Language = currentLanguage()) {
  const parts = dateParts(value)
  if (!parts) return String(value)
  if (language === "en") return `${monthName(parts.month, language)} ${parts.day}, ${parts.year}`
  if (language === "ru") return `${parts.day} ${russianDateMonths[parts.month - 1]} ${parts.year} г.`
  return `${parts.day}-${monthName(parts.month, language)}, ${parts.year}`
}

export function formatDateTimeValue(value: string | Date, language: Language = currentLanguage()) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  // Day and clock must come from the same zone, or they describe two moments.
  return `${formatDateValue(date, language)} · ${schoolClockFormat.format(date)}`
}
