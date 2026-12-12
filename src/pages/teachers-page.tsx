import { useMemo, useState } from "react"
import { BookOpenText, CalendarDays, GraduationCap, KeyRound, Mail, Pencil, Phone, Plus, School, Search, UsersRound } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { api, ApiError } from "@/lib/api"
import { formatDateTimeValue } from "@/lib/format"

import { tr } from "../../shared/text"

type TeacherLesson = { classId: string; className: string; subjectName: string; weekly: number }
type Teacher = {
  id: string
  fullName: string
  subjects: { id: string; name: string }[]
  lessons: TeacherLesson[]
  weeklyLessons: number
  homeroomClasses: { id: string; name: string }[]
  phone: string
  email: string
  username: string
  mustChangePassword: boolean
  lastLoginAt: string | null
}
type TeacherClass = { id: string; name: string; grade: number; homeroomTeacherId: string | null; homeroomTeacherName: string | null; studentCount: number }
type TeachersData = { teachers: Teacher[]; classes: TeacherClass[] }
type Tab = "teachers" | "homeroom"

const fieldClass = "h-9 w-full rounded-md border border-input bg-card px-2.5 text-sm text-foreground dark:bg-field"

export function TeachersPage() {
  const { user } = useAuth()
  const isAdmin = user?.role === "ADMIN"
  // The class-teacher endpoint accepts management; everyone else reads.
  const canAssign = user?.role === "ADMIN" || user?.role === "STAFF"
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<Tab>("teachers")
  const [search, setSearch] = useState("")
  const [subjectId, setSubjectId] = useState("")

  const query = useQuery({ queryKey: ["teachers"], queryFn: () => api<TeachersData>("/teachers") })
  const assign = useMutation({
    mutationFn: ({ classId, teacherId }: { classId: string; teacherId: string | null }) =>
      api<{ message: string }>(`/classes/${classId}/teacher`, { method: "PUT", body: JSON.stringify({ teacherId }) }),
    onSuccess: (result) => {
      for (const key of ["teachers", "classes", "skills", "conduct"]) void queryClient.invalidateQueries({ queryKey: [key] })
      toast.success(result.message)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Sinf rahbari saqlanmadi.")),
  })

  const data = query.data
  const subjects = useMemo(() => {
    const all = new Map<string, string>()
    for (const teacher of data?.teachers ?? []) for (const subject of teacher.subjects) all.set(subject.id, subject.name)
    return [...all].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
  }, [data])
  const visible = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase()
    return (data?.teachers ?? []).filter((teacher) =>
      (!needle || teacher.fullName.toLocaleLowerCase().includes(needle) || teacher.subjects.some((subject) => subject.name.toLocaleLowerCase().includes(needle) || tr(subject.name).toLocaleLowerCase().includes(needle)))
      && (!subjectId || teacher.subjects.some((subject) => subject.id === subjectId)))
  }, [data, search, subjectId])
  const withoutHomeroom = (data?.classes ?? []).filter((item) => !item.homeroomTeacherId).length

  return (
    <>
      <PageHeader
        title={tr("Ustozlar")}
        description={tr("Ustozlar, ular o‘tadigan fanlar va sinflar hamda har bir sinfning sinf rahbari.")}
        action={isAdmin ? (
          <Button onClick={() => navigate("/users?new=TEACHER")} className="bg-primary text-primary-foreground hover:bg-primary/90"><Plus />{tr("Yangi ustoz")}</Button>
        ) : undefined}
      />

      {query.isError ? (
        <div className="mt-6"><EmptyState icon={GraduationCap} title={tr("Ustozlar yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Qayta urinib ko‘ring.")} /></div>
      ) : query.isLoading || !data ? (
        <div className="mt-6"><LoadingBlock /></div>
      ) : (
        <div className="mt-6 space-y-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <Stat icon={GraduationCap} label={tr("Ustozlar")} value={data.teachers.length} />
            <Stat icon={School} label={tr("Sinf rahbari biriktirilgan sinflar")} value={`${data.classes.length - withoutHomeroom} / ${data.classes.length}`} />
            <Stat icon={CalendarDays} label={tr("Haftalik darslar")} value={data.teachers.reduce((sum, teacher) => sum + teacher.weeklyLessons, 0)} />
          </div>

          <div className="pill-tabs" role="group" aria-label={tr("Bo‘lim")}>
            {([["teachers", tr("Ustozlar")], ["homeroom", tr("Sinf rahbarlari")]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={tab === value} className={`pill-tab ${tab === value ? "pill-tab-active" : ""}`} onClick={() => setTab(value)}>
                {label}{value === "homeroom" && withoutHomeroom > 0 ? ` (${tr("{count} tasi bo‘sh", { count: withoutHomeroom })})` : ""}
              </button>
            ))}
          </div>

          {tab === "teachers" ? (
            <>
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr("Ism yoki fan bo‘yicha qidirish…")} className="pl-9" aria-label={tr("Qidirish")} />
                </div>
                <select className={`${fieldClass} sm:w-60`} value={subjectId} onChange={(event) => setSubjectId(event.target.value)} aria-label={tr("Fan bo‘yicha filtr")}>
                  <option value="">{tr("Barcha fanlar")}</option>
                  {subjects.map((subject) => <option key={subject.id} value={subject.id}>{tr(subject.name)}</option>)}
                </select>
              </div>
              {visible.length === 0 ? (
                <EmptyState icon={UsersRound} title={tr("Ustoz topilmadi")} description={tr("Qidiruv yoki filtrni o‘zgartiring.")} />
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {visible.map((teacher) => <TeacherCard key={teacher.id} teacher={teacher} isAdmin={isAdmin} />)}
                </div>
              )}
            </>
          ) : (
            <Card className="overflow-hidden rounded-lg border border-border">
              <Table>
                <TableHeader className="bg-muted/60">
                  <TableRow>
                    <TableHead className="w-24">{tr("Sinf")}</TableHead>
                    <TableHead className="w-28">{tr("O‘quvchilar")}</TableHead>
                    <TableHead>{tr("Sinf rahbari")}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.classes.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-bold text-foreground">{item.name}</TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">{item.studentCount}</TableCell>
                      <TableCell>
                        {canAssign ? (
                          <select
                            className={`${fieldClass} max-w-sm`}
                            aria-label={tr("{name} sinf rahbari", { name: item.name })}
                            value={item.homeroomTeacherId ?? ""}
                            disabled={assign.isPending}
                            onChange={(event) => assign.mutate({ classId: item.id, teacherId: event.target.value || null })}
                          >
                            <option value="">{tr("Biriktirilmagan")}</option>
                            {data.teachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.fullName}</option>)}
                            {item.homeroomTeacherId && !data.teachers.some((teacher) => teacher.id === item.homeroomTeacherId) && (
                              <option value={item.homeroomTeacherId}>{item.homeroomTeacherName ?? tr("Nofaol ustoz")}</option>
                            )}
                          </select>
                        ) : item.homeroomTeacherName ? (
                          <span className="font-medium text-foreground">{item.homeroomTeacherName}</span>
                        ) : (
                          <span className="text-muted-foreground">{tr("Biriktirilmagan")}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          )}
        </div>
      )}
    </>
  )
}

function Stat({ icon: Icon, label, value }: { icon: typeof GraduationCap; label: string; value: string | number }) {
  return (
    <Card className="rounded-lg border border-border">
      <CardContent className="flex items-center gap-3 p-4">
        <span className="grid size-10 place-items-center rounded-xl bg-secondary text-primary"><Icon className="size-5" aria-hidden="true" /></span>
        <div>
          <p className="text-xl font-bold tabular-nums text-foreground">{value}</p>
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  )
}

function TeacherCard({ teacher, isAdmin }: { teacher: Teacher; isAdmin: boolean }) {
  return (
    <Card className="rounded-lg border border-border transition hover:border-primary/40">
      <CardContent className="flex h-full flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-bold leading-snug text-foreground">{teacher.fullName}</h2>
            {teacher.homeroomClasses.length > 0 && (
              <Badge variant="secondary" className="mt-1.5 border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                {tr("Sinf rahbari: {classes}", { classes: teacher.homeroomClasses.map((item) => item.name).join(", ") })}
              </Badge>
            )}
          </div>
          {isAdmin && (
            <Button asChild variant="ghost" size="icon-sm" aria-label={tr("Tahrirlash")}>
              <Link to={`/users?search=${encodeURIComponent(teacher.fullName)}&edit=${teacher.id}`}><Pencil className="size-4 text-muted-foreground" /></Link>
            </Button>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          <BookOpenText className="mt-0.5 size-4 text-muted-foreground" aria-hidden="true" />
          {teacher.subjects.length ? teacher.subjects.map((subject) => (
            <span key={subject.id} className="rounded-sm bg-secondary px-1.5 py-0.5 text-xs font-semibold text-secondary-foreground">{tr(subject.name)}</span>
          )) : <span className="text-xs text-muted-foreground">{tr("Fan biriktirilmagan")}</span>}
        </div>

        <div>
          <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
            {tr("Dars o‘tadigan sinflar")}{teacher.weeklyLessons ? ` · ${tr("haftasiga {count} soat", { count: teacher.weeklyLessons })}` : ""}
          </p>
          {teacher.lessons.length ? (
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {teacher.lessons.map((lesson) => (
                <li key={`${lesson.classId}-${lesson.subjectName}`}>
                  <Link to={`/timetable?classId=${lesson.classId}`} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs text-foreground hover:border-primary hover:text-primary">
                    <span className="font-bold">{lesson.className}</span>
                    {lesson.subjectName && <span className="text-muted-foreground">· {tr(lesson.subjectName)}</span>}
                    <span className="text-muted-foreground">· {lesson.weekly}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-xs text-muted-foreground">{tr("Dars jadvalida darsi yo‘q")}</p>}
        </div>

        {(teacher.phone || teacher.email) && (
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            {teacher.phone && <a href={`tel:${teacher.phone}`} className="inline-flex items-center gap-1 hover:text-primary"><Phone className="size-3.5" aria-hidden="true" />{teacher.phone}</a>}
            {teacher.email && <a href={`mailto:${teacher.email}`} className="inline-flex items-center gap-1 hover:text-primary"><Mail className="size-3.5" aria-hidden="true" />{teacher.email}</a>}
          </div>
        )}

        {isAdmin && (
          <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border/70 pt-3 text-xs text-muted-foreground">
            <span className="font-mono">@{teacher.username}</span>
            {teacher.mustChangePassword && <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300"><KeyRound className="size-3.5" aria-hidden="true" />{tr("Vaqtinchalik parol")}</span>}
            <span>{teacher.lastLoginAt ? tr("Oxirgi kirish: {date}", { date: formatDateTimeValue(teacher.lastLoginAt) }) : tr("Hali kirmagan")}</span>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
