import { Fragment, useEffect, useMemo, useState, type CSSProperties } from "react"
import {
  CalendarClock,
  CalendarDays,
  Clock3,
  MapPin,
  Pencil,
  Plus,
  Printer,
  Search,
  Table,
  Trash2,
  UserRound,
  UsersRound,
} from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError } from "@/lib/api"
import type { ClubScheduleEntry, References } from "@/types"

import { tr } from "../../shared/text"
type ClubForm = {
  name: string
  category: string
  classId: string
  teacherId: string
  weekday: number
  startTime: string
  endTime: string
  room: string
  description: string
  isActive: boolean
}

type SubjectDepartment = "EXACT" | "NATURAL" | "LANGUAGES" | "SOCIAL" | "ARTS_SPORT" | "OTHER"

const departmentMeta: Record<SubjectDepartment, { label: string; icon: string; bg: string; border: string; text: string; badgeBg: string }> = {
  EXACT: { label: tr("Aniq fanlar va IT"), icon: "📐", bg: "bg-blue-500/10", border: "border-blue-500/25", text: "text-blue-900 dark:text-blue-200", badgeBg: "bg-blue-500/15 text-blue-800 dark:text-blue-300" },
  NATURAL: { label: tr("Tabiiy fanlar"), icon: "🧪", bg: "bg-emerald-500/10", border: "border-emerald-500/25", text: "text-emerald-900 dark:text-emerald-200", badgeBg: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300" },
  LANGUAGES: { label: tr("Tillar va adabiyot"), icon: "📚", bg: "bg-secondary0/10", border: "border-primary/30", text: "text-primary dark:text-primary", badgeBg: "bg-secondary0/15 text-primary dark:text-primary" },
  SOCIAL: { label: tr("Ijtimoiy fanlar"), icon: "🏛️", bg: "bg-amber-500/10", border: "border-amber-500/25", text: "text-amber-900 dark:text-amber-200", badgeBg: "bg-amber-500/15 text-amber-800 dark:text-amber-300" },
  ARTS_SPORT: { label: tr("Sport, San’at va Ijod"), icon: "⚽", bg: "bg-secondary0/10", border: "border-primary/30", text: "text-primary dark:text-primary", badgeBg: "bg-secondary0/15 text-primary dark:text-primary" },
  OTHER: { label: tr("Umumiy to‘garaklar"), icon: "🌟", bg: "bg-muted/80", border: "border-border", text: "text-foreground", badgeBg: "bg-muted text-foreground" },
}

const departmentOrder: SubjectDepartment[] = ["EXACT", "NATURAL", "LANGUAGES", "SOCIAL", "ARTS_SPORT", "OTHER"]

function getSubjectDepartment(text: string): SubjectDepartment {
  const s = (text || "").toLowerCase()
  if (s.includes("matematik") || s.includes("algebra") || s.includes("geometriy") || s.includes("fizik") || s.includes("informatik") || s.includes("robot") || s.includes("shaxmat") || s.includes("aniq") || s.includes("it") || s.includes("astronom") || s.includes("dasturlash")) {
    return "EXACT"
  }
  if (s.includes("kimyo") || s.includes("biolog") || s.includes("geograf") || s.includes("tabiiy") || s.includes("tabiat")) {
    return "NATURAL"
  }
  if (s.includes("ona tili") || s.includes("adabiyot") || s.includes("ingliz") || s.includes("rus") || s.includes("koreys") || s.includes("til") || s.includes("nemis") || s.includes("arab") || s.includes("ielts") || s.includes("speaking")) {
    return "LANGUAGES"
  }
  if (s.includes("tarix") || s.includes("tarbiya") || s.includes("huquq") || s.includes("ijtimoiy") || s.includes("iqtisod") || s.includes("ma'naviyat")) {
    return "SOCIAL"
  }
  if (s.includes("jismoniy") || s.includes("sport") || s.includes("futbol") || s.includes("voleybol") || s.includes("tennis") || s.includes("tasviriy") || s.includes("san'at") || s.includes("musiqa") || s.includes("teatr") || s.includes("turon") || s.includes("zakovat") || s.includes("rassom") || s.includes("chizmachilik")) {
    return "ARTS_SPORT"
  }
  return "OTHER"
}

const emptyForm: ClubForm = {
  name: "",
  category: "",
  classId: "ALL",
  teacherId: "",
  weekday: 1,
  startTime: "15:15",
  endTime: "16:15",
  room: "",
  description: "",
  isActive: true,
}

export function ClubSchedulePage() {
  const { user } = useAuth()
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const canManage = user?.role === "ADMIN" || user?.role === "STAFF"

  const [classFilter, setClassFilter] = useState(user?.classId ?? "ALL")
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedDepartment, setSelectedDepartment] = useState<string>("ALL")
  const [viewMode, setViewMode] = useState<"TABLE" | "DAY_CARDS">("TABLE")
  const [onlyWithClubs, setOnlyWithClubs] = useState(true)

  const [editorOpen, setEditorOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deletingItem, setDeletingItem] = useState<ClubScheduleEntry | null>(null)
  const [form, setForm] = useState<ClubForm>(emptyForm)

  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references") })
  const schedule = useQuery({
    queryKey: ["club-schedule", classFilter],
    queryFn: () => api<{ entries: ClubScheduleEntry[] }>(`/club-schedule${classFilter !== "ALL" ? `?classId=${classFilter}` : ""}`),
  })

  const daysOfWeek = useMemo(
    () => (refs.data?.saturdayLessonsEnabled ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]),
    [refs.data?.saturdayLessonsEnabled],
  )
  const todayDay = new Date().getDay() || 7

  useEffect(() => {
    if (user?.role !== "STUDENT" || !user.classId || classFilter === user.classId) return
    setClassFilter(user.classId)
  }, [classFilter, user?.classId, user?.role])

  const save = useMutation({
    mutationFn: () => api(editingId ? `/club-schedule/${editingId}` : "/club-schedule", {
      method: editingId ? "PATCH" : "POST",
      body: JSON.stringify({ ...form, classId: form.classId === "ALL" ? null : form.classId }),
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["club-schedule"] })
      setEditorOpen(false)
      toast.success(editingId ? tr("To‘garak jadvali yangilandi.") : tr("To‘garak jadvalga qo‘shildi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("To‘garak saqlanmadi.")),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/club-schedule/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["club-schedule"] })
      setDeletingItem(null)
      toast.success(tr("To‘garak jadvaldan o‘chirildi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("To‘garak o‘chirilmadi.")),
  })

  function addEntry(day = 1, preselectedTeacherId = "", preselectedRoom = "") {
    const firstTeacher = refs.data?.teachers[0]
    const selectedClass = refs.data?.classes.find((item) => item.id === classFilter)
    setEditingId(null)
    setForm({
      ...emptyForm,
      weekday: day,
      classId: classFilter,
      teacherId: preselectedTeacherId || firstTeacher?.id || "",
      room: preselectedRoom || selectedClass?.room || "",
    })
    setEditorOpen(true)
  }

  function editEntry(entry: ClubScheduleEntry) {
    setEditingId(entry.id)
    setForm({
      name: entry.name,
      category: entry.category,
      classId: entry.classId ?? "ALL",
      teacherId: entry.teacherId,
      weekday: entry.weekday,
      startTime: entry.startTime,
      endTime: entry.endTime,
      room: entry.room,
      description: entry.description,
      isActive: entry.isActive,
    })
    setEditorOpen(true)
  }

  const activeClasses = refs.data?.classes.filter((item) => item.isActive) ?? []
  const entries = schedule.data?.entries ?? []
  const subjectMap = useMemo(
    () => new Map((refs.data?.subjects ?? []).map((s) => [s.id, s])),
    [refs.data?.subjects],
  )

  // Aggregate teacher matrix data
  const teacherMatrix = useMemo(() => {
    const teacherMap = new Map<string, {
      id: string
      fullName: string
      subjects: { id: string; name: string; color: string }[]
      department: SubjectDepartment
      clubs: ClubScheduleEntry[]
      clubsByDay: Map<number, ClubScheduleEntry[]>
    }>()

    // 1. Initialize from reference teachers (Admin & Staff)
    for (const t of refs.data?.teachers ?? []) {
      const teacherSubjects = t.subjectIds.map((id) => subjectMap.get(id)).filter(Boolean) as { id: string; name: string; color: string }[]
      const combinedSubjectText = teacherSubjects.map((s) => s.name).join(" ")
      const department = getSubjectDepartment(combinedSubjectText)

      const clubsByDay = new Map<number, ClubScheduleEntry[]>()
      for (const d of [1, 2, 3, 4, 5, 6]) clubsByDay.set(d, [])

      teacherMap.set(t.id, {
        id: t.id,
        fullName: t.fullName,
        subjects: teacherSubjects,
        department,
        clubs: [],
        clubsByDay,
      })
    }

    // 2. Attach all club schedule entries (Ensures students also see teachers with clubs)
    for (const entry of entries) {
      let tItem = teacherMap.get(entry.teacherId)
      if (!tItem) {
        const clubsByDay = new Map<number, ClubScheduleEntry[]>()
        for (const d of [1, 2, 3, 4, 5, 6]) clubsByDay.set(d, [])
        tItem = {
          id: entry.teacherId,
          fullName: entry.teacherName,
          subjects: [],
          department: getSubjectDepartment(`${entry.category} ${entry.name}`),
          clubs: [],
          clubsByDay,
        }
        teacherMap.set(entry.teacherId, tItem)
      }

      tItem.clubs.push(entry)
      tItem.clubsByDay.get(entry.weekday)?.push(entry)

      if (tItem.department === "OTHER" && (entry.category || entry.name)) {
        const inferred = getSubjectDepartment(`${entry.category} ${entry.name}`)
        if (inferred !== "OTHER") tItem.department = inferred
      }
    }

    // 3. Filter by search & department
    const q = searchQuery.trim().toLowerCase()
    let teacherList = Array.from(teacherMap.values())

    if (onlyWithClubs) {
      teacherList = teacherList.filter((t) => t.clubs.length > 0)
    }

    if (selectedDepartment !== "ALL") {
      teacherList = teacherList.filter((t) => t.department === selectedDepartment)
    }

    if (q) {
      teacherList = teacherList.filter((t) => {
        return (
          t.fullName.toLowerCase().includes(q) ||
          t.subjects.some((s) => s.name.toLowerCase().includes(q)) ||
          t.clubs.some((c) =>
            c.name.toLowerCase().includes(q) ||
            c.category.toLowerCase().includes(q) ||
            c.room.toLowerCase().includes(q) ||
            (c.className && c.className.toLowerCase().includes(q))
          )
        )
      })
    }

    // 4. Group by department
    const grouped = new Map<SubjectDepartment, typeof teacherList>()
    for (const dept of departmentOrder) {
      grouped.set(dept, [])
    }

    for (const t of teacherList) {
      grouped.get(t.department)?.push(t)
    }

    // Sort teachers inside each department alphabetically
    for (const [dept, list] of grouped.entries()) {
      list.sort((a, b) => a.fullName.localeCompare(b.fullName, "uz"))
      grouped.set(dept, list)
    }

    return {
      allTeachers: teacherList,
      grouped,
      totalClubs: entries.length,
    }
  }, [refs.data?.teachers, subjectMap, entries, onlyWithClubs, selectedDepartment, searchQuery])

  // Entries grouped by day for Day Cards view
  const entriesByDay = useMemo(() => {
    const result = new Map<number, ClubScheduleEntry[]>()
    for (const day of daysOfWeek) result.set(day, [])
    for (const entry of entries) {
      if (result.has(entry.weekday)) {
        result.get(entry.weekday)?.push(entry)
      }
    }
    for (const [, list] of result.entries()) {
      list.sort((a, b) => a.startTime.localeCompare(b.startTime))
    }
    return result
  }, [entries, daysOfWeek])

  const invalidTime = !form.startTime || !form.endTime || form.endTime <= form.startTime
  const formIncomplete = form.name.trim().length < 2 || !form.teacherId || invalidTime

  return (
    <>
      <PageHeader
        title={tr("To‘garaklar jadvali")}
        description={tr("Maktab to‘garaklari, olimpiada to‘garaklari va sport mashg‘ulotlarining ustozlar hamda kunlar bo‘yicha yagona jadvali.")}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              onClick={() => window.print()}
              disabled={!entries.length}
              className="bg-card border-input text-primary hover:bg-muted/60 text-xs font-semibold h-10 px-3 shadow-2xs"
            >
              <Printer className="size-4 mr-1.5 text-muted-foreground" />{tr("Chop etish")}</Button>
            {canManage && (
              <Button
                onClick={() => addEntry()}
                disabled={refs.isLoading || refs.data?.teachers.length === 0}
                className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm font-semibold h-10 px-4"
              >
                <Plus className="size-4 mr-1.5" />{tr("To‘garak qo‘shish")}</Button>
            )}
          </div>
        }
      />

      {/* 🔍 Filter & Control Panel */}
      <div className="no-print mt-6 space-y-4 rounded-lg border border-border bg-card p-4 shadow-xs">
        {/* Top Controls: Search, Class Filter, Only with clubs, View Switcher */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 items-center gap-3 flex-wrap">
            {/* Search Input */}
            <div className="relative w-full sm:w-72">
              <Search className="size-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={tr("Ustoz, fan yoki to‘garak qidirish…")}
                className="pl-9 bg-muted/60 border-input h-10 text-xs"
              />
            </div>

            {/* Class Filter */}
            <div className="w-full sm:w-60">
              <Select value={classFilter} onValueChange={setClassFilter} disabled={user?.role === "STUDENT" || refs.isLoading}>
                <SelectTrigger className="w-full bg-muted/60 border-input h-10 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card">
                  {user?.role !== "STUDENT" && <SelectItem value="ALL">{tr("Barcha sinflar uchun")}</SelectItem>}
                  {activeClasses.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {tr(item.name)} · {item.track === "EXACT" ? tr("Aniq fanlar") : tr("Tabiiy fanlar")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Only with clubs toggle */}
            <label className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer bg-muted/60 px-3 py-2 rounded-xl border border-input hover:bg-muted transition">
              <input
                type="checkbox"
                checked={onlyWithClubs}
                onChange={(e) => setOnlyWithClubs(e.target.checked)}
                className="size-4 rounded text-primary accent-primary"
              />
              <span>{tr("Faqat to‘garagi bor ustozlar")}</span>
            </label>
          </div>

          {/* View Mode Switcher */}
          <div className="flex items-center gap-2 justify-between lg:justify-end">
            <div className="inline-flex rounded-xl border border-input bg-muted/60 p-1">
              <button
                type="button"
                onClick={() => setViewMode("TABLE")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  viewMode === "TABLE" ? "bg-card text-primary shadow-xs border border-border" : "text-muted-foreground hover:text-foreground"
                }`}
                title={tr("Haftalik yagona jadval ko‘rinishi")}
              >
                <Table className="size-3.5" />
                <span>{tr("Jadval ko‘rinishi")}</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("DAY_CARDS")}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  viewMode === "DAY_CARDS" ? "bg-card text-primary shadow-xs border border-border" : "text-muted-foreground hover:text-foreground"
                }`}
                title={tr("Kunlar kesimidagi kartochkalar")}
              >
                <CalendarDays className="size-3.5" />
                <span>{tr("Kunlar bo‘yicha")}</span>
              </button>
            </div>

            <Badge variant="outline" className="hidden sm:inline-flex bg-muted/60 px-3 py-2 text-xs text-muted-foreground border-input">{tr("To‘garaklar:")}{" "}<strong className="ml-1 text-primary">{tr("{length} ta", { length: entries.length })}</strong>
            </Badge>
          </div>
        </div>

        {/* Category / Department Filter Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 pt-1 border-t border-border/70">
          <button
            type="button"
            onClick={() => setSelectedDepartment("ALL")}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
              selectedDepartment === "ALL"
                ? "bg-primary text-primary-foreground shadow-xs"
                : "bg-muted text-muted-foreground hover:bg-accent hover:text-primary"
            }`}
          >{tr("Barchasi")}</button>
          {departmentOrder.map((dept) => {
            const meta = departmentMeta[dept]
            const active = selectedDepartment === dept
            return (
              <button
                key={dept}
                type="button"
                onClick={() => setSelectedDepartment(dept)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                  active
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "bg-muted text-muted-foreground hover:bg-accent hover:text-primary"
                }`}
              >
                <span>{meta.icon}</span>
                <span>{meta.label}</span>
              </button>
            )
          })}
        </div>
      </div>

      {/* 📊 Main Content Area */}
      {schedule.isLoading || refs.isLoading ? (
        <div className="mt-6"><LoadingBlock /></div>
      ) : schedule.isError ? (
        <div className="mt-6">
          <EmptyState icon={CalendarClock} title={tr("To‘garak jadvali yuklanmadi")} description={schedule.error instanceof ApiError ? schedule.error.message : t.common.refreshPage} />
        </div>
      ) : entries.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={CalendarClock}
            title={tr("To‘garak jadvali hali kiritilmagan")}
            description={canManage ? tr("Birinchi to‘garakni qo‘shing. Ustozlar va kunlar bo‘yicha to‘qnashuvlar avtomatik tekshiriladi.") : tr("To‘garaklar e’lon qilingach shu yerda ko‘rinadi.")}
          />
        </div>
      ) : teacherMatrix.allTeachers.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            icon={Search}
            title={tr("Mos to‘garak yoki ustoz topilmadi")}
            description={tr("Qidiruv so‘zini o‘zgartiring yoki filtrlarni tozalang.")}
          />
        </div>
      ) : viewMode === "TABLE" ? (
        /* 🌟 SINGLE UNIFIED TABLE VIEW: Weekdays across the top, Teacher rows grouped by subject */
        <section className="mt-6 overflow-hidden rounded-lg border border-input bg-card shadow-xs" aria-label={tr("To‘garaklar jadvali")}>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[960px]">
              {/* Single Unified Header */}
              <thead>
                <tr className="border-b border-input bg-muted/60">
                  <th scope="col" className="sticky left-0 z-20 w-64 min-w-[220px] max-w-[260px] bg-muted/60 border-r border-input p-3.5 text-xs font-extrabold uppercase tracking-wider text-primary">
                    <div className="flex items-center gap-1.5">
                      <UserRound className="size-4 text-amber-600 dark:text-amber-400" />
                      <span>{tr("Ustoz F.I.Sh. / Fan")}</span>
                    </div>
                  </th>
                  {daysOfWeek.map((day) => {
                    const isToday = day === todayDay
                    return (
                      <th
                        key={day}
                        scope="col"
                        className={`min-w-[170px] p-3.5 text-center text-xs font-extrabold uppercase tracking-wider border-r last:border-r-0 border-input ${
                          isToday ? "bg-primary/10 text-primary border-t-2 border-primary" : "text-foreground"
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1.5">
                          <span>{t.weekdays[day as keyof typeof t.weekdays]}</span>
                          {isToday && (
                            <span className="inline-block size-2 rounded-full bg-primary" title={tr("Bugun")} />
                          )}
                        </div>
                      </th>
                    )
                  })}
                </tr>
              </thead>

              {/* Table Body with Subject Department Sections */}
              <tbody className="divide-y divide-border">
                {departmentOrder.map((dept) => {
                  const teachersInDept = teacherMatrix.grouped.get(dept) ?? []
                  if (teachersInDept.length === 0) return null
                  const meta = departmentMeta[dept]
                  const deptClubCount = teachersInDept.reduce((acc, t) => acc + t.clubs.length, 0)

                  return (
                    <Fragment key={dept}>
                      {/* Department Section Divider Row */}
                      <tr className={`${meta.bg} border-y border-input`}>
                        <td
                          colSpan={daysOfWeek.length + 1}
                          className="sticky left-0 z-10 py-2.5 px-4"
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-base">{meta.icon}</span>
                              <span className={`font-extrabold text-xs uppercase tracking-wider ${meta.text}`}>
                                {meta.label}
                              </span>
                            </div>
                            <span className="text-[11px] font-semibold text-muted-foreground">{tr("{length} nafar ustoz · {deptClubCount} ta to‘garak", { length: teachersInDept.length, deptClubCount: deptClubCount })}</span>
                          </div>
                        </td>
                      </tr>

                      {/* Teacher Rows in this Department */}
                      {teachersInDept.map((teacher) => (
                        <tr key={teacher.id} className="hover:bg-muted/60 transition group/row">
                          {/* Teacher Column (Sticky Left) */}
                          <td className="sticky left-0 z-10 bg-card group-hover/row:bg-muted/40 border-r border-border p-3 align-top transition-colors">
                            <div className="font-bold text-xs text-foreground leading-tight">
                              {teacher.fullName}
                            </div>
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {teacher.subjects.length > 0 ? (
                                teacher.subjects.map((s) => (
                                  <span
                                    key={s.id}
                                    className="subject-text inline-block px-1.5 py-0.5 rounded text-[11px] font-bold truncate max-w-[180px]"
                                    style={{
                                      "--subject-color": s.color,
                                      backgroundColor: `${s.color}15`,
                                      borderLeft: `2.5px solid ${s.color}`,
                                    } as CSSProperties}
                                  >
                                    {s.name}
                                  </span>
                                ))
                              ) : (
                                <span className="inline-block px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[11px] font-medium">
                                  {meta.label}
                                </span>
                              )}
                            </div>
                            <div className="mt-2 text-[11px] text-muted-foreground">{tr("Haftalik:")}{" "}<strong className="text-primary font-semibold">{tr("{length} ta", { length: teacher.clubs.length })}</strong>
                            </div>
                          </td>

                          {/* Day Columns */}
                          {daysOfWeek.map((day) => {
                            const dayClubs = teacher.clubsByDay.get(day) ?? []
                            const isToday = day === todayDay

                            return (
                              <td
                                key={day}
                                className={`p-2 border-r last:border-r-0 border-border align-top transition-colors ${
                                  isToday ? "bg-muted/40" : "bg-card"
                                } group-hover/row:bg-muted/40`}
                              >
                                {dayClubs.length > 0 ? (
                                  <div className="space-y-2">
                                    {dayClubs.map((club) => (
                                      <div
                                        key={club.id}
                                        className={`rounded-xl border border-input bg-card p-2.5 shadow-2xs hover:shadow-xs hover:border-primary/40 transition group/card space-y-1.5 ${
                                          club.isActive ? "" : "opacity-60 bg-muted/60"
                                        }`}
                                      >
                                        <div className="flex items-start justify-between gap-1">
                                          <h4 className="font-bold text-xs text-foreground leading-tight line-clamp-2">
                                            {club.name}
                                          </h4>
                                          {canManage && (
                                            <div className="flex items-center gap-0.5 opacity-0 group-hover/card:opacity-100 transition shrink-0">
                                              <button
                                                type="button"
                                                onClick={() => editEntry(club)}
                                                className="p-1 text-muted-foreground hover:text-primary rounded hover:bg-muted"
                                                title={tr("Tahrirlash")}
                                              >
                                                <Pencil className="size-3" />
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setDeletingItem(club)}
                                                className="p-1 text-muted-foreground hover:text-red-600 rounded hover:bg-red-500/10"
                                                title={tr("O‘chirish")}
                                              >
                                                <Trash2 className="size-3" />
                                              </button>
                                            </div>
                                          )}
                                        </div>

                                        {club.category && (
                                          <span className="inline-block text-[11px] font-semibold text-primary bg-muted px-1.5 py-0.5 rounded">
                                            {club.category}
                                          </span>
                                        )}

                                        <div className="pt-1.5 border-t border-border/70 space-y-0.5 text-[11px]">
                                          <div className="flex items-center justify-between font-mono font-bold text-primary">
                                            <span className="flex items-center gap-1">
                                              <Clock3 className="size-3 text-amber-600 dark:text-amber-400" />
                                              {club.startTime}–{club.endTime}
                                            </span>
                                            {club.room && (
                                              <span className="flex items-center gap-0.5 font-sans font-medium text-muted-foreground text-[11px]">
                                                <MapPin className="size-2.5 text-amber-600 dark:text-amber-400" />
                                                {club.room}
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[11px] text-muted-foreground truncate" title={club.className ?? tr("Barcha sinflar uchun")}>
                                            {club.className ?? tr("Barcha sinflar")}
                                          </div>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                ) : canManage ? (
                                  <button
                                    type="button"
                                    onClick={() => addEntry(day, teacher.id, teacher.subjects[0]?.name ? tr("{name} xonasi", { name: tr(teacher.subjects[0].name) }) : "")}
                                    className="size-full min-h-[72px] rounded-xl border border-dashed border-border/70 hover:border-primary/40 hover:bg-muted/50 flex items-center justify-center transition group/empty"
                                    title={tr("{fullName}ga {value} kuniga to‘garak qo‘shish", { fullName: teacher.fullName, value: t.weekdays[day as keyof typeof t.weekdays] })}
                                  >
                                    <span className="opacity-0 group-hover/empty:opacity-100 flex items-center gap-1 text-[11px] font-semibold text-primary px-2 py-1 rounded-md bg-card border border-input shadow-2xs transition">
                                      <Plus className="size-3" />{" "}{tr("Qo‘shish")}</span>
                                  </button>
                                ) : (
                                  <div className="size-full min-h-[50px] flex items-center justify-center text-muted-foreground/50 text-xs">
                                    —
                                  </div>
                                )}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        /* 📅 DAY CARDS VIEW: Clean cards arranged by weekday */
        <section className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={tr("Kunlar bo‘yicha to‘garaklar")}>
          {daysOfWeek.map((day) => {
            const dayEntries = entriesByDay.get(day) ?? []
            return (
              <article key={day} className="overflow-hidden rounded-lg border border-border bg-card shadow-xs flex flex-col justify-between">
                <div>
                  <header className="flex items-center justify-between border-b border-border bg-muted/60 px-4 py-3">
                    <div>
                      <h2 className="font-extrabold text-foreground">{t.weekdays[day as keyof typeof t.weekdays]}</h2>
                      <p className="text-[11px] text-muted-foreground">{tr("{length} ta to‘garak", { length: dayEntries.length })}</p>
                    </div>
                    {canManage && (
                      <Button variant="ghost" size="icon-sm" onClick={() => addEntry(day)} aria-label={tr("{value} kuniga to‘garak qo‘shish", { value: t.weekdays[day as keyof typeof t.weekdays] })}>
                        <Plus className="size-4" />
                      </Button>
                    )}
                  </header>
                  <div className="divide-y divide-border">
                    {dayEntries.length === 0 ? (
                      <div className="grid min-h-28 place-items-center p-4 text-center text-xs text-muted-foreground">{tr("To‘garak belgilanmagan")}</div>
                    ) : (
                      dayEntries.map((entry) => {
                        const dept = getSubjectDepartment(`${entry.category} ${entry.name}`)
                        const meta = departmentMeta[dept]
                        return (
                          <div key={entry.id} className={`group p-4 ${entry.isActive ? "" : "opacity-55"}`}>
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="truncate font-bold text-foreground text-sm">{entry.name}</h3>
                                  {!entry.isActive && <Badge variant="secondary">{tr("Nofaol")}</Badge>}
                                </div>
                                <div className="flex items-center gap-2 mt-1">
                                  <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-md ${meta.badgeBg}`}>
                                    {meta.icon} {entry.category || meta.label}
                                  </span>
                                </div>
                              </div>
                              {canManage && (
                                <div className="flex shrink-0 gap-1">
                                  <Button variant="ghost" size="icon-sm" onClick={() => editEntry(entry)} aria-label={tr("{name}ni tahrirlash", { name: entry.name })}>
                                    <Pencil className="size-3.5" />
                                  </Button>
                                  <Button variant="ghost" size="icon-sm" disabled={remove.isPending} onClick={() => setDeletingItem(entry)} aria-label={tr("{name}ni o‘chirish", { name: entry.name })}>
                                    <Trash2 className="size-3.5 text-red-500" />
                                  </Button>
                                </div>
                              )}
                            </div>
                            <div className="mt-3 grid gap-1.5 text-xs text-muted-foreground">
                              <p className="flex items-center gap-2 font-semibold">
                                <Clock3 className="size-3.5 text-amber-600 dark:text-amber-400" />
                                <strong className="font-mono text-primary">{entry.startTime}–{entry.endTime}</strong>
                              </p>
                              <p className="flex items-center gap-2">
                                <UserRound className="size-3.5 text-muted-foreground" />
                                <span className="font-semibold text-foreground">{entry.teacherName}</span>
                              </p>
                              <p className="flex items-center gap-2 text-muted-foreground">
                                <UsersRound className="size-3.5 text-muted-foreground" />
                                <span>{entry.className ?? tr("Barcha sinflar uchun")}</span>
                              </p>
                              <p className="flex items-center gap-2 text-muted-foreground">
                                <MapPin className="size-3.5 text-amber-600 dark:text-amber-400" />
                                <span>{entry.room || tr("Xona belgilanmagan")}</span>
                              </p>
                            </div>
                            {entry.description && <p className="mt-3 line-clamp-3 border-t border-border/70 pt-2 text-xs leading-5 text-muted-foreground">{entry.description}</p>}
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </section>
      )}

      {/* ✏️ ADD / EDIT MODAL */}
      <Dialog open={editorOpen} onOpenChange={setEditorOpen}>
        <DialogContent className="max-w-xl bg-card max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-foreground">
              {editingId ? tr("To‘garakni tahrirlash") : tr("Yangi to‘garak qo‘shish")}
            </DialogTitle>
            <DialogDescription>{tr("To‘garak nomi, rahbari, haftaning kuni va vaqt oralig‘ini belgilang.")}</DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (!formIncomplete) save.mutate()
            }}
            className="space-y-4 py-2"
          >
            {/* Name */}
            <div className="space-y-1.5">
              <Label htmlFor="club-name">{tr("To‘garak nomi *")}</Label>
              <Input
                id="club-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder={tr("Masalan: Robototexnika va dasturlash")}
                className="bg-muted/60"
              />
            </div>

            {/* Category & Class */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="club-category">{tr("Yo‘nalish / Kategoriya")}</Label>
                <Input
                  id="club-category"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder={tr("Masalan: Olimpiada, IT, Sport")}
                  className="bg-muted/60"
                />
              </div>

              <div className="space-y-1.5">
                <Label>{tr("Qaysi sinf uchun")}</Label>
                <Select value={form.classId} onValueChange={(val) => setForm({ ...form, classId: val })}>
                  <SelectTrigger className="w-full bg-muted/60">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card">
                    <SelectItem value="ALL">{tr("Barcha sinflar uchun ochiq")}</SelectItem>
                    {activeClasses.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {tr(item.name)} ({item.track === "EXACT" ? tr("Aniq fanlar") : tr("Tabiiy fanlar")})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Teacher & Weekday */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{tr("To‘garak rahbari (Ustoz) *")}</Label>
                <Select value={form.teacherId} onValueChange={(val) => setForm({ ...form, teacherId: val })}>
                  <SelectTrigger className="w-full bg-muted/60">
                    <SelectValue placeholder={tr("Ustozni tanlang")} />
                  </SelectTrigger>
                  <SelectContent className="bg-card max-h-56">
                    {(refs.data?.teachers ?? []).map((teacher) => (
                      <SelectItem key={teacher.id} value={teacher.id}>
                        {teacher.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>{tr("Hafta kuni *")}</Label>
                <Select value={String(form.weekday)} onValueChange={(val) => setForm({ ...form, weekday: Number(val) })}>
                  <SelectTrigger className="w-full bg-muted/60">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-card">
                    {daysOfWeek.map((day) => (
                      <SelectItem key={day} value={String(day)}>
                        {t.weekdays[day as keyof typeof t.weekdays]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Times & Room */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="start-time">{tr("Boshlanish vaqti *")}</Label>
                <Input
                  id="start-time"
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                  className="bg-muted/60"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="end-time">{tr("Tugash vaqti *")}</Label>
                <Input
                  id="end-time"
                  type="time"
                  value={form.endTime}
                  onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                  className="bg-muted/60"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="room-name">{tr("Xona / Joy")}</Label>
                <Input
                  id="room-name"
                  value={form.room}
                  onChange={(e) => setForm({ ...form, room: e.target.value })}
                  placeholder="Masalan: 304-xona"
                  className="bg-muted/60"
                />
              </div>
            </div>

            {invalidTime && (
              <p className="text-xs text-red-500 font-medium">{tr("Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak.")}</p>
            )}

            {/* Description */}
            <div className="space-y-1.5">
              <Label htmlFor="club-desc">{tr("To‘garak haqida qo‘shimcha ma’lumot")}</Label>
              <Textarea
                id="club-desc"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder={tr("To‘garakning maqsadi, talablari yoki rejasi haqida qisqacha…")}
                rows={2}
                className="bg-muted/60"
              />
            </div>

            {/* Active Switch */}
            <div className="flex items-center justify-between rounded-xl border border-border bg-muted/60 p-3">
              <div>
                <Label htmlFor="is-active" className="cursor-pointer font-bold text-xs text-foreground">{tr("Faol holatda")}</Label>
                <p className="text-[11px] text-muted-foreground">{tr("O‘quvchilar jadvalida ko‘rinadi")}</p>
              </div>
              <Switch
                id="is-active"
                checked={form.isActive}
                onCheckedChange={(checked) => setForm({ ...form, isActive: checked })}
              />
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setEditorOpen(false)} disabled={save.isPending}>{tr("Bekor qilish")}</Button>
              <Button type="submit" disabled={formIncomplete || save.isPending} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                {save.isPending ? tr("Saqlanmoqda…") : editingId ? tr("Saqlash") : tr("Qo‘shish")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 🗑️ DELETE CONFIRMATION DIALOG */}
      <Dialog open={Boolean(deletingItem)} onOpenChange={(open) => !open && setDeletingItem(null)}>
        <DialogContent className="max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="text-red-600 dark:text-red-300 flex items-center gap-2">
              <Trash2 className="size-5 text-red-600 dark:text-red-300" />{tr("To‘garakni o‘chirish")}</DialogTitle>
            <DialogDescription>{tr("Rostdan ham")}{" "}<strong className="text-foreground">{deletingItem?.name}</strong>{" "}{tr("to‘garagini jadvaldan o‘chirmoqchimisiz?")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" onClick={() => setDeletingItem(null)} disabled={remove.isPending}>{tr("Bekor qilish")}</Button>
            <Button
              variant="destructive"
              onClick={() => deletingItem && remove.mutate(deletingItem.id)}
              disabled={remove.isPending}
            >
              {remove.isPending ? tr("O‘chirilmoqda…") : tr("O‘chirish")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
