import { translateStored } from "@/i18n/runtime"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import {
  AlertTriangle, Archive, ArrowRight, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList,
  FileImage, History, Inbox, ListChecks, Palmtree, Send, ShieldAlert, Sparkles, Star, UserRoundCheck, UsersRound, X,
  type LucideIcon,
} from "lucide-react"

import { AWARD_ROLES, hasRole } from "@/auth/access-control"
import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { api, getErrorMessage } from "@/lib/api"
import { formatDateTimeValue, formatDateValue } from "@/lib/format"
import { prepareImageUpload } from "@/lib/image-upload"
import type { References } from "@/types"
import { schoolDate } from "../../shared/school-date"

import { tr } from "../../shared/text"
type Row = Record<string, any>

// ---------------------------------------------------------------------------
// Local building blocks. They follow the same tokens as the rest of the app so
// this screen no longer reads like a separate, unstyled tool.
// ---------------------------------------------------------------------------

const fieldClass = "h-10 w-full min-w-0 rounded-xl border border-input bg-card/90 px-3 text-sm shadow-xs outline-none transition-[border-color,box-shadow] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30"

function Field({ label, hint, children, className = "" }: { label: string; hint?: string; children: ReactNode; className?: string }) {
  return (
    <label className={`grid min-w-0 gap-1.5 text-sm ${className}`}>
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      {children}
      {hint && <span className="text-xs leading-5 text-muted-foreground">{hint}</span>}
    </label>
  )
}

function NativeSelect({ label, value, onChange, items, placeholder = tr("Tanlang"), className }: { label: string; value: string; onChange: (value: string) => void; items: [string, string][]; placeholder?: string; className?: string }) {
  return (
    <Field label={label} className={className}>
      <select className={fieldClass} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{placeholder}</option>
        {items.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select>
    </Field>
  )
}

function Panel({ icon: Icon, title, description, action, children, className = "", tone = "default" }: { icon: LucideIcon; title: string; description?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; tone?: "default" | "danger" }) {
  return (
    <section className={`min-w-0 rounded-lg border bg-card shadow-[var(--shadow-card)] ${tone === "danger" ? "border-destructive/30" : "border-border/80"} ${className}`}>
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className={`grid size-9 shrink-0 place-items-center rounded-xl ring-1 ${tone === "danger" ? "bg-destructive/10 text-destructive ring-destructive/15" : "bg-secondary text-primary ring-primary/10"}`}>
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="font-bold tracking-tight">{title}</h2>
            {description && <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>}
          </div>
        </div>
        {action}
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

function QueryState({ query, rows = 3 }: { query: { isError: boolean; isLoading: boolean; error: unknown }; rows?: number }) {
  if (query.isError) {
    return (
      <p role="alert" className="flex items-center gap-2 rounded-xl border border-destructive/20 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
        <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />{getErrorMessage(query.error, tr("Ma’lumot yuklanmadi."))}
      </p>
    )
  }
  if (query.isLoading) {
    return (
      <div className="space-y-2" role="status" aria-label={tr("Yuklanmoqda")}>
        {Array.from({ length: rows }, (_, index) => <Skeleton key={index} className="h-14 w-full rounded-xl" />)}
      </div>
    )
  }
  return null
}

function Empty({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="grid place-items-center gap-2 rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm leading-6 text-muted-foreground">
      <Icon className="size-5" aria-hidden="true" />
      <div>{children}</div>
    </div>
  )
}

function Pager({ page, onPage, hasNext }: { page: number; onPage: (page: number) => void; hasNext: boolean }) {
  if (page === 1 && !hasNext) return null
  return (
    <nav className="mt-4 flex items-center justify-end gap-2" aria-label={tr("Sahifalar")}>
      <Button size="sm" variant="outline" disabled={page === 1} onClick={() => onPage(page - 1)}><ChevronLeft />{tr("Oldingi")}</Button>
      <span className="min-w-8 text-center text-sm font-semibold tabular-nums">{page}</span>
      <Button size="sm" variant="outline" disabled={!hasNext} onClick={() => onPage(page + 1)}>{tr("Keyingi")}<ChevronRight /></Button>
    </nav>
  )
}

const tones = {
  green: "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  amber: "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  red: "border-red-500/20 bg-red-500/10 text-red-700 dark:text-red-300",
  sky: "border-primary/30 bg-secondary0/10 text-primary dark:text-primary",
  neutral: "border-border bg-muted text-muted-foreground",
  primary: "border-primary/15 bg-primary/10 text-primary",
} as const
type Tone = keyof typeof tones

function Pill({ tone, children }: { tone: Tone; children: ReactNode }) {
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${tones[tone]}`}>{children}</span>
}

const attendanceStatuses = [
  { value: "PRESENT", label: tr("Qatnashdi"), tone: "green" },
  { value: "LATE", label: tr("Kechikdi"), tone: "amber" },
  { value: "ABSENT", label: tr("Sababsiz yo‘q"), tone: "red" },
  { value: "EXCUSED", label: tr("Sababli yo‘q"), tone: "sky" },
] as const satisfies readonly { value: string; label: string; tone: Tone }[]

const requestStatus: Record<string, { label: string; tone: Tone }> = {
  PENDING: { label: tr("Kutilmoqda"), tone: "amber" },
  APPROVED: { label: tr("Tasdiqlangan"), tone: "green" },
  REJECTED: { label: tr("Rad etilgan"), tone: "red" },
}
const requestKind: Record<string, string> = { CORRECTION: tr("Profilni tuzatish"), ACHIEVEMENT: tr("Yutuq") }

const clock = (value: unknown) => String(value ?? "").slice(0, 5)

function useAction() {
  const cache = useQueryClient()
  return useMutation({
    mutationFn: ({ path, method = "POST", data }: { path: string; method?: string; data: unknown }) => api<Row>(path, { method, body: JSON.stringify(data) }),
    onSuccess: (result) => { toast.success(result.message ?? tr("Saqlandi.")); void cache.invalidateQueries() },
    onError: (error) => toast.error(getErrorMessage(error, tr("Amal bajarilmadi."))),
  })
}

// ---------------------------------------------------------------------------

export function OperationsPage() {
  const { user } = useAuth()
  const management = user?.role === "ADMIN" || user?.role === "STAFF"
  const canReview = management || user?.role === "COORDINATOR"
  const [searchParams, setSearchParams] = useSearchParams()
  const [requestedSection, setRequestedSection] = useState(() => searchParams.get("tab") ?? "day")
  const sections = [
    { id: "day", title: tr("Kunlik darslar"), icon: CalendarDays, show: true },
    { id: "requests", title: tr("Murojaatlar"), icon: Inbox, show: true },
    { id: "choice", title: tr("Teacher’s Choice"), icon: Star, show: user != null && (user.role === "TEACHER" || hasRole(user.role, AWARD_ROLES)) },
    { id: "history", title: tr("O‘quv yillari"), icon: History, show: canReview },
    { id: "admin", title: tr("Nazorat va arxiv"), icon: ShieldAlert, show: user?.role === "ADMIN" },
  ].filter((item) => item.show)
  // ?tab= lets notifications open the exact section; an unknown or forbidden tab falls back to the day view.
  const section = sections.some((item) => item.id === requestedSection) ? requestedSection : "day"

  useEffect(() => {
    const tab = searchParams.get("tab")
    if (tab) setRequestedSection(tab)
  }, [searchParams])

  function setSection(id: string) {
    setRequestedSection(id)
    const next = new URLSearchParams(searchParams)
    if (id === "day") next.delete("tab")
    else next.set("tab", id)
    setSearchParams(next, { replace: true })
  }

  return (
    <>
      <PageHeader title={tr("Kunlik ishlar")} description={tr("Bugungi darslar, davomat, o‘rinbosarlik va murojaatlar bitta joyda.")} />
      <div role="tablist" aria-label={tr("Bo‘limlar")} className="mt-5 flex gap-1 overflow-x-auto rounded-lg border border-border/80 bg-card p-1 shadow-xs">
        {sections.map(({ id, title, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            onClick={() => setSection(id)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition-colors ${section === id ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-foreground"}`}
          >
            <Icon className="size-4" aria-hidden="true" />{title}
          </button>
        ))}
      </div>
      <div className="mt-5">
        {section === "day" && <DayPanel management={management} canViewReport={canReview} />}
        {section === "requests" && <RequestsPanel management={canReview} />}
        {section === "choice" && <ChoicePanel />}
        {section === "history" && <YearPanel />}
        {section === "admin" && <AdminPanel />}
      </div>
    </>
  )
}

function DayPanel({ management, canViewReport }: { management: boolean; canViewReport: boolean }) {
  const [day, setDay] = useState(schoolDate())
  const [lesson, setLesson] = useState<Row | null>(null)
  const [teacher, setTeacher] = useState("")
  const [absent, setAbsent] = useState("")
  const [reason, setReason] = useState("")
  const query = useQuery({ queryKey: ["school-day", day], queryFn: () => api<{ lessons: Row[]; clubs: Row[]; isVacation?: boolean; vacation?: { title: string; startDate: string; endDate: string; description?: string } | null }>("/operations/day?date=" + day), enabled: Boolean(day) })
  // Every role may read references; subject colours make the day scannable.
  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references") })
  const report = useQuery({ queryKey: ["attendance-report", day], queryFn: () => api<{ rows: Row[]; unit: string }>("/operations/attendance-report?date=" + day), enabled: canViewReport && Boolean(day) })
  const action = useAction()

  const subjectColor = (subjectId: string) => refs.data?.subjects.find((subject) => subject.id === subjectId)?.color ?? "var(--primary)"
  const lessons = query.data?.lessons ?? []
  const clubs = query.data?.clubs ?? []
  const isVacation = Boolean(query.data?.isVacation)
  const vacation = query.data?.vacation ?? null
  const reportByClass = useMemo(() => {
    const classes = new Map<string, { name: string; counts: Record<string, number> }>()
    for (const row of report.data?.rows ?? []) {
      const entry = classes.get(String(row.id)) ?? { name: `${row.grade}-${row.section}`, counts: {} }
      entry.counts[String(row.status)] = Number(row.count)
      classes.set(String(row.id), entry)
    }
    return [...classes.values()]
  }, [report.data])

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <Panel
        icon={CalendarDays}
        title={tr("Sana bo‘yicha darslar")}
        description={isVacation ? tr("🏖️ Ta’til davri · Darslar to‘xtatilgan") : tr("{date} · {length} ta dars{value}", { date: formatDateValue(day), length: lessons.length, value: clubs.length ? ` · ${tr("{count} ta to‘garak", { count: clubs.length })}` : "" })}
        action={<Input type="date" aria-label={tr("Sana")} value={day} onChange={(event) => { setDay(event.target.value); setLesson(null) }} className="w-auto" />}
      >
        <QueryState query={query} rows={4} />
        {isVacation && vacation && (
          <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-5 text-amber-900 dark:text-amber-200">
            <div className="flex items-start gap-3.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400">
                <Palmtree className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-extrabold text-base flex flex-wrap items-center gap-2">
                  <span>🏖️ {tr("Ta’til e’lon qilingan:")}</span>
                  <span className="underline decoration-amber-500">{vacation.title}</span>
                </h3>
                <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">{tr("{date} dan {date2} gacha · {value}", { date: formatDateValue(vacation.startDate), date2: formatDateValue(vacation.endDate), value: tr("Maktab ma’muriyati tomonidan ta’til faollashtirilgan. Shu kunlarda darslar to‘xtatiladi va davomat olinmaydi.") })}</p>
                {vacation.description && (
                  <p className="mt-2 text-xs italic opacity-90 border-t border-amber-500/20 pt-2">
                    {vacation.description}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}
        {query.data && lessons.length === 0 && !isVacation && <Empty icon={CalendarDays}>{tr("Bu kunga darslar kiritilmagan.")}</Empty>}
        <ul className="space-y-2">
          {lessons.map((item) => {
            const canOpen = Boolean(item.canMark) || management
            const selected = lesson?.id === item.id
            const body = (
              <div className="flex items-stretch gap-3">
                <span className="w-1 shrink-0 rounded-full" style={{ backgroundColor: subjectColor(item.subject_id) }} aria-hidden="true" />
                <div className="w-12 shrink-0 text-center">
                  <p className="text-sm font-bold tabular-nums">{clock(item.starts)}</p>
                  <p className="text-xs tabular-nums text-muted-foreground">{clock(item.ends)}</p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold">
                    <span className="truncate">{tr(item.subject_name)}</span>
                    <Pill tone="primary">{item.grade}-{item.section}</Pill>
                    {Array.isArray(item.replacements) && item.replacements.length > 0 && <Pill tone="amber">{tr("O‘rinbosar")}</Pill>}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">{(item.teacherNames ?? []).join(", ")}</p>
                </div>
                {canOpen && <ArrowRight className={`size-4 shrink-0 self-center transition-transform ${selected ? "translate-x-0.5 text-primary" : "text-muted-foreground"}`} aria-hidden="true" />}
              </div>
            )
            return (
              <li key={item.id}>
                {canOpen ? (
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => { setLesson(item); setAbsent(item.teacher_id); setTeacher(""); setReason("") }}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${selected ? "border-primary/40 bg-primary/5 ring-1 ring-primary/20" : "border-border/80 hover:border-primary/25 hover:bg-muted/50"}`}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="rounded-xl border border-border/80 p-3">{body}</div>
                )}
              </li>
            )
          })}
        </ul>
        {clubs.length > 0 && (
          <div className="mt-5">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">{tr("To‘garaklar")}</p>
            <ul className="space-y-2">
              {clubs.map((club) => (
                <li key={club.id} className="flex items-center gap-3 rounded-xl border border-border/80 bg-muted/40 px-3 py-2.5 text-sm">
                  <Sparkles className="size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate font-semibold">{club.title}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{clock(club.start_time)}{club.end_time ? `–${clock(club.end_time)}` : ""}{club.room ? ` · ${club.room}` : ""}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>

      {lesson ? (
        <Panel
          icon={ListChecks}
          title={`${tr(lesson.subject_name)} · ${lesson.grade}-${lesson.section}`}
          description={`${formatDateValue(day)} · ${clock(lesson.starts)}–${clock(lesson.ends)}`}
          action={<Button size="icon-sm" variant="ghost" aria-label={tr("Darsni yopish")} onClick={() => setLesson(null)}><X /></Button>}
        >
          <Attendance key={lesson.id + day} lessonId={lesson.id} day={day} />
          {management && day >= schoolDate() && (
            <div className="mt-6 space-y-3 rounded-xl border border-border/80 bg-muted/40 p-4">
              <h3 className="flex items-center gap-2 text-sm font-bold"><UserRoundCheck className="size-4 text-primary" aria-hidden="true" />{tr("O‘rinbosar ustoz")}</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <NativeSelect label={tr("Almashtirilayotgan ustoz")} value={absent} onChange={setAbsent} items={[lesson.teacher_id, lesson.co_teacher_id].filter(Boolean).map((teacherId) => [teacherId, refs.data?.teachers.find((item) => item.id === teacherId)?.fullName ?? tr("Ustoz")])} />
                <NativeSelect label={tr("Yangi ustoz")} value={teacher} onChange={setTeacher} items={(refs.data?.teachers ?? []).filter((item) => item.subjectIds.includes(lesson.subject_id)).map((item) => [item.id, item.fullName])} />
              </div>
              <Field label={tr("Ichki sabab")} hint={tr("Faqat ma’muriyatga ko‘rinadi, o‘quvchilarga chiqmaydi.")}>
                <Textarea value={reason} onChange={(event) => setReason(event.target.value)} className="min-h-20" />
              </Field>
              <Button disabled={!teacher || reason.trim().length < 5 || action.isPending} onClick={() => action.mutate({ path: "/operations/substitutions", data: { lessonId: lesson.id, day, absentTeacherId: absent, teacherId: teacher, reason } })}>
                <UserRoundCheck />{tr("O‘rinbosarni saqlash")}</Button>
            </div>
          )}
        </Panel>
      ) : (
        <Panel icon={ListChecks} title={tr("Davomat")} description={tr("Darsni tanlang — o‘quvchilar ro‘yxati shu yerda ochiladi.")}>
          <Empty icon={ListChecks}>{tr("Chapdagi ro‘yxatdan darsni tanlang.")}</Empty>
        </Panel>
      )}

      {canViewReport && (
        <Panel icon={ClipboardList} title={tr("Davomat hisoboti")} description={tr(report.data?.unit)} className="xl:col-span-2">
          <QueryState query={report} rows={2} />
          {report.data && reportByClass.length === 0 && <Empty icon={ClipboardList}>{tr("Bu sana uchun davomat hali belgilanmagan.")}</Empty>}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
            {reportByClass.map((group) => (
              <div key={group.name} className="rounded-xl border border-border/80 p-3">
                <p className="font-bold">{group.name}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {attendanceStatuses.map((status) => (
                    <Pill key={status.value} tone={group.counts[status.value] ? status.tone : "neutral"}>
                      {status.label}: <span className="tabular-nums">{group.counts[status.value] ?? 0}</span>
                    </Pill>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </div>
  )
}

function Attendance({ lessonId, day }: { lessonId: string; day: string }) {
  const query = useQuery({ queryKey: ["attendance", lessonId, day], queryFn: () => api<{ students: Row[] }>(`/operations/attendance?lessonId=${lessonId}&date=${day}`) })
  const [marks, setMarks] = useState<Record<string, { status: string; note: string }>>({})
  const action = useAction()
  const students = query.data?.students ?? []
  const future = day > schoolDate()
  const effective = (student: Row) => marks[student.id]?.status ?? student.status ?? ""
  const changed = Object.values(marks).filter((mark) => mark.status).length
  const counts = Object.fromEntries(attendanceStatuses.map((status) => [status.value, students.filter((student) => effective(student) === status.value).length]))
  const unmarked = students.filter((student) => !effective(student)).length

  function setStatus(student: Row, status: string) {
    setMarks((current) => ({ ...current, [student.id]: { status, note: current[student.id]?.note ?? student.note ?? "" } }))
  }

  return (
    <div className="space-y-3">
      <QueryState query={query} rows={5} />
      {future && <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">{tr("Kelajak sana uchun davomat belgilanmaydi.")}</p>}
      {students.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {attendanceStatuses.map((status) => <Pill key={status.value} tone={counts[status.value] ? status.tone : "neutral"}>{status.label}: <span className="tabular-nums">{counts[status.value]}</span></Pill>)}
          </div>
          {unmarked > 0 && !future && (
            <Button size="sm" variant="outline" onClick={() => students.filter((student) => !effective(student)).forEach((student) => setStatus(student, "PRESENT"))}>
              <CheckCircle2 />{tr("Belgilanmagan")}{" "}{unmarked}{" "}{tr("tasini «Qatnashdi»")}</Button>
          )}
        </div>
      )}
      {query.data && students.length === 0 && <Empty icon={UsersRound}>{tr("Bu dars uchun o‘quvchilar ro‘yxati bo‘sh.")}</Empty>}
      <ul className="divide-y divide-border/70 rounded-xl border border-border/80">
        {students.map((student) => (
          <li key={student.id} className="grid gap-2 p-3 lg:grid-cols-[minmax(0,1fr)_auto]">
            <div className="min-w-0">
              <p className="truncate font-semibold">{student.full_name}</p>
              {student.student_code && <p className="text-xs text-muted-foreground">{student.student_code}</p>}
            </div>
            <div role="radiogroup" aria-label={tr("{full_name}: davomat holati", { full_name: student.full_name })} className="flex flex-wrap gap-1">
              {attendanceStatuses.map((status) => {
                const active = effective(student) === status.value
                return (
                  <button
                    key={status.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={future}
                    onClick={() => setStatus(student, status.value)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50 ${active ? tones[status.tone] : "border-border text-muted-foreground hover:bg-muted"}`}
                  >
                    {status.label}
                  </button>
                )
              })}
            </div>
            <Input
              aria-label={tr("{full_name}: izoh", { full_name: student.full_name })}
              placeholder={tr("Izoh (ixtiyoriy)")}
              value={marks[student.id]?.note ?? student.note ?? ""}
              onChange={(event) => setMarks((current) => ({ ...current, [student.id]: { status: current[student.id]?.status ?? student.status ?? "", note: event.target.value } }))}
              className="h-9 lg:col-span-2"
            />
          </li>
        ))}
      </ul>
      {students.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">{changed ? tr("{changed} ta o‘zgarish saqlanmagan", { changed: changed }) : tr("O‘zgarish yo‘q")}</p>
          <Button disabled={future || !changed || action.isPending} onClick={() => action.mutate({ path: "/operations/attendance", method: "PUT", data: { lessonId, day, marks: Object.entries(marks).filter(([, mark]) => mark.status).map(([studentId, mark]) => ({ studentId, ...mark })) } })}>
            <CheckCircle2 />{tr("Davomatni saqlash")}</Button>
        </div>
      )}
    </div>
  )
}

function RequestsPanel({ management }: { management: boolean }) {
  const { user } = useAuth()
  const [page, setPage] = useState(1)
  const [kind, setKind] = useState("CORRECTION")
  const [title, setTitle] = useState("")
  const [details, setDetails] = useState("")
  const [date, setDate] = useState(schoolDate())
  const [image, setImage] = useState("")
  const [subjectId, setSubjectId] = useState("")
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const query = useQuery({ queryKey: ["requests", page], queryFn: () => api<{ requests: Row[] }>(`/operations/requests?page=${page}`) })
  const action = useAction()
  // /references answers every role; without the subject list a submitter could
  // never attach a subject, so an approved achievement never reached the teacher.
  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References & { xpRules: Row[] }>("/references") })
  const changed = () => setRequestId(crypto.randomUUID())
  const requests = query.data?.requests ?? []

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[400px_minmax(0,1fr)]">
      <Panel icon={Send} title={tr("Yangi murojaat")} description={tr("Ma’muriyat ko‘rib chiqqach, natija shu ro‘yxatda ko‘rinadi.")}>
        <div className="space-y-4">
          <div role="radiogroup" aria-label={tr("Murojaat turi")} className="grid grid-cols-2 gap-1 rounded-xl border border-border/80 bg-muted/50 p-1">
            {Object.entries(requestKind).filter(([value]) => user?.role === "STUDENT" || value !== "ACHIEVEMENT").map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={kind === value} onClick={() => { setKind(value); changed() }}
                className={`rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${kind === value ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}>
                {label === "Yutuq" ? tr("Yutuqni tasdiqlash") : label}
              </button>
            ))}
          </div>
          <Field label={tr("Sarlavha")}><Input value={title} onChange={(event) => { setTitle(event.target.value); changed() }} placeholder={kind === "ACHIEVEMENT" ? tr("Masalan: Viloyat olimpiadasi") : tr("Masalan: Tug‘ilgan sana noto‘g‘ri")} /></Field>
          <Field label={tr("Tafsilot")}><Textarea value={details} onChange={(event) => { setDetails(event.target.value); changed() }} className="min-h-24" /></Field>
          {kind === "ACHIEVEMENT" && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-1">
                <Field label={tr("Natija sanasi")}><Input type="date" max={schoolDate()} value={date} onChange={(event) => { setDate(event.target.value); changed() }} /></Field>
                <NativeSelect label={tr("Fan (ixtiyoriy)")} value={subjectId} onChange={(value) => { setSubjectId(value); changed() }} items={(refs.data?.subjects ?? []).filter((subject) => subject.isActive).map((subject) => [subject.id, tr(subject.name)])} placeholder={tr("Fan tanlanmagan")} />
              </div>
              {image ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">
                  <span className="flex items-center gap-2"><FileImage className="size-4" aria-hidden="true" />{tr("Dalil rasmi tayyor")}</span>
                  <Button size="sm" variant="ghost" onClick={() => { setImage(""); changed() }}><X />{tr("Olib tashlash")}</Button>
                </div>
              ) : (
                <Field label={tr("Dalil rasmi (ixtiyoriy)")} hint={tr("JPG, PNG yoki WebP. Rasm avtomatik siqiladi.")}>
                  <Input type="file" accept="image/png,image/jpeg,image/webp" onChange={async (event) => { const file = event.target.files?.[0]; if (file) try { setImage(await prepareImageUpload(file)); changed() } catch (error) { toast.error(getErrorMessage(error, tr("Rasm yuklanmadi."))) } }} />
                </Field>
              )}
            </>
          )}
          <Button className="w-full" disabled={action.isPending || title.trim().length < 3 || details.trim().length < 5} onClick={() => action.mutate({ path: "/operations/requests", data: { id: requestId, kind, title, details, subjectId: kind === "ACHIEVEMENT" && subjectId ? subjectId : null, achievementDate: kind === "ACHIEVEMENT" ? date : undefined, imageData: image } }, { onSuccess: () => { setTitle(""); setDetails(""); setImage(""); setSubjectId(""); changed() } })}>
            <Send />{tr("Yuborish")}</Button>
        </div>
      </Panel>

      <Panel icon={Inbox} title={tr("Murojaatlar")} description={management ? tr("Kutilayotganlar yuqorida turadi.") : tr("Siz yuborgan va sizga tegishli murojaatlar.")}>
        <QueryState query={query} />
        {query.data && requests.length === 0 && <Empty icon={Inbox}>{tr("Hozircha murojaatlar yo‘q.")}</Empty>}
        <div className="space-y-3">
          {requests.map((row) => <RequestCard key={row.id} row={row} management={management} refs={refs.data} />)}
        </div>
        <Pager page={page} onPage={setPage} hasNext={requests.length >= 200} />
      </Panel>
    </div>
  )
}

function RequestCard({ row, management, refs }: { row: Row; management: boolean; refs?: References & { xpRules: Row[] } }) {
  const [resolution, setResolution] = useState("")
  const [ruleId, setRuleId] = useState("")
  // Mas’ul ustoz tanlash — O‘CHIRILGAN (ustozlar ligasi kerak emas); ro‘yxat doim bo‘sh yuboriladi.
  const [teachers] = useState<string[]>([])
  const [evidence, setEvidence] = useState("")
  const action = useAction()
  // O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
  // const subjectTeachers = (refs?.teachers ?? []).filter((teacher) => row.subject_id && teacher.subjectIds.includes(row.subject_id))
  const subjectName = refs?.subjects.find((subject) => subject.id === row.subject_id)?.name
  const status = requestStatus[row.status] ?? { label: row.status, tone: "neutral" as Tone }
  // O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
  // const toggleTeacher = (id: string) => setTeachers((current) => current.includes(id) ? current.filter((item) => item !== id) : current.length < 2 ? [...current, id] : current)

  return (
    <article className={`rounded-lg border p-4 ${row.status === "PENDING" ? "border-amber-500/25" : "border-border/80"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Pill tone="primary">{requestKind[row.kind] ?? row.kind}</Pill>
            <Pill tone={status.tone}>{status.label}</Pill>
            {subjectName && <Pill tone="neutral">{tr(subjectName)}</Pill>}
          </div>
          <h3 className="mt-2 font-bold leading-snug">{row.title}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{row.target_name} · {formatDateTimeValue(row.created_at)}</p>
        </div>
        {row.has_image && !evidence && (
          <Button size="sm" variant="outline" onClick={async () => { try { const data = await api<{ imageData: string }>(`/operations/requests/${row.id}/image`); setEvidence(data.imageData) } catch (error) { toast.error(getErrorMessage(error, tr("Rasm ochilmadi."))) } }}>
            <FileImage />{tr("Dalilni ko‘rish")}</Button>
        )}
      </div>
      <p className="mt-3 text-sm leading-6 whitespace-pre-wrap">{translateStored(row.details)}</p>
      {evidence && <img className="mt-3 max-h-80 w-full rounded-xl border border-border object-contain" src={evidence} alt={tr("Murojaat dalili")} />}
      {row.resolution && <p className="mt-3 rounded-xl bg-muted px-3 py-2 text-sm leading-6"><span className="font-semibold">{tr("Qaror:")}{" "}</span>{row.resolution}</p>}

      {management && row.status === "PENDING" && (
        <div className="mt-4 space-y-3 rounded-xl border border-dashed border-border bg-muted/40 p-4">
          <Field label={tr("Qaror izohi")} hint={tr("Kamida 5 belgi. Murojaat egasiga ko‘rinadi.")}>
            <Textarea value={resolution} onChange={(event) => setResolution(event.target.value)} className="min-h-20" />
          </Field>
          {row.kind === "ACHIEVEMENT" && (
            <>
              <NativeSelect label={tr("XP mezoni")} value={ruleId} onChange={setRuleId} items={(refs?.xpRules ?? []).filter((rule) => rule.category !== "CERTIFICATE" && rule.category !== "MANUAL" && rule.category !== "TEACHER_CHOICE").map((rule) => [rule.id, tr("{label} · {xp} XP", { label: tr(rule.label), xp: rule.xp })])} />
              <p className="text-xs text-muted-foreground">{tr("Sertifikatlar bu yerda emas: ularni sinf rahbari “Ko‘nikmalar va sertifikatlar” bo‘limida kiritadi.")}</p>
              {/* O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
              {row.subject_id && (
                <fieldset className="space-y-2">
                  <legend className="text-xs font-semibold text-muted-foreground">{tr("Mas’ul ustozlar (2 tagacha)")}</legend>
                  {subjectTeachers.length === 0 && <p className="text-sm text-muted-foreground">{tr("Bu fanga biriktirilgan faol ustoz yo‘q.")}</p>}
                  <div className="flex flex-wrap gap-2">
                    {subjectTeachers.map((teacher) => {
                      const checked = teachers.includes(teacher.id)
                      return (
                        <label key={teacher.id} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm transition-colors ${checked ? "border-primary/40 bg-primary/10 text-primary" : "border-border bg-card hover:bg-muted"} ${!checked && teachers.length >= 2 ? "cursor-not-allowed opacity-50" : ""}`}>
                          <input type="checkbox" className="accent-[var(--primary)]" checked={checked} disabled={!checked && teachers.length >= 2} onChange={() => toggleTeacher(teacher.id)} />
                          {teacher.fullName}
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              )}
              */}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            <Button disabled={action.isPending || resolution.trim().length < 5 || (row.kind === "ACHIEVEMENT" && !ruleId /* mas’ul ustoz tanlash — O‘CHIRILGAN (ustozlar ligasi) */)} onClick={() => action.mutate({ path: `/operations/requests/${row.id}`, method: "PATCH", data: { status: "APPROVED", resolution, ruleId: ruleId || undefined, teacherIds: teachers } })}>
              <CheckCircle2 />{tr("Tasdiqlash")}</Button>
            <Button variant="destructive" disabled={action.isPending || resolution.trim().length < 5} onClick={() => action.mutate({ path: `/operations/requests/${row.id}`, method: "PATCH", data: { status: "REJECTED", resolution, ruleId: ruleId || undefined, teacherIds: teachers } })}>
              <X />{tr("Rad etish")}</Button>
          </div>
        </div>
      )}
    </article>
  )
}

function ChoicePanel() {
  const { user } = useAuth()
  const canSelectTeacher = user != null && hasRole(user.role, AWARD_ROLES)
  const [teacher, setTeacher] = useState("")
  const [classId, setClassId] = useState("")
  const [month, setMonth] = useState(schoolDate().slice(0, 7))
  const [student, setStudent] = useState("")
  const action = useAction()
  const query = useQuery({
    queryKey: ["teacher-choice", user?.id, teacher, month],
    queryFn: () => api<{ teachers: Row[]; students: Row[]; choices: Row[] }>(`/league/teacher-choice?monthKey=${month}${canSelectTeacher && teacher ? `&teacherId=${teacher}` : ""}`),
    enabled: /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && month <= schoolDate().slice(0, 7),
  })
  const students = query.data?.students ?? []
  const choices = query.data?.choices ?? []
  const classes = [...new Map(students.map((item) => [item.classId, item.className])).entries()] as [string, string][]
  const used = choices.filter((item) => item.classId === classId).length
  const available = students.filter((item) => item.classId === classId && !choices.some((choice) => choice.studentId === item.studentId))
  const canSubmit = Boolean((!canSelectTeacher || teacher) && classId && available.some((item) => item.studentId === student) && used < 3 && month && month <= schoolDate().slice(0, 7) && !query.isFetching && !query.isError && !action.isPending)
  return (
    <Panel icon={Star} title={tr("Teacher’s Choice")} description={canSelectTeacher ? tr("Ustozni tanlang va u dars beradigan 8–11-sinfdan oyiga 3 nafargacha o‘quvchini belgilang.") : tr("O‘zingiz dars beradigan sinfdan oyiga 3 nafargacha, 8–11-sinf o‘quvchisini tanlang.")} className="max-w-3xl">
      <QueryState query={query} rows={1} />
      <div className="grid items-end gap-3 sm:grid-cols-2">
        {canSelectTeacher && <NativeSelect label={tr("Ustoz")} value={teacher} onChange={(value) => { setTeacher(value); setClassId(""); setStudent("") }} items={(query.data?.teachers ?? []).map((item) => [item.id, item.fullName])} />}
        <Field label={tr("Oy")}><Input type="month" max={schoolDate().slice(0, 7)} value={month} onChange={(event) => { setMonth(event.target.value); setStudent("") }} /></Field>
        <NativeSelect label={tr("Sinf")} value={classId} onChange={(value) => { setClassId(value); setStudent("") }} items={classes} />
        <NativeSelect label={tr("O‘quvchi")} value={student} onChange={setStudent} items={available.map((item) => [item.studentId, item.fullName])} />
        <Button disabled={!canSubmit} onClick={() => action.mutate({ path: "/league/teacher-choice", data: { studentId: student, monthKey: month, ...(canSelectTeacher ? { teacherId: teacher } : {}) } }, { onSuccess: () => setStudent("") })}>
          <Star />{tr("Tanlash")}</Button>
      </div>
      {classId && <p className="mt-3 text-sm text-muted-foreground">{tr("Bu sinf uchun shu oyda: {count} / 3 ta tanlov.", { count: used })}</p>}
      {query.data && (!canSelectTeacher || teacher) && students.length === 0 && <p className="mt-3 text-sm text-muted-foreground">{tr("Bu ustozga biriktirilgan 8–11-sinflarda faol o‘quvchilar topilmadi. Dars jadvalini tekshiring.")}</p>}
      {choices.length > 0 && <div className="mt-5 space-y-2 border-t pt-4">
        <h3 className="text-sm font-semibold">{tr("Shu oyda tanlangan o‘quvchilar")}</h3>
        {choices.map((item) => <div key={item.studentId} className="flex flex-wrap justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm"><span>{item.className} · {item.fullName}</span><span className="font-semibold">+{item.xp} XP</span></div>)}
      </div>}
    </Panel>
  )
}

function YearPanel() {
  const { user } = useAuth()
  const [year, setYear] = useState("")
  const [password, setPassword] = useState("")
  const [confirm, setConfirm] = useState("")
  const [checksum, setChecksum] = useState("")
  const action = useAction()
  const years = useQuery({ queryKey: ["years", year], queryFn: () => api<{ years: Row[] }>(`/operations/years${year ? "?year=" + encodeURIComponent(year) : ""}`) })
  const preview = useQuery({ queryKey: ["rollover-preview"], queryFn: () => api<Row>("/operations/rollover"), enabled: Boolean(user?.isSuperAdmin) })
  const verified = useQuery({ queryKey: ["verified-backups"], queryFn: () => api<{ verifications: Row[] }>("/backups/verifications"), enabled: Boolean(user?.isSuperAdmin) })
  const list = years.data?.years ?? []

  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Panel icon={History} title={tr("Yakunlangan o‘quv yillari")} description={tr("Har bir yil yakunida jadval, a’zolik va davomat o‘zgarmas nusxada saqlanadi.")} action={year ? <Button size="sm" variant="outline" onClick={() => setYear("")}>{tr("Barcha yillar")}</Button> : undefined}>
        <QueryState query={years} rows={2} />
        {years.data && list.length === 0 && <Empty icon={History}>{tr("Hali birorta o‘quv yili yakunlanmagan.")}</Empty>}
        <div className="space-y-2">
          {list.map((item) => (
            <article key={item.source_year} className="rounded-xl border border-border/80 p-3">
              <button type="button" onClick={() => setYear(item.source_year)} className="flex w-full items-center justify-between gap-3 text-left">
                <span className="font-bold tabular-nums">{item.source_year} → {item.target_year}</span>
                <ArrowRight className="size-4 text-muted-foreground" aria-hidden="true" />
              </button>
              {item.snapshot && (
                <div className="mt-3 space-y-2 border-t border-border/70 pt-3 text-sm">
                  <div className="flex flex-wrap gap-1.5">
                    <Pill tone="neutral">{item.snapshot.membership.length}{" "}{tr("o‘quvchi")}</Pill>
                    <Pill tone="neutral">{tr("{count} dars", { count: item.snapshot.timetable.length })}</Pill>
                    <Pill tone="neutral">{item.snapshot.attendance.length}{" "}{tr("davomat qaydi")}</Pill>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {item.snapshot.classes.map((group: Row) => <Pill key={group.id} tone="primary">{group.grade}-{group.section} · {group.students}</Pill>)}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      </Panel>

      {user?.isSuperAdmin && (
        <Panel icon={AlertTriangle} tone="danger" title={tr("O‘quv yilini yakunlash")} description={tr("Qaytarib bo‘lmaydigan amal: 11-sinflar bitiradi, qolganlar keyingi sinfga o‘tadi.")}>
          <QueryState query={preview} rows={2} />
          {preview.data && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 text-center">
                {[[tr("O‘tish"), `${preview.data.source} → ${preview.data.target}`], [tr("O‘quvchi"), preview.data.students], [tr("Bitiruvchi"), preview.data.graduates]].map(([label, value]) => (
                  <div key={String(label)} className="rounded-xl border border-border/80 bg-muted/40 p-3">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="mt-1 text-sm font-bold tabular-nums">{value}</p>
                  </div>
                ))}
              </div>
              <p className="text-sm leading-6 text-muted-foreground">{tr("Eski jadval tarixda saqlanadi; yangi yil uchun jadval qaytadan kiritiladi.")}{" "}<Link className="font-semibold text-primary underline-offset-4 hover:underline" to="/backups">{tr("Avval backup oling va tiklanishini tekshiring.")}</Link></p>
              <NativeSelect label={tr("Tekshirilgan backup")} value={checksum} onChange={setChecksum} placeholder={tr("Oxirgi 24 soatdagi tekshiruvni tanlang")} items={(verified.data?.verifications ?? []).filter((item) => item.source_year === preview.data?.source).map((item) => [item.checksum, `${item.source_year} · ${formatDateTimeValue(item.verified_at)}`])} />
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tr("Amaldagi parol")}><Input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} /></Field>
                <Field label={tr("Tasdiqlash: YILNI YAKUNLASH")}><Input value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="off" /></Field>
              </div>
              <Button variant="destructive" className="w-full" disabled={!checksum || !password || confirm !== "YILNI YAKUNLASH" || action.isPending} onClick={() => action.mutate({ path: "/operations/rollover", data: { source: preview.data!.source, hash: preview.data!.hash, backupChecksum: checksum, confirm, currentPassword: password } }, { onSuccess: () => { setPassword(""); setConfirm(""); setChecksum("") } })}>
                <AlertTriangle />{tr("O‘quv yilini yakunlash")}</Button>
            </div>
          )}
        </Panel>
      )}
    </div>
  )
}

function AdminPanel() {
  // Two independent lists with different page sizes (audit 200, archive 500);
  // one shared counter moved both at once and skipped rows in the shorter one.
  const [archivePage, setArchivePage] = useState(1)
  const [auditPage, setAuditPage] = useState(1)
  const action = useAction()
  const quality = useQuery({ queryKey: ["quality"], queryFn: () => api<{ issues: Row[] }>("/operations/quality") })
  const archive = useQuery({ queryKey: ["archive", archivePage], queryFn: () => api<{ users: Row[] }>(`/operations/archive?page=${archivePage}`) })
  const audit = useQuery({ queryKey: ["audit", auditPage], queryFn: () => api<{ entries: Row[] }>(`/operations/audit?page=${auditPage}`) })
  const issues = quality.data?.issues ?? []
  const archived = archive.data?.users ?? []
  const entries = audit.data?.entries ?? []

  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <Panel icon={AlertTriangle} title={tr("Ma’lumotlar sifati")} description={issues.length ? tr("{length} ta muammo topildi", { length: issues.length }) : tr("Jadval, biriktirish va o‘rinbosarlik tekshiruvi")}>
        <QueryState query={quality} rows={2} />
        {quality.data && issues.length === 0 && <Empty icon={CheckCircle2}>{tr("Tekshirilgan mezonlarda muammo topilmadi.")}</Empty>}
        <ul className="space-y-2">
          {issues.map((issue, index) => (
            <li key={`${issue.code}-${issue.id}-${index}`}>
              <Link to={issue.href} className="flex items-center gap-3 rounded-xl border border-border/80 p-3 transition-colors hover:border-primary/25 hover:bg-muted/50">
                <AlertTriangle className="size-4 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden="true" />
                <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{tr(issue.label)}</span><span className="block text-xs text-muted-foreground">{tr(issue.reason)}</span></span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel icon={Archive} title={tr("Arxiv")} description={tr("Arxivlangan akkauntlar ma’lumotlari saqlanadi va qayta faollashtirilishi mumkin.")}>
        <QueryState query={archive} rows={2} />
        {archive.data && archived.length === 0 && <Empty icon={Archive}>{tr("Arxiv bo‘sh.")}</Empty>}
        <ul className="divide-y divide-border/70">
          {archived.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0"><p className="truncate font-semibold">{item.full_name}</p><p className="text-xs text-muted-foreground">{item.role}</p></div>
              <Button size="sm" variant="outline" disabled={!item.canRestore || action.isPending} onClick={() => action.mutate({ path: `/users/${item.id}/restore`, data: { confirm: true } })}>{tr("Faollashtirish")}</Button>
            </li>
          ))}
        </ul>
        <Pager page={archivePage} onPage={setArchivePage} hasNext={archived.length >= 500} />
      </Panel>

      <Panel icon={History} title={tr("Amallar tarixi")} description={tr("Kim, qachon va nimani o‘zgartirgani.")} className="xl:col-span-2">
        <QueryState query={audit} />
        {audit.data && entries.length === 0 && <Empty icon={History}>{tr("Hali yozuvlar yo‘q.")}</Empty>}
        <ul className="divide-y divide-border/70">
          {entries.map((entry) => (
            <li key={entry.id} className="grid gap-1 py-3 text-sm sm:grid-cols-[170px_minmax(0,1fr)]">
              <p className="text-xs tabular-nums text-muted-foreground">{formatDateTimeValue(entry.created_at)}</p>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold">{entry.actor}</span>
                  <code className="rounded-md bg-muted px-1.5 py-0.5 text-xs">{entry.action}</code>
                  <Pill tone={entry.result === "SUCCESS" ? "green" : "red"}>{entry.result === "SUCCESS" ? tr("Muvaffaqiyatli") : tr("Xato")}</Pill>
                </p>
                {entry.changes && Object.entries(entry.changes).map(([field, value]) => (
                  <p key={field} className="mt-1 break-all text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{field}:</span> {JSON.stringify((value as Row).before)} → {JSON.stringify((value as Row).after)}
                  </p>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <Pager page={auditPage} onPage={setAuditPage} hasNext={entries.length >= 200} />
      </Panel>
    </div>
  )
}
