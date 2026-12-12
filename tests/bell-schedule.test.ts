import { describe, expect, it } from "vitest"

import { REGULAR_BREAK_MINUTES, buildProfileSlots, withGeneratedSlots, type BellScheduleSettings } from "../shared/bell-schedule"

const settings: BellScheduleSettings = {
  firstLessonStart: "08:30",
  lessonDurationMinutes: 45,
  periodCount: 8,
  periodDurations: Array(8).fill(45),
  regularBreakMinutes: 5,
  profiles: [
    { key: "JUNIOR", name: "5–8-sinflar", grades: [5, 6, 7, 8], bigBreakAfter: 3, bigBreakMinutes: 45 },
    { key: "SENIOR", name: "9–11-sinflar", grades: [9, 10, 11], bigBreakAfter: 4, bigBreakMinutes: 45 },
  ],
}

describe("bell schedule", () => {
  it("keeps every ordinary break fixed at five minutes", () => {
    const slots = buildProfileSlots(settings, settings.profiles[0])
    expect(REGULAR_BREAK_MINUTES).toBe(5)
    expect(slots.filter((slot) => !slot.isBigBreakAfter).every((slot) => slot.breakAfterMinutes === 5)).toBe(true)
  })

  it("staggered grade groups rejoin for period five", () => {
    const schedule = withGeneratedSlots(settings)
    const junior = schedule.profiles[0].slots
    const senior = schedule.profiles[1].slots
    expect(junior[2]).toMatchObject({ startTime: "10:10", endTime: "10:55", breakAfterMinutes: 45 })
    expect(junior[3]).toMatchObject({ startTime: "11:40", endTime: "12:25" })
    expect(senior[3]).toMatchObject({ startTime: "11:00", endTime: "11:45", breakAfterMinutes: 45 })
    expect(junior[4]).toMatchObject({ startTime: "12:30", endTime: "13:15" })
    expect(senior[4]).toMatchObject({ startTime: "12:30", endTime: "13:15" })
  })

  it("recalculates downstream times when the start or a lesson duration changes", () => {
    const changed = withGeneratedSlots({ ...settings, firstLessonStart: "09:00", periodDurations: [40, 45, 50, 45, 45, 45, 45, 45] })
    expect(changed.profiles[0].slots[0]).toMatchObject({ startTime: "09:00", endTime: "09:40" })
    expect(changed.profiles[0].slots[1]).toMatchObject({ startTime: "09:45", endTime: "10:30" })
    expect(changed.profiles[0].slots[2]).toMatchObject({ startTime: "10:35", endTime: "11:25" })
  })

  it("supports two shifts with 08:00–13:05 morning and 13:15–17:20/18:10 afternoon", () => {
    const twoShift: BellScheduleSettings = {
      firstLessonStart: "08:00",
      lessonDurationMinutes: 45,
      periodCount: 12,
      periodDurations: Array(12).fill(45),
      regularBreakMinutes: 5,
      secondShiftPeriodFrom: 7,
      secondShiftStart: "13:15",
      secondShiftGrades: [10],
      profiles: [
        { key: "JUNIOR", name: "5–8-sinflar", grades: [5, 6, 7, 8], bigBreakAfter: 3, bigBreakMinutes: 15 },
        { key: "SENIOR", name: "9–11-sinflar", grades: [9, 10, 11], bigBreakAfter: 3, bigBreakMinutes: 15 },
      ],
    }
    const generated = withGeneratedSlots(twoShift)
    const slots = generated.profiles[1].slots
    expect(slots[0]).toMatchObject({ periodNumber: 1, startTime: "08:00", endTime: "08:45", shiftNumber: 1, shiftPeriodNumber: 1 })
    expect(slots[5]).toMatchObject({ periodNumber: 6, startTime: "12:20", endTime: "13:05", breakAfterMinutes: 10, shiftNumber: 1, shiftPeriodNumber: 6 })
    expect(slots[6]).toMatchObject({ periodNumber: 7, startTime: "13:15", endTime: "14:00", shiftNumber: 2, shiftPeriodNumber: 1 })
    expect(slots[10]).toMatchObject({ periodNumber: 11, startTime: "16:35", endTime: "17:20", shiftNumber: 2, shiftPeriodNumber: 5 })
    expect(slots[11]).toMatchObject({ periodNumber: 12, startTime: "17:25", endTime: "18:10", shiftNumber: 2, shiftPeriodNumber: 6 })
  })

  it("allows disabling the big break so every ordinary break stays five minutes", () => {
    const noBigBreak: BellScheduleSettings = {
      ...settings,
      bigBreakEnabled: false,
    }
    const generated = withGeneratedSlots(noBigBreak)
    const slots = generated.profiles[0].slots
    expect(slots.every((slot) => !slot.isBigBreakAfter && slot.breakAfterMinutes === 5)).toBe(true)
    expect(slots[0]).toMatchObject({ startTime: "08:30", endTime: "09:15" })
    expect(slots[3]).toMatchObject({ startTime: "11:00", endTime: "11:45" })
  })
})
