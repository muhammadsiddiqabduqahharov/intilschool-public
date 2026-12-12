import { tr } from "./text"
// Shared by the profile form and the API so both accept exactly the same values.
export const PROFILE_LIMITS = {
  name: 60,
  place: 80,
  address: 240,
  phone: 40,
  email: 254,
  position: 100,
} as const

export const PROFILE_FIELD_MESSAGES: Record<string, string> = {
  firstName: tr("Ism 1–{name} belgidan iborat bo‘lsin.", { name: PROFILE_LIMITS.name }),
  lastName: tr("Familiya {name} belgidan oshmasin.", { name: PROFILE_LIMITS.name }),
  middleName: tr("Otasining ismi {name} belgidan oshmasin.", { name: PROFILE_LIMITS.name }),
  birthDate: tr("Tug‘ilgan sana noto‘g‘ri yoki kelajakdagi sana kiritilgan."),
  pinfl: tr("JShShIR 14 ta raqamdan iborat bo‘lsin yoki bo‘sh qoldiring."),
  country: tr("Davlat nomi {place} belgidan oshmasin.", { place: PROFILE_LIMITS.place }),
  region: tr("Viloyat nomi {place} belgidan oshmasin.", { place: PROFILE_LIMITS.place }),
  district: tr("Tuman nomi {place} belgidan oshmasin.", { place: PROFILE_LIMITS.place }),
  address: tr("Manzil {address} belgidan oshmasin.", { address: PROFILE_LIMITS.address }),
  phone: tr("Telefon raqam {phone} belgidan oshmasin.", { phone: PROFILE_LIMITS.phone }),
  email: tr("Email manzil noto‘g‘ri kiritilgan."),
  position: tr("Lavozim {position} belgidan oshmasin.", { position: PROFILE_LIMITS.position }),
}

/**
 * Older records and hand-typed values use day-first dates (12.05.1990). The
 * date input and the API both need YYYY-MM-DD; anything else is left as-is so
 * validation can report it instead of silently discarding it.
 */
export function normalizeBirthDate(value: string) {
  const trimmed = value.trim()
  const dayFirst = trimmed.match(/^(\d{2})[./-](\d{2})[./-](\d{4})$/)
  return dayFirst ? `${dayFirst[3]}-${dayFirst[2]}-${dayFirst[1]}` : trimmed
}
