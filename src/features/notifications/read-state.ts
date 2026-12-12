import { useCallback, useEffect, useMemo, useState } from "react"

import type { AttentionItem } from "@/features/dashboard/use-dashboard-insights"

/** Per notification code: how many problems there were when the viewer last read it. */
export type ReadMarks = Record<string, number>

const storageKey = (userId: string) => `intilschool-notifications-read:${userId}`

/** Unread when more problems exist now than when it was last read — a new problem reopens it. */
export function isUnread(item: Pick<AttentionItem, "code" | "count">, marks: ReadMarks) {
  return item.count > (marks[item.code] ?? 0)
}

export function markItemsRead(marks: ReadMarks, items: Array<Pick<AttentionItem, "code" | "count">>): ReadMarks {
  const next = { ...marks }
  for (const item of items) next[item.code] = Math.max(next[item.code] ?? 0, item.count)
  return next
}

/**
 * Follows the live counts down: once some problems are fixed the lower number
 * becomes the baseline, so a later increase is reported again. Codes that no
 * longer have any problem are forgotten.
 */
export function reconcileMarks(marks: ReadMarks, items: Array<Pick<AttentionItem, "code" | "count">>): ReadMarks {
  const next: ReadMarks = {}
  for (const item of items) {
    const mark = marks[item.code]
    if (typeof mark === "number" && Number.isFinite(mark)) next[item.code] = Math.min(Math.max(0, mark), item.count)
  }
  return next
}

function readStored(userId: string): ReadMarks {
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey(userId)) ?? "{}")
    return value && typeof value === "object" && !Array.isArray(value) ? (value as ReadMarks) : {}
  } catch {
    return {}
  }
}

export function useNotificationReadState(userId: string | undefined, items: AttentionItem[]) {
  const [stored, setStored] = useState<ReadMarks>(() => (userId ? readStored(userId) : {}))

  useEffect(() => {
    setStored(userId ? readStored(userId) : {})
  }, [userId])

  const marks = useMemo(() => reconcileMarks(stored, items), [items, stored])

  const persist = useCallback((next: ReadMarks) => {
    setStored(next)
    if (!userId) return
    try { window.localStorage.setItem(storageKey(userId), JSON.stringify(next)) } catch { /* private mode */ }
  }, [userId])

  const unread = items.filter((item) => isUnread(item, marks))

  return {
    unread,
    isUnread: (item: AttentionItem) => isUnread(item, marks),
    markRead: (targets: AttentionItem[]) => persist(markItemsRead(marks, targets)),
    markAllRead: () => persist(markItemsRead(marks, items)),
  }
}
