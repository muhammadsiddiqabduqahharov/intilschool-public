import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Clock, DoorOpen, Palmtree, UserRound } from 'lucide-react'
import { schoolDate } from '../../../shared/school-date'
import { tr } from '../../../shared/text'
import { card, Message, publicDate, readPublic, Tabs, type TimetableData, weekdayName } from './public-shared'

export function TimetableSection({ schoolId = '' }: { schoolId?: string }) {
  const query = useQuery({
    queryKey: ['public-timetable', schoolId || 'primary'],
    queryFn: () => readPublic<TimetableData>('/timetable', schoolId),
    staleTime: 60_000,
    retry: 1,
  })
  const [classId, setClassId] = useState('')
  const [viewMode, setViewMode] = useState<'day' | 'week'>('day')
  const today = new Date(`${schoolDate()}T12:00:00`).getDay()
  const [day, setDay] = useState(today >= 1 && today <= 6 ? today : 1)
  const classes = query.data?.classes ?? []
  const selected = classes.some((item) => item.id === classId) ? classId : (classes[0]?.id ?? '')
  const selectedClass = classes.find((item) => item.id === selected)
  const bell = query.data?.bellSchedule
  const splitFrom = bell?.secondShiftPeriodFrom ?? null
  const secondShiftGrades = bell?.secondShiftGrades ?? []
  const isSecondShiftClass = Boolean(splitFrom && selectedClass?.grade != null && secondShiftGrades.includes(selectedClass.grade))
  const classShift = bell?.shifts.find((shift) => shift.shiftNumber === (isSecondShiftClass ? 2 : 1))
  const days = useMemo(() => {
    const used = new Set((query.data?.entries ?? []).map((lesson) => lesson.weekday))
    const includeSaturday = Boolean(bell?.saturdayLessonsEnabled || used.has(6))
    return [1, 2, 3, 4, 5, 6].filter((value) => value <= 5 || includeSaturday)
  }, [bell?.saturdayLessonsEnabled, query.data])
  const effectiveDay = days.includes(day) ? day : (days[0] ?? 1)
  const classLessons = useMemo(
    () => (query.data?.entries ?? []).filter((lesson) => lesson.classId === selected).sort((a, b) => a.weekday - b.weekday || a.period - b.period || a.start.localeCompare(b.start)),
    [query.data?.entries, selected],
  )
  const lessons = classLessons.filter((lesson) => lesson.weekday === effectiveDay)
  const displayPeriod = (period: number) => (isSecondShiftClass && splitFrom && period >= splitFrom ? period - splitFrom + 1 : period)

  if (query.isPending) return <Message title={tr('Yuklanmoqda…')} />
  if (query.isError) return <Message title={tr('Ma’lumotlar yuklanmadi.')} retry={() => void query.refetch()} />
  return (
    <div className="space-y-5">
      {query.data?.vacation && (
        <div className="flex items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-amber-900 dark:text-amber-200">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
            <Palmtree className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold flex flex-wrap items-center gap-2">
              <span>🏖️ {tr('Hozir maktabda ta’til:')}</span>
              <span className="underline decoration-amber-500">{query.data.vacation.title}</span>
            </p>
            <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5">{tr("{date} dan {date2} gacha · Darslar vaqtinchalik to‘xtatilgan.", { date: publicDate(query.data.vacation.startDate), date2: publicDate(query.data.vacation.endDate) })}</p>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm font-semibold text-foreground">
            {tr('Sinf')}
            <select
              value={selected}
              onChange={(event) => setClassId(event.target.value)}
              className="h-10 rounded-xl border border-input bg-card px-3 py-2 text-sm font-medium leading-5 text-foreground shadow-sm transition-colors focus:border-primary focus:outline-none dark:bg-field"
            >
              {classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {classShift && (
            <span className="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary">
              <Clock className="size-3.5" aria-hidden="true" />
              {bell && bell.shifts.length > 1
                ? tr('{shift}-smena · {start}–{end}', { shift: classShift.shiftNumber, start: classShift.startTime, end: classShift.endTime })
                : tr('{start}–{end}', { start: classShift.startTime, end: classShift.endTime })}
            </span>
          )}
        </div>
        <Tabs
          label={tr('Ko‘rinish tartibi')}
          value={viewMode}
          onChange={setViewMode}
          options={[['day', tr('Kunlik')], ['week', tr('To‘liq hafta')]] as const}
        />
      </div>

      {viewMode === 'day' ? (
        <>
          <Tabs label={tr('Hafta kuni')} value={effectiveDay} onChange={setDay} options={days.map((value) => [value, weekdayName(value)] as const)} />
          {lessons.length ? (
            <ol className={`${card} divide-y divide-border/60 overflow-hidden`}>
              {lessons.map((lesson) => (
                <li key={`${lesson.period}-${lesson.subject}-${lesson.start}`} className="flex items-start gap-4 px-5 py-4 transition-colors hover:bg-surface-hover">
                  <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary/10 text-sm font-bold text-primary">{displayPeriod(lesson.period)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-base font-semibold text-foreground">{tr(lesson.subject)}</span>
                    <span className="mt-1 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5 font-medium"><Clock className="size-3.5" aria-hidden="true" />{lesson.start}–{lesson.end}</span>
                      <span className="inline-flex items-center gap-1.5 font-medium"><UserRound className="size-3.5 text-primary" aria-hidden="true" />{lesson.teacher}</span>
                      {lesson.room && <span className="inline-flex items-center gap-1.5 rounded-md bg-muted px-2 py-0.5"><DoorOpen className="size-3.5 text-muted-foreground" aria-hidden="true" />{lesson.room}</span>}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ) : <Message title={tr('Bu kunda dars yo‘q.')} />}
        </>
      ) : classLessons.length ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {days.map((dayValue) => {
            const dayLessons = classLessons.filter((lesson) => lesson.weekday === dayValue)
            return (
              <section key={dayValue} className={`${card} overflow-hidden`}>
                <header className="flex items-center justify-between border-b border-border bg-muted/40 px-4 py-2.5">
                  <h3 className="text-sm font-bold text-foreground">{weekdayName(dayValue)}</h3>
                  <span className="text-xs font-semibold text-muted-foreground">{tr('{value} ta dars', { value: dayLessons.length })}</span>
                </header>
                {dayLessons.length ? (
                  <ol className="divide-y divide-border/60">
                    {dayLessons.map((lesson) => (
                      <li key={`${dayValue}-${lesson.period}-${lesson.subject}`} className="flex items-start gap-3 px-4 py-2.5">
                        <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-md bg-primary/10 text-xs font-bold text-primary">{displayPeriod(lesson.period)}</span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-foreground">{tr(lesson.subject)}</p>
                          <p className="truncate text-xs text-muted-foreground">{lesson.start}–{lesson.end} · {lesson.teacher}{lesson.room ? ` · ${lesson.room}` : ''}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="px-4 py-6 text-center text-xs text-muted-foreground">{tr('Bu kunda dars yo‘q.')}</p>
                )}
              </section>
            )
          })}
        </div>
      ) : (
        <Message title={tr('Bu sinf uchun dars jadvali hali kiritilmagan.')} />
      )}
    </div>
  )
}

