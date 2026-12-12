export type Delta = { direction: "up" | "down" | "flat"; label: string }

/** Month-over-month change in percent. No baseline means no honest comparison, so none is shown. */
export function percentDelta(current: number, previous: number): Delta | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null
  const change = Math.round(((current - previous) / previous) * 1000) / 10
  if (change === 0) return { direction: "flat", label: "0%" }
  return { direction: change > 0 ? "up" : "down", label: `${change > 0 ? "+" : "−"}${Math.abs(change)}%` }
}

function minutes(value: string | null) {
  const match = value?.match(/^(\d{1,2}):(\d{2})/)
  return match ? Number(match[1]) * 60 + Number(match[2]) : null
}

/** Share of a lesson already elapsed, 0–100, or null when the times are unusable. */
export function lessonProgress(start: string | null, end: string | null, now: string) {
  const from = minutes(start)
  const to = minutes(end)
  const at = minutes(now)
  if (from == null || to == null || at == null || to <= from) return null
  return Math.min(100, Math.max(0, Math.round(((at - from) / (to - from)) * 100)))
}

export function formatNumber(value: number) {
  return new Intl.NumberFormat("ru-RU").format(value)
}
