import { tr } from "../../shared/text"
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  ChevronRight,
  History,
  Minus,
  ShieldCheck,
} from "lucide-react"
import { Link } from "react-router-dom"
import { keepPreviousData, useQuery } from "@tanstack/react-query"

import { findNavEntry } from "@/app/navigation"
import { preloadPage } from "@/app/page-loaders"
import { useAuth } from "@/auth/auth-context"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { formatNumber, lessonProgress, percentDelta, type Delta } from "@/features/dashboard/metrics"
import { quickActionsFor } from "@/features/dashboard/quick-actions"
import { useDashboardInsights } from "@/features/dashboard/use-dashboard-insights"
import { useTranslation } from "@/i18n/language-context"
import { useShellTranslation } from "@/i18n/shell-translations"
import { ApiError, backgroundApi } from "@/lib/api"

type Lesson = {
  id: string | null
  weekday: number | null
  periodNumber: number | null
  startTime: string | null
  endTime: string | null
  subjectName: string | null
  teacherName: string | null
  coTeacherName: string | null
  room: string
  status: "CURRENT" | "NEXT" | "NO_SCHEDULE"
  className: string
}

type DashboardData = {
  metrics: { activeUsers: number; students: number; teachers: number; staff: number; admins: number; classes: number } | null
  clock: { timeZone: "Asia/Tashkent"; weekday: number; localTime: string }
  lessons: Lesson[]
}

const dateFormat = new Intl.DateTimeFormat("ru-RU", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric" })
const timeFormat = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", hour: "2-digit", minute: "2-digit", hour12: false })

function preloadPath(path: string) {
  const entry = findNavEntry(path.split("?")[0])
  if (entry) preloadPage(entry.item.labelKey)
}

export function DashboardPage() {
  const { user } = useAuth()
  const { t } = useTranslation()
  const s = useShellTranslation()
  const query = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => backgroundApi<DashboardData>("/dashboard"),
    // The status of an active lesson changes at the next minute boundary.
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
  })
  const insights = useDashboardInsights(Boolean(user))

  if (query.isLoading) return <LoadingBlock />
  if (query.isError) {
    return (
      <EmptyState
        icon={CalendarDays}
        title={t.common.errorOccurred}
        description={query.error instanceof ApiError ? query.error.message : t.common.refreshPage}
      />
    )
  }
  const data = query.data
  if (!data || !user) return null

  const management = user.role === "ADMIN" || user.role === "STAFF" || user.role === "COORDINATOR"
  const detail = insights.data
  const current = data.lessons.find((lesson) => lesson.status === "CURRENT")
  const currentCount = data.lessons.filter((lesson) => lesson.status === "CURRENT").length
  const upcoming = data.lessons
    .filter((lesson) => lesson.status === "NEXT" && lesson.startTime)
    .sort((a, b) => String(a.startTime).localeCompare(String(b.startTime)))[0]
  const progress = current ? lessonProgress(current.startTime, current.endTime, data.clock.localTime) : null
  const weekday = t.weekdays[data.clock.weekday as keyof typeof t.weekdays] ?? ""
  const actions = quickActionsFor(user.role)
  const noValue = "—"

  const kpis: Array<{ label: string; value: string; hint?: string; delta?: Delta | null }> = management
    ? [
        {
          label: s.dashboard.students,
          value: data.metrics ? formatNumber(data.metrics.students) : noValue,
          hint: detail?.management ? s.dashboard.newThisMonth(detail.management.newStudentsThisMonth) : undefined,
        },
        {
          label: s.dashboard.attendance,
          value: detail?.management?.attendance.thisMonth != null ? `${detail.management.attendance.thisMonth}%` : noValue,
          hint: detail?.management?.attendance.lastMonth != null
            ? s.dashboard.lastMonth(`${detail.management.attendance.lastMonth}%`)
            : s.dashboard.noData,
        },
        {
          label: s.dashboard.pendingRequests,
          value: detail?.management?.pendingRequests != null ? formatNumber(detail.management.pendingRequests) : noValue,
          hint: s.dashboard.waiting,
        },
        {
          label: s.dashboard.xpMonth,
          value: detail?.management ? formatNumber(detail.management.xp.thisMonth) : noValue,
          delta: detail?.management ? percentDelta(detail.management.xp.thisMonth, detail.management.xp.lastMonth) : null,
          hint: detail?.management ? s.dashboard.lastMonth(formatNumber(detail.management.xp.lastMonth)) : undefined,
        },
      ]
    : [
        // O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang. Ustozlar uchun «Mening XP» ko‘rsatilmaydi.
        ...(user.role === "STUDENT" ? [{
          label: s.dashboard.myXp,
          value: detail ? formatNumber(detail.personalXp.thisMonth) : noValue,
          delta: detail ? percentDelta(detail.personalXp.thisMonth, detail.personalXp.lastMonth) : null,
          hint: detail ? s.dashboard.lastMonth(formatNumber(detail.personalXp.lastMonth)) : undefined,
        }] : []),
        user.role === "STUDENT"
          ? { label: t.common.class, value: user.className ?? noValue }
          : { label: s.dashboard.myClasses, value: formatNumber(data.lessons.length) },
      ]

  return (
    <div className="space-y-6">
      <section className="app-page-header relative overflow-hidden rounded-lg border border-border py-5 pl-7 pr-5 sm:pr-6">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="min-w-0">
            <p className="section-kicker">{s.dashboard.cabinet} · {t.dashboard.academicYear}</p>
            <h1 className="mt-1.5 text-2xl font-bold tracking-[-0.02em] text-foreground sm:text-[1.75rem]">{user.fullName}</h1>
            <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[0.8125rem] text-muted-foreground">
              <span className="rounded-sm border border-border bg-muted px-2 py-0.5 text-xs font-semibold text-foreground">{t.roles[user.role]}</span>
              {(user.className || user.position) && <span>{user.className ?? tr(user.position ?? "")}</span>}
              <span className="inline-flex items-center gap-1.5"><CalendarDays className="size-3.5" aria-hidden="true" />{weekday}, {dateFormat.format(new Date())}</span>
            </p>
          </div>

          <dl className="grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border sm:min-w-[26rem]">
            <div className="bg-card px-4 py-3">
              <dt className="text-xs font-medium text-muted-foreground">{s.tashkentTime}</dt>
              <dd className="mt-0.5 text-2xl font-bold tabular-nums text-foreground">{data.clock.localTime}</dd>
            </div>
            <div className="min-w-0 bg-card px-4 py-3">
              <dt className="text-xs font-medium text-muted-foreground">{s.dashboard.lessonNow}</dt>
              <dd className="mt-0.5">
                {management ? (
                  <span className="block truncate text-sm font-semibold text-foreground">{currentCount > 0 ? s.dashboard.inLesson(currentCount) : noValue}</span>
                ) : current ? (
                  <span className="block truncate text-sm font-semibold text-foreground">{tr(current.subjectName)} · {current.className}</span>
                ) : (
                  <span className="block text-sm font-semibold text-foreground">{noValue}</span>
                )}
                {progress != null && !management && (
                  <span className="mt-2 block h-1 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={s.dashboard.lessonNow}>
                    <span className="block h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${progress}%` }} />
                  </span>
                )}
                {upcoming && (
                  <span className="mt-1.5 block truncate text-xs text-muted-foreground">
                    {s.dashboard.nextLesson}: {upcoming.startTime} · {tr(upcoming.subjectName)}{management ? ` · ${upcoming.className}` : ""}
                  </span>
                )}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <div className={management ? "grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_21rem]" : "space-y-6"}>
        <div className="min-w-0 space-y-6">
          {actions.length > 0 && (
            <section aria-labelledby="home-quick-actions">
              <h2 id="home-quick-actions" className="section-title">{s.dashboard.quickActions}</h2>
              <ul className="grid grid-cols-2 gap-x-5 lg:grid-cols-3">
                {actions.map((action) => (
                  <li key={action.key}>
                    <Link to={action.path} className="quick-tile" onPointerEnter={() => preloadPath(action.path)} onFocus={() => preloadPath(action.path)}>
                      <span className="quick-tile-icon"><action.icon className="size-[1.125rem]" aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1 leading-tight">{s.quick[action.key]}</span>
                      <ChevronRight className="quick-tile-arrow size-4" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className={`grid grid-cols-2 gap-px overflow-hidden rounded-md border border-border bg-border ${management ? "2xl:grid-cols-4" : ""}`} aria-label={t.dashboard.tabReports}>
            {kpis.map((kpi) => (
              <div key={kpi.label} className="min-w-0 bg-card p-3 sm:p-5">
                <p className="text-[0.8125rem] font-medium text-muted-foreground">{kpi.label}</p>
                <p className="mt-2 text-[1.75rem] font-bold leading-none tabular-nums tracking-tight text-foreground">{kpi.value}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                  {kpi.delta && <DeltaBadge delta={kpi.delta} label={s.dashboard.vsLastMonth} />}
                  {kpi.hint && <span className="text-muted-foreground">{kpi.hint}</span>}
                </div>
              </div>
            ))}
          </section>

          <section className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)]" aria-labelledby="home-classes-now">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
              <h2 id="home-classes-now" className="text-[0.9375rem] font-bold text-foreground">{s.dashboard.classesNow}</h2>
              <Link to="/timetable" onPointerEnter={() => preloadPath("/timetable")} className="text-link inline-flex items-center gap-1 text-[0.8125rem] font-semibold">
                {s.dashboard.allClasses}<ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
            {data.lessons.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-muted-foreground">{t.dashboard.noLessonsToday}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="data-table w-full min-w-[40rem] text-[0.8125rem]">
                  <thead>
                    <tr>
                      <th scope="col">{t.common.class}</th>
                      <th scope="col">{t.common.subject}</th>
                      <th scope="col">{t.common.teacher}</th>
                      <th scope="col">{s.dashboard.time}</th>
                      <th scope="col">{t.common.room}</th>
                      <th scope="col" className="text-right">{t.common.status}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.lessons.map((lesson) => {
                      const empty = lesson.status === "NO_SCHEDULE"
                      const teachers = [lesson.teacherName, lesson.coTeacherName].filter(Boolean).join(" · ")
                      return (
                        <tr key={lesson.className}>
                          <td><span className="font-semibold text-foreground">{lesson.className}</span></td>
                          <td className="text-foreground">{empty ? noValue : tr(lesson.subjectName)}</td>
                          <td className="max-w-56 truncate text-muted-foreground" title={teachers}>{empty ? noValue : teachers || noValue}</td>
                          <td className="whitespace-nowrap tabular-nums text-foreground">{empty ? noValue : `${lesson.startTime}–${lesson.endTime}`}</td>
                          <td className="text-muted-foreground">{lesson.room || noValue}</td>
                          <td className="text-right"><StatusLabel status={lesson.status} labels={s.dashboard} /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>

        {management && (
          <aside className="space-y-6" aria-label={s.attention.title}>
            <section className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)]" aria-labelledby="home-attention">
              <h2 id="home-attention" className="border-b border-border px-4 py-3.5 text-[0.9375rem] font-bold text-foreground">{s.attention.title}</h2>
              {insights.isLoading ? (
                <p className="px-4 py-5 text-[0.8125rem] text-muted-foreground">{t.common.loading}</p>
              ) : detail && detail.attention.length > 0 ? (
                <ul className="divide-y divide-border">
                  {detail.attention.map((item) => (
                    <li key={item.code}>
                      <Link to={item.href} onPointerEnter={() => preloadPath(item.href.split("?")[0])} className="list-row flex items-center gap-3 px-4 py-3 text-[0.8125rem] text-foreground">
                        <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden="true" />
                        <span className="flex-1">{s.attention[item.code](item.count)}</span>
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="flex items-start gap-2.5 px-4 py-4 text-[0.8125rem] leading-5 text-muted-foreground">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />{s.attention.allClear}
                </p>
              )}
            </section>

            {detail?.activity && (
              <section className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)]" aria-labelledby="home-activity">
                <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5">
                  <h2 id="home-activity" className="text-[0.9375rem] font-bold text-foreground">{s.activity.title}</h2>
                  <Link to="/operations" className="text-link inline-flex items-center gap-1 text-xs font-semibold"><History className="size-3.5" aria-hidden="true" />{s.activity.openAudit}</Link>
                </div>
                {detail.activity.length === 0 ? (
                  <p className="px-4 py-4 text-[0.8125rem] text-muted-foreground">{s.activity.empty}</p>
                ) : (
                  <ol className="divide-y divide-border">
                    {detail.activity.map((entry) => (
                      <li key={entry.id} className="list-row flex gap-3 px-4 py-2.5 text-[0.8125rem]">
                        <time dateTime={entry.createdAt} className="w-11 shrink-0 tabular-nums text-muted-foreground">{timeFormat.format(new Date(entry.createdAt))}</time>
                        <p className="min-w-0 flex-1 leading-5">
                          <span className="font-semibold text-foreground">{entry.actor}</span>{" "}
                          <span className="text-muted-foreground">{s.activity.actions[entry.action] ?? entry.action.toLowerCase().replaceAll("_", " ")}</span>
                          {entry.result === "FAILURE" && <span className="ml-1.5 rounded-sm bg-destructive/10 px-1.5 py-0.5 text-[0.6875rem] font-semibold text-destructive">FAILURE</span>}
                        </p>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            )}
          </aside>
        )}
      </div>
    </div>
  )
}

function DeltaBadge({ delta, label }: { delta: Delta; label: string }) {
  const Icon = delta.direction === "up" ? ArrowUpRight : delta.direction === "down" ? ArrowDownRight : Minus
  const tone = delta.direction === "up" ? "text-success" : delta.direction === "down" ? "text-destructive" : "text-muted-foreground"
  return (
    <span className={`inline-flex items-center gap-0.5 font-semibold ${tone}`} title={label}>
      <Icon className="size-3.5" aria-hidden="true" />{delta.label}<span className="sr-only"> {label}</span>
    </span>
  )
}

function StatusLabel({ status, labels }: { status: Lesson["status"]; labels: { now: string; next: string; noSchedule: string } }) {
  const [text, dot, tone] = status === "CURRENT"
    ? [labels.now, "bg-success", "text-success"]
    : status === "NEXT"
      ? [labels.next, "bg-warning", "text-warning"]
      : [labels.noSchedule, "bg-muted-foreground", "text-muted-foreground"]
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${tone}`}>
      <span className={`size-1.5 rounded-full ${dot}`} aria-hidden="true" />{text}
    </span>
  )
}
