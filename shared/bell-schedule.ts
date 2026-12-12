export const REGULAR_BREAK_MINUTES = 5

export type BellProfileKey = "JUNIOR" | "SENIOR"

export type BellProfile = {
  key: BellProfileKey
  name: string
  grades: number[]
  bigBreakAfter: number
  bigBreakMinutes: number
}

export type BellScheduleSettings = {
  firstLessonStart: string
  lessonDurationMinutes: number
  periodCount: number
  periodDurations: number[]
  regularBreakMinutes: 5
  bigBreakEnabled?: boolean
  secondShiftPeriodFrom?: number | null
  secondShiftStart?: string | null
  secondShiftGrades?: number[]
  profiles: BellProfile[]
}

export type BellSlot = {
  periodNumber: number
  startTime: string
  endTime: string
  durationMinutes: number
  breakAfterMinutes: number
  isBigBreakAfter: boolean
  shiftNumber: 1 | 2
  shiftPeriodNumber: number
}

export type BellScheduleProfile = BellProfile & { slots: BellSlot[] }
export type BellSchedule = Omit<BellScheduleSettings, "profiles"> & { profiles: BellScheduleProfile[] }

function timeToMinutes(value: string) {
  const [hours, minutes] = value.split(":").map(Number)
  return hours * 60 + minutes
}

function minutesToTime(value: number) {
  const hours = Math.floor(value / 60)
  const minutes = value % 60
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
}

export function hasTwoShifts(settings: Pick<BellScheduleSettings, "periodCount" | "secondShiftPeriodFrom" | "secondShiftStart">) {
  return Boolean(
    settings.secondShiftPeriodFrom
    && settings.secondShiftStart
    && settings.secondShiftPeriodFrom >= 2
    && settings.secondShiftPeriodFrom <= settings.periodCount,
  )
}

export function hasBigBreak(settings: Pick<BellScheduleSettings, "bigBreakEnabled">) {
  return settings.bigBreakEnabled !== false
}

export function buildProfileSlots(settings: BellScheduleSettings, profile: BellProfile): BellSlot[] {
  const slots: BellSlot[] = []
  const bigBreakEnabled = hasBigBreak(settings)
  const twoShifts = hasTwoShifts(settings)
  const splitFrom = twoShifts ? Number(settings.secondShiftPeriodFrom) : null
  const secondStart = twoShifts && settings.secondShiftStart ? timeToMinutes(settings.secondShiftStart) : null
  let cursor = timeToMinutes(settings.firstLessonStart)
  for (let periodNumber = 1; periodNumber <= settings.periodCount; periodNumber += 1) {
    if (splitFrom !== null && secondStart !== null && periodNumber === splitFrom) {
      const previous = slots.at(-1)
      if (previous && secondStart >= timeToMinutes(previous.endTime)) {
        previous.breakAfterMinutes = secondStart - timeToMinutes(previous.endTime)
        previous.isBigBreakAfter = false
        cursor = secondStart
      }
    }
    const durationMinutes = settings.periodDurations[periodNumber - 1] ?? settings.lessonDurationMinutes
    const end = cursor + durationMinutes
    const isSecondShift = splitFrom !== null && periodNumber >= splitFrom
    const isLastOfShift = splitFrom !== null && periodNumber === splitFrom - 1
    const isBigBreakAfter = bigBreakEnabled && !isLastOfShift && periodNumber === profile.bigBreakAfter
    const breakAfterMinutes = isBigBreakAfter ? profile.bigBreakMinutes : REGULAR_BREAK_MINUTES
    slots.push({
      periodNumber,
      startTime: minutesToTime(cursor),
      endTime: minutesToTime(end),
      durationMinutes,
      breakAfterMinutes,
      isBigBreakAfter,
      shiftNumber: isSecondShift ? 2 : 1,
      shiftPeriodNumber: isSecondShift && splitFrom !== null ? periodNumber - splitFrom + 1 : periodNumber,
    })
    cursor = end + breakAfterMinutes
  }
  return slots
}

export function withGeneratedSlots(settings: BellScheduleSettings): BellSchedule {
  return { ...settings, profiles: settings.profiles.map((profile) => ({ ...profile, slots: buildProfileSlots(settings, profile) })) }
}

export function gradeUsesSecondShift(settings: Pick<BellScheduleSettings, "periodCount" | "secondShiftPeriodFrom" | "secondShiftStart" | "secondShiftGrades">, grade?: number | null) {
  if (grade == null || !hasTwoShifts(settings)) return false
  return (settings.secondShiftGrades ?? []).includes(grade)
}

export function visiblePeriodsForGrade(settings: Pick<BellScheduleSettings, "periodCount" | "secondShiftPeriodFrom" | "secondShiftStart" | "secondShiftGrades">, grade?: number | null) {
  const all = Array.from({ length: settings.periodCount }, (_, index) => index + 1)
  if (!hasTwoShifts(settings) || !(settings.secondShiftGrades?.length)) return all
  const splitFrom = Number(settings.secondShiftPeriodFrom)
  if (grade == null) return all
  return gradeUsesSecondShift(settings, grade)
    ? all.filter((period) => period >= splitFrom)
    : all.filter((period) => period < splitFrom)
}

export function profileForGrade(schedule: BellSchedule, grade?: number | null): BellScheduleProfile | undefined {
  if (grade != null) {
    const exact = schedule.profiles.find((profile) => profile.grades.includes(grade))
    if (exact) return exact
  }
  return schedule.profiles[0]
}

export function slotForGrade(schedule: BellSchedule, periodNumber: number, grade?: number | null) {
  return profileForGrade(schedule, grade)?.slots.find((slot) => slot.periodNumber === periodNumber)
}

export function shiftSummaryForGrade(schedule: BellSchedule, grade?: number | null) {
  const profile = profileForGrade(schedule, grade)
  const slots = profile?.slots ?? []
  if (!slots.length) return null
  const splitFrom = hasTwoShifts(schedule) ? Number(schedule.secondShiftPeriodFrom) : null
  const inSecond = gradeUsesSecondShift(schedule, grade)
  const relevant = splitFrom && (schedule.secondShiftGrades?.length ?? 0) > 0 && grade != null
    ? slots.filter((slot) => (inSecond ? slot.periodNumber >= splitFrom : slot.periodNumber < splitFrom))
    : slots
  const first = relevant[0]
  const last = relevant.at(-1)
  if (!first || !last) return null
  return {
    shiftNumber: (inSecond ? 2 : 1) as 1 | 2,
    startTime: first.startTime,
    endTime: last.endTime,
    lessonCount: relevant.length,
    slots: relevant,
  }
}

export function bellScheduleEndsBeforeMidnight(settings: BellScheduleSettings) {
  const splitFrom = hasTwoShifts(settings) ? Number(settings.secondShiftPeriodFrom) : null
  const secondStart = hasTwoShifts(settings) && settings.secondShiftStart ? timeToMinutes(settings.secondShiftStart) : null
  return settings.profiles.every((profile) => {
    const slots = buildProfileSlots(settings, profile)
    if (splitFrom !== null && secondStart !== null) {
      const before = slots.find((slot) => slot.periodNumber === splitFrom - 1)
      if (before && timeToMinutes(before.endTime) > secondStart) return false
    }
    const last = slots.at(-1)
    return Boolean(last && timeToMinutes(last.endTime) < 24 * 60)
  })
}
