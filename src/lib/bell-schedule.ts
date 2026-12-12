import {
  hasBigBreak,
  profileForGrade,
  slotForGrade,
  withGeneratedSlots,
  type BellSchedule,
  type BellScheduleSettings,
} from "../../shared/bell-schedule"
import { tr } from "../../shared/text"

export * from "../../shared/bell-schedule"

export const DEFAULT_BELL_SCHEDULE: BellSchedule = withGeneratedSlots({
  firstLessonStart: "08:30",
  lessonDurationMinutes: 45,
  periodCount: 8,
  periodDurations: Array(8).fill(45),
  regularBreakMinutes: 5,
  bigBreakEnabled: true,
  profiles: [
    { key: "JUNIOR", name: "5–8-sinflar", grades: [5, 6, 7, 8], bigBreakAfter: 3, bigBreakMinutes: 45 },
    { key: "SENIOR", name: "9–11-sinflar", grades: [9, 10, 11], bigBreakAfter: 4, bigBreakMinutes: 45 },
  ],
} satisfies BellScheduleSettings)

export function getSlotTimes(schedule: BellSchedule, period: number, grade?: number | null) {
  const slot = slotForGrade(schedule, period, grade) ?? schedule.profiles[0]?.slots[0]
  return { start: slot?.startTime ?? "08:30", end: slot?.endTime ?? "09:15" }
}

export function getBigBreakInfo(schedule: BellSchedule, grade?: number | null) {
  const enabled = hasBigBreak(schedule)
  const profile = profileForGrade(schedule, grade)
  const before = profile?.slots.find((slot) => slot.periodNumber === profile.bigBreakAfter)
  const after = profile?.slots.find((slot) => slot.periodNumber === profile.bigBreakAfter + 1)
  return {
    enabled,
    afterPeriod: profile?.bigBreakAfter ?? 3,
    start: before?.endTime ?? "10:55",
    end: after?.startTime ?? "11:40",
    durationMinutes: profile?.bigBreakMinutes ?? 45,
    gradesLabel: profile?.grades.length ? tr("{value}-sinflar", { value: profile.grades.join(", ") }) : tr("Barcha sinflar"),
    title: tr("Katta tanaffus"),
    description: tr("{value}-soatdan keyin", { value: profile?.bigBreakAfter ?? 3 }),
  }
}
