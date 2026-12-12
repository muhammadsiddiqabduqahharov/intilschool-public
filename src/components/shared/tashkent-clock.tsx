import { useEffect, useState } from "react"

const timeFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false })
const dateFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric" })

/** Official school time. Always Asia/Tashkent regardless of the viewer's device zone. */
export function TashkentClock({ label, className = "" }: { label: string; className?: string }) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <span className={`inline-flex items-center gap-1.5 tabular-nums ${className}`} title={label}>
      <span className="sr-only">{label}:</span>
      <time dateTime={now.toISOString()}>{dateFormat.format(now)} · {timeFormat.format(now)}</time>
    </span>
  )
}
