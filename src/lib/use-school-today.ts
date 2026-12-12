import { useEffect, useState } from "react"
import { schoolDate } from "../../shared/school-date"

export function useSchoolToday() {
  const [today, setToday] = useState(schoolDate)
  useEffect(() => {
    const refresh = () => setToday(schoolDate())
    const timer = window.setInterval(refresh, 30_000)
    document.addEventListener("visibilitychange", refresh)
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh) }
  }, [])
  return today
}
