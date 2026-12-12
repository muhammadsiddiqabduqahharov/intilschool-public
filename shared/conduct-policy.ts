import { tr } from "./text"
/**
 * "Eng odobli o‘quvchi" nomination rules, shared by the API and the page.
 *
 * The administrator appoints nominators. A nominator is appointed either for
 * one class (names that class's 3 students) or for the whole school (may fill
 * every class board and also names the school's 5 students).
 */
export const CONDUCT_CLASS_LIMIT = 3
export const CONDUCT_SCHOOL_LIMIT = 5
export const CONDUCT_REASON_MAX = 500

export type ConductScope = "CLASS" | "SCHOOL"
/** classId null means the whole school. */
export type ConductGrant = { classId: string | null }
export type ConductActor = { role: string }

/** Month 'YYYY-MM', or 'YYYY' for the academic year that starts in September of YYYY. */
export function isConductPeriod(value: string) {
  return /^\d{4}(-(0[1-9]|1[0-2]))?$/.test(value)
}

/** A nomination may not be announced for a period that has not started yet. */
export function isFutureConductPeriod(periodKey: string, today: string) {
  if (periodKey.length === 7) return periodKey > today.slice(0, 7)
  const [year, month] = today.split("-").map(Number)
  const currentAcademicYear = month >= 9 ? year : year - 1
  return Number(periodKey) > currentAcademicYear
}

export function conductLimit(scope: ConductScope) {
  return scope === "CLASS" ? CONDUCT_CLASS_LIMIT : CONDUCT_SCHOOL_LIMIT
}

export function canNominateConduct(actor: ConductActor, grants: readonly ConductGrant[], scope: ConductScope, classId: string | null) {
  if (actor.role === "ADMIN") return true
  if (actor.role === "STUDENT") return false
  if (grants.some((grant) => grant.classId === null)) return true
  return scope === "CLASS" && classId != null && grants.some((grant) => grant.classId === classId)
}

/** Only staff and teachers can be appointed; the administrator already holds every right. */
export function canBeConductNominator(role: string) {
  return role === "STAFF" || role === "TEACHER"
}

/** Returns an error message, or null when the ordered list is acceptable. */
export function conductListProblem(scope: ConductScope, studentIds: readonly string[]) {
  if (studentIds.length > conductLimit(scope)) {
    return scope === "CLASS" ? tr("Har bir sinfdan ko‘pi bilan {CONDUCT_CLASS_LIMIT} ta o‘quvchi tanlanadi.", { CONDUCT_CLASS_LIMIT: CONDUCT_CLASS_LIMIT }) : tr("Maktab bo‘yicha ko‘pi bilan {CONDUCT_SCHOOL_LIMIT} ta o‘quvchi tanlanadi.", { CONDUCT_SCHOOL_LIMIT: CONDUCT_SCHOOL_LIMIT })
  }
  if (new Set(studentIds).size !== studentIds.length) return tr("Bitta o‘quvchi ro‘yxatda ikki marta bo‘lishi mumkin emas.")
  return null
}
