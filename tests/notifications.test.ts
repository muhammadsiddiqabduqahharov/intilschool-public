import { describe, expect, it } from "vitest"

import { attentionHref } from "../netlify/functions/dashboard-insights"
import { findNavEntry, canSee } from "../src/app/navigation"
import { isUnread, markItemsRead, reconcileMarks } from "../src/features/notifications/read-state"

const item = (code: string, count: number) => ({ code, count }) as { code: "PENDING_REQUESTS"; count: number }

describe("notification read state", () => {
  it("starts unread and stays read after marking", () => {
    const requests = item("PENDING_REQUESTS", 7)
    expect(isUnread(requests, {})).toBe(true)
    const marks = markItemsRead({}, [requests])
    expect(isUnread(requests, marks)).toBe(false)
  })

  it("reopens a notification when a new problem appears", () => {
    const marks = markItemsRead({}, [item("PENDING_REQUESTS", 7)])
    expect(isUnread(item("PENDING_REQUESTS", 8), marks)).toBe(true)
  })

  it("follows fixes down so the next rise is noticed", () => {
    const read = markItemsRead({}, [item("PENDING_REQUESTS", 7)])
    const afterFix = reconcileMarks(read, [item("PENDING_REQUESTS", 5)])
    expect(afterFix).toEqual({ PENDING_REQUESTS: 5 })
    expect(isUnread(item("PENDING_REQUESTS", 6), afterFix)).toBe(true)
  })

  it("forgets resolved notifications and ignores tampered storage", () => {
    expect(reconcileMarks({ PENDING_REQUESTS: 3, EMPTY_TIMETABLE: 1 }, [item("PENDING_REQUESTS", 3)])).toEqual({ PENDING_REQUESTS: 3 })
    expect(reconcileMarks({ PENDING_REQUESTS: "x" as unknown as number }, [item("PENDING_REQUESTS", 3)])).toEqual({})
  })
})

describe("notification deep links", () => {
  const classId = "00000000-0000-4000-8000-000000000101"

  it("points at the exact place to fix the problem", () => {
    expect(attentionHref("PENDING_REQUESTS", "ADMIN", null)).toBe("/operations?tab=requests")
    expect(attentionHref("TEMPORARY_PASSWORDS", "STAFF", null)).toBe("/users?temporary=1")
    expect(attentionHref("EMPTY_TIMETABLE", "ADMIN", classId)).toBe(`/timetable?classId=${classId}`)
    expect(attentionHref("STUDENTS_WITHOUT_CLASS", "ADMIN", null)).toBe("/operations?tab=admin")
    expect(attentionHref("PENDING_CERTIFICATES", "STAFF", null)).toBe("/skills?tab=certificates&status=PENDING")
    expect(attentionHref("EXPIRING_CERTIFICATES", "ADMIN", null)).toBe("/skills?tab=certificates&status=EXPIRING")
  })

  it("never sends a role to a page it cannot open", () => {
    for (const role of ["ADMIN", "STAFF"] as const) {
      for (const code of ["PENDING_REQUESTS", "TEMPORARY_PASSWORDS", "EMPTY_TIMETABLE", "STUDENTS_WITHOUT_CLASS", "PENDING_CERTIFICATES", "EXPIRING_CERTIFICATES"] as const) {
        const href = attentionHref(code, role, classId)
        const entry = findNavEntry(href.split("?")[0])
        expect(entry && canSee(entry.item, role), `${role} ${href}`).toBe(true)
      }
    }
    // Staff has no "Nazorat va arxiv" tab, so the unassigned-students link must not use it.
    expect(attentionHref("STUDENTS_WITHOUT_CLASS", "STAFF", null)).toBe("/users?role=STUDENT")
  })
})
