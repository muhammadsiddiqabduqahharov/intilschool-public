import { tr } from "./text"
// Kept dependency-free on purpose: the browser bundle imports this module from
// the login and password screens, and pulling a validation library in for four
// regular expressions shipped the whole runtime on the first painted page.
export const passwordRequirement = tr("Kamida 12 belgi, katta-kichik harf, raqam va maxsus belgi; ko‘pi bilan 72 UTF-8 bayt.")

export const PASSWORD_MIN_LENGTH = 12
export const PASSWORD_MAX_LENGTH = 72

export const passwordFitsBcrypt = (value: string) => new TextEncoder().encode(value).byteLength <= PASSWORD_MAX_LENGTH

export function isStrongPassword(value: unknown): value is string {
  return typeof value === 'string'
    && value.length >= PASSWORD_MIN_LENGTH
    && value.length <= PASSWORD_MAX_LENGTH
    && /[a-z]/.test(value)
    && /[A-Z]/.test(value)
    && /[0-9]/.test(value)
    && /[^A-Za-z0-9]/.test(value)
    && passwordFitsBcrypt(value)
}
