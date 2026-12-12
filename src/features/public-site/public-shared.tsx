import { useQuery } from '@tanstack/react-query'
import type { PublicBellSchedule, PublicLeagueData } from '../../../shared/public-site'
import { tr } from '../../../shared/text'

/* Visitor sections shared helpers. */

export type Lesson = { classId: string; weekday: number; period: number; start: string; end: string; subject: string; teacher: string; room: string }
export type TimetableData = {
  classes: { id: string; grade?: number; name: string }[]
  entries: Lesson[]
  vacation?: { title: string; startDate: string; endDate: string } | null
  bellSchedule?: PublicBellSchedule | null
}
export type Club = { name: string; category: string; weekday: number; start: string; end: string; room: string; teacher: string; classes: string }

export const card = 'rounded-md border border-border bg-card text-card-foreground'
const getWeekdays = () => [tr('Dushanba'), tr('Seshanba'), tr('Chorshanba'), tr('Payshanba'), tr('Juma'), tr('Shanba')]
export const weekdayName = (day: number) => getWeekdays()[day - 1] ?? ''
export function publicPathWithSchool(path: string, schoolId?: string) {
  if (!schoolId) return path
  const url = new URL(path, 'https://intilschool.local')
  url.searchParams.set('school', schoolId)
  return `${url.pathname}${url.search}${url.hash}`
}

export async function readPublic<T>(path: string, schoolId?: string): Promise<T> {
  const response = await fetch(`/api/public${publicPathWithSchool(path, schoolId)}`, { credentials: 'omit', signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(response.status === 404 ? 'NOT_FOUND' : 'UNAVAILABLE')
  return response.json()
}


// Spelled out here: many browsers have no Uzbek month names and print "2026 M10".
const getMonths = () => [
  tr('Yanvar'), tr('Fevral'), tr('Mart'), tr('Aprel'),
  tr('May'), tr('Iyun'), tr('Iyul'), tr('Avgust'),
  tr('Sentyabr'), tr('Oktyabr'), tr('Noyabr'), tr('Dekabr'),
]
export const monthName = (month: string) => {
  const [year, value] = month.split('-').map(Number)
  return `${getMonths()[value - 1]} ${year}`
}

/** "13-oktyabr, 2026" (or "October 13, 2026" in English) without relying on browser locale month names. */
export function publicDate(value: string) {
  const day = new Date(value)
  const months = getMonths()
  const month = months[day.getMonth()]
  if (months[0] === 'January') return `${month} ${day.getDate()}, ${day.getFullYear()}`
  return `${day.getDate()}-${month.toLocaleLowerCase()}, ${day.getFullYear()}`
}

export function pupilInitials(name: string) {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
}

export function Message({ title, subtitle, retry }: { title: string; subtitle?: string; retry?: () => void }) {
  return (
    <div className={`${card} flex flex-col items-center px-6 py-10 text-center`} role="status">
      <p className="font-semibold text-foreground">{title}</p>
      {subtitle && <p className="mt-1 max-w-md text-xs text-muted-foreground">{subtitle}</p>}
      {retry && <button type="button" onClick={retry} className="mt-3 text-sm font-semibold text-primary hover:underline">{tr('Qayta urinish')}</button>}
    </div>
  )
}

export function Tabs<T extends string | number>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void; label: string }) {
  return (
    <div className="inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-border/80 bg-muted/60 p-1" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={String(key)} type="button" aria-pressed={value === key}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-all ${value === key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-background/80 hover:text-foreground'}`}
          onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  )
}

export function useLeague(schoolId: string, month: string) {
  return useQuery({
    queryKey: ['public-league', schoolId || 'primary', month],
    queryFn: () => readPublic<PublicLeagueData>(`/league?month=${encodeURIComponent(month)}`, schoolId),
    staleTime: 60_000,
    retry: 1,
  })
}

