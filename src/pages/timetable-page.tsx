import { useEffect, useMemo, useState, type CSSProperties } from "react"
import {
  BookOpen,
  CalendarDays,
  Clock3,
  MapPin,
  Pencil,
  Plus,
  Printer,
  Trash2,
  User,
  Utensils,
} from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { useSearchParams } from "react-router-dom"

import { useAuth } from "@/auth/auth-context"
import { BellScheduleEditor } from "@/features/timetable/bell-schedule-editor"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError } from "@/lib/api"
import {
  DEFAULT_BELL_SCHEDULE,
  getBigBreakInfo,
  getSlotTimes,
  hasTwoShifts,
  shiftSummaryForGrade,
  slotForGrade,
  visiblePeriodsForGrade,
  type BellSchedule,
} from "@/lib/bell-schedule"
import type { References, Subject, TimetableEntry } from "@/types"

import { tr } from "../../shared/text"
import { schoolDate } from "../../shared/school-date"
type EntryForm = { classId: string; subjectId: string; teacherId: string; coTeacherId: string; weekday: number; timeSlotId: string; startTime: string; endTime: string; room: string }
const emptyForm: EntryForm = { classId: "", subjectId: "", teacherId: "", coTeacherId: "", weekday: 1, timeSlotId: "", startTime: "08:30", endTime: "09:15", room: "" }

const emptyEntries: TimetableEntry[] = []

export function TimetablePage() {
  const { user } = useAuth()
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const canManage = user?.role === "ADMIN" || user?.role === "STAFF"
  const canEditBellSchedule = user?.role === "ADMIN"
  // Teachers get one personal week across all their classes instead of a class picker.
  const ownLessons = user?.role === "TEACHER"
  const [searchParams] = useSearchParams()
  const requestedClassId = searchParams.get("classId") ?? ""
  const [classFilter, setClassFilter] = useState(user?.classId ?? requestedClassId)
  const [open, setOpen] = useState(false)
  const [bellModalOpen, setBellModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState<EntryForm>(emptyForm)
  const [newSubjectName, setNewSubjectName] = useState("")

  // Current day of week in school timezone (1=Mon, ..., 6=Sat)
  const todayDay = new Date(`${schoolDate()}T12:00:00`).getDay() || 7
  const [compactDay, setCompactDay] = useState(todayDay >= 1 && todayDay <= 6 ? todayDay : 1)
  const [compactDayPicked, setCompactDayPicked] = useState(false)

  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references") })
  const bellSchedule = useQuery({ queryKey: ["bell-schedule"], queryFn: () => api<BellSchedule>("/bell-schedule") })
  const activeBellSchedule = bellSchedule.data ?? DEFAULT_BELL_SCHEDULE
  const periods = useMemo(() => Array.from({ length: activeBellSchedule.periodCount }, (_, index) => index + 1), [activeBellSchedule.periodCount])

  useEffect(() => {
    const activeClasses = refs.data?.classes.filter((item) => item.isActive) ?? []
    if (activeClasses.length === 0 || activeClasses.some((item) => item.id === classFilter)) return
    const preferred = activeClasses.find((item) => item.id === user?.classId) ?? activeClasses[0]
    setClassFilter(preferred.id)
  }, [classFilter, refs.data?.classes, user?.classId])

  useEffect(() => {
    if (requestedClassId && requestedClassId !== classFilter && refs.data?.classes.some((item) => item.id === requestedClassId)) setClassFilter(requestedClassId)
  }, [classFilter, refs.data?.classes, requestedClassId])

  const schedule = useQuery({
    queryKey: ["timetable", ownLessons ? "mine" : classFilter],
    queryFn: () => api<{ classId: string | null; entries: TimetableEntry[] }>(ownLessons ? "/timetable" : `/timetable?classId=${classFilter}`),
    enabled: ownLessons || Boolean(classFilter),
  })
  const entries = schedule.data?.entries ?? emptyEntries
  const hasSaturdayEntries = entries.some((entry) => entry.weekday === 6)
  const daysOfWeek = useMemo(
    () => (refs.data?.saturdayLessonsEnabled || hasSaturdayEntries ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]),
    [hasSaturdayEntries, refs.data?.saturdayLessonsEnabled],
  )

  useEffect(() => {
    if (!compactDayPicked && daysOfWeek.includes(todayDay) && compactDay !== todayDay) {
      setCompactDay(todayDay)
      return
    }
    if (!daysOfWeek.includes(compactDay)) setCompactDay(daysOfWeek.includes(todayDay) ? todayDay : 1)
  }, [compactDay, compactDayPicked, daysOfWeek, todayDay])

  const save = useMutation({
    mutationFn: () => api(editingId ? `/timetable/${editingId}` : "/timetable", {
      method: editingId ? "PATCH" : "POST",
      body: JSON.stringify({ ...form, coTeacherId: form.coTeacherId || null }),
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["timetable"] })
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      setOpen(false)
      toast.success(t.common.saved)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : t.common.errorOccurred),
  })

  const quickSubject = useMutation({
    mutationFn: () => api<{ subject: Subject; created: boolean }>("/subjects/quick-create", { method: "POST", body: JSON.stringify({ name: newSubjectName, teacherId: form.teacherId }) }),
    onSuccess: ({ subject }) => {
      setForm((current) => ({ ...current, subjectId: subject.id }))
      setNewSubjectName("")
      void queryClient.invalidateQueries({ queryKey: ["references"] })
      void queryClient.invalidateQueries({ queryKey: ["subjects"] })
      toast.success(t.common.saved)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : t.common.errorOccurred),
  })

  const remove = useMutation({
    mutationFn: (id: string) => api(`/timetable/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["timetable"] })
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      void queryClient.invalidateQueries({ queryKey: ["league"] })
      toast.success(t.common.saved)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : t.common.errorOccurred),
  })

  function add(presetWeekday?: number, presetPeriod?: number) {
    const activeClasses = refs.data?.classes.filter((item) => item.isActive) ?? []
    const classItem = activeClasses.find((item) => item.id === classFilter) ?? activeClasses[0]
    const subject = refs.data?.subjects.find((item) => item.isActive)
    const teacher = refs.data?.teachers.find((item) => subject && item.subjectIds.includes(subject.id))
    const allowedPeriods = visiblePeriodsForGrade(activeBellSchedule, classItem?.grade)
    const targetPeriod = presetPeriod ?? allowedPeriods[0] ?? 1
    const matchedSlot = refs.data?.timeSlots.find((s) => s.periodNumber === targetPeriod) ?? refs.data?.timeSlots[0]
    const slotTimes = getSlotTimes(activeBellSchedule, targetPeriod, classItem?.grade)

    setEditingId(null)
    setNewSubjectName("")
    setForm({
      ...emptyForm,
      classId: classItem?.id ?? "",
      subjectId: subject?.id ?? "",
      teacherId: teacher?.id ?? "",
      coTeacherId: "",
      weekday: presetWeekday ?? 1,
      timeSlotId: matchedSlot?.id ?? "",
      startTime: slotTimes.start,
      endTime: slotTimes.end,
      room: classItem?.room ?? "",
    })
    setOpen(true)
  }

  function edit(item: TimetableEntry) {
    setEditingId(item.id)
    setNewSubjectName("")
    setForm({
      classId: item.classId,
      subjectId: item.subjectId,
      teacherId: item.teacherId,
      coTeacherId: item.coTeacherId ?? "",
      weekday: item.weekday,
      timeSlotId: item.timeSlotId,
      startTime: item.startTime,
      endTime: item.endTime,
      room: item.room,
    })
    setOpen(true)
  }

  const activeClasses = refs.data?.classes.filter((item) => item.isActive) ?? []
  const exactClasses = activeClasses.filter((item) => item.track === "EXACT")
  const naturalClasses = activeClasses.filter((item) => item.track === "NATURAL")
  const selectedClass = activeClasses.find((item) => item.id === classFilter)
  const selectedGrade = ownLessons ? undefined : selectedClass?.grade
  const twoShiftSchool = hasTwoShifts(activeBellSchedule) && (activeBellSchedule.secondShiftGrades?.length ?? 0) > 0
  const shiftInfo = useMemo(
    () => (twoShiftSchool && selectedGrade != null ? shiftSummaryForGrade(activeBellSchedule, selectedGrade) : null),
    [activeBellSchedule, selectedGrade, twoShiftSchool],
  )
  const visibleDesktopPeriods = useMemo(() => {
    const basePeriods = !ownLessons && selectedGrade != null ? visiblePeriodsForGrade(activeBellSchedule, selectedGrade) : periods
    if (canManage || entries.length === 0) return basePeriods
    const min = Math.min(...entries.map((entry) => entry.periodNumber))
    const max = Math.max(...entries.map((entry) => entry.periodNumber))
    return basePeriods.filter((period) => period >= min && period <= max)
  }, [activeBellSchedule, canManage, entries, ownLessons, periods, selectedGrade])
  const bigBreak = useMemo(() => getBigBreakInfo(activeBellSchedule, selectedGrade), [activeBellSchedule, selectedGrade])
  const showBigBreakInView = bigBreak.enabled && visibleDesktopPeriods.includes(bigBreak.afterPeriod)

  const availableSubjects = refs.data?.subjects.filter((subject) => subject.isActive) ?? []
  const availableTeachers = refs.data?.teachers.filter((teacher) => teacher.subjectIds.includes(form.subjectId)) ?? []
  const availableCoTeachers = availableTeachers.filter((teacher) => teacher.id !== form.teacherId)
  const invalidTimeRange = !form.startTime || !form.endTime || form.endTime <= form.startTime
  const formIncomplete = !form.classId || !form.teacherId || !form.subjectId || !form.timeSlotId || invalidTimeRange
  const lessonByCell = useMemo(
    () => new Map(entries.map((entry) => [`${entry.weekday}:${entry.periodNumber}`, entry])),
    [entries],
  )
  const lessonCountByDay = useMemo(() => {
    const counts = new Map<number, number>()
    for (const entry of entries) counts.set(entry.weekday, (counts.get(entry.weekday) ?? 0) + 1)
    return counts
  }, [entries])

  return (
    <>
      <PageHeader
        title={t.timetable.title}
        description={t.timetable.description}
        action={
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="outline"
              className="bg-card border-amber-500/25 text-amber-900 dark:text-amber-200 hover:bg-amber-500/10 text-xs font-semibold h-10 px-3 shadow-2xs"
              onClick={() => setBellModalOpen(true)}
              title={tr("Maktab qo‘ng‘iroqlar va katta tanaffus jadvali")}
            >
              <Utensils className="size-4 mr-1.5 text-amber-700 dark:text-amber-300" />{tr("Qo‘ng‘iroqlar tartibi")}</Button>
            <Button
              variant="outline"
              className="bg-card border-input text-primary hover:bg-muted/60 text-xs font-semibold h-10 px-3 shadow-2xs"
              onClick={() => window.print()}
              disabled={!entries.length}
              title={tr("Jadvalni chop etish yoki PDF sifatida saqlash")}
            >
              <Printer className="size-4 mr-1.5 text-muted-foreground" />{tr("Chop etish")}</Button>
            {canManage && (
              <Button
                className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm font-semibold h-10 px-4"
                onClick={() => add()}
                disabled={refs.isLoading || refs.isError || !classFilter}
              >
                <Plus className="size-4 mr-1.5" />
                {t.timetable.addLesson}
              </Button>
            )}
          </div>
        }
      />

      {/* Sinf bo‘yicha yagona haftalik jadval filtri va tanaffus ko‘rsatkichi */}
      <div className="no-print mt-6 flex flex-col gap-4 rounded-lg border border-border bg-card p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-3 flex-wrap">
          {ownLessons ? (
            <div>
              <p className="text-sm font-bold text-foreground">{tr("Mening darslarim")}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{tr("Faqat siz o‘tadigan darslar — barcha sinflaringiz bo‘yicha.")}</p>
            </div>
          ) : (
          <div className="w-64 sm:w-72">
            <ClassSelector
              value={classFilter}
              onChange={setClassFilter}
              exactClasses={exactClasses}
              naturalClasses={naturalClasses}
              loading={refs.isLoading}
              placeholder={t.timetable.selectClassPlaceholder}
              exactLabel={t.timetable.exactTrack}
              naturalLabel={t.timetable.naturalTrack}
            />
          </div>
          )}
          {selectedClass && !ownLessons && (
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-primary bg-secondary px-3.5 py-2 rounded-xl border border-input">
                <BookOpen className="size-3.5 text-amber-600 dark:text-amber-400" />
                {selectedClass.name} · {selectedClass.track === "EXACT" ? t.timetable.exactTrack : t.timetable.naturalTrack}
              </span>
            </div>
          )}
        </div>

        {/* Big break & shift info & stats */}
        <div className="flex items-center gap-2 flex-wrap">
          {shiftInfo && (
            <Badge variant="outline" className="text-xs font-semibold text-primary bg-primary/5 border-primary/25 px-3 py-1.5">
              {tr("{shift}-smena · {start}–{end}", { shift: shiftInfo.shiftNumber, start: shiftInfo.startTime, end: shiftInfo.endTime })}
            </Badge>
          )}
          {showBigBreakInView && (
            <button
              type="button"
              onClick={() => setBellModalOpen(true)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-950 dark:text-amber-200 bg-amber-500/10 hover:bg-amber-500/15 px-3 py-1.5 rounded-xl border border-amber-500/25 transition text-left"
            >
              <Utensils className="size-3.5 text-amber-700 dark:text-amber-300 shrink-0" />
              <span>
                <strong>{bigBreak.gradesLabel}:</strong> {bigBreak.afterPeriod}{tr("-soatdan keyin katta tanaffus (")}{bigBreak.start}–{bigBreak.end})
              </span>
            </button>
          )}
          <Badge variant="outline" className="text-xs font-semibold text-muted-foreground bg-muted/60 border-border px-3 py-1.5">{tr("Haftalik darslar:")}{" "}<strong className="ml-1 text-primary font-bold">{tr("{length} ta", { length: entries.length })}</strong>
          </Badge>
        </div>
      </div>

      {/* Premium Weekly Grid Layout */}
      {schedule.isError ? (
        <div className="mt-6"><EmptyState icon={CalendarDays} title={t.common.errorOccurred} description={schedule.error instanceof ApiError ? schedule.error.message : t.common.refreshPage} /></div>
      ) : schedule.isLoading || refs.isLoading ? (
        <div className="mt-6"><LoadingBlock /></div>
      ) : entries.length === 0 ? (
        <div className="mt-6"><EmptyState icon={CalendarDays} title={t.timetable.emptyTimetable} description={canManage ? t.timetable.emptyTimetableAdminHint : t.timetable.emptyTimetableStudentHint} /></div>
      ) : (
        <>
          <div className="timetable-compact mt-6 xl:hidden">
            <div className="no-print grid gap-1 rounded-lg border border-border bg-card p-1.5 shadow-xs" style={{ gridTemplateColumns: `repeat(${daysOfWeek.length}, minmax(0, 1fr))` }}>
              {daysOfWeek.map((day) => {
                const label = t.weekdays[day as keyof typeof t.weekdays] ?? String(day)
                const active = compactDay === day
                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => { setCompactDayPicked(true); setCompactDay(day) }}
                    className={`relative min-w-0 rounded-xl px-1 py-2.5 text-xs font-bold transition ${active ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:bg-muted hover:text-primary"}`}
                    aria-pressed={active}
                  >
                    <span className="sm:hidden">{label.slice(0, 3)}</span>
                    <span className="hidden sm:inline">{label}</span>
                    {day === todayDay && <span className={`absolute right-1.5 top-1.5 size-1.5 rounded-full ${active ? "bg-emerald-300" : "bg-emerald-500"}`} />}
                  </button>
                )
              })}
            </div>

            <div className="mt-3 overflow-hidden rounded-lg border border-border bg-card shadow-xs">
              <div className="flex items-center justify-between border-b border-border bg-muted/60 px-4 py-3">
                <div>
                  <p className="text-sm font-extrabold text-primary">{t.weekdays[compactDay as keyof typeof t.weekdays]}</p>
                  <p className="text-[11px] text-muted-foreground">{tr("{value} ta dars", { value: lessonCountByDay.get(compactDay) ?? 0 })}</p>
                </div>
                {compactDay === todayDay && <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25">{tr("Bugun")}</Badge>}
              </div>
              <div className="divide-y divide-border">
                {visibleDesktopPeriods.filter((period) => canManage || lessonByCell.has(`${compactDay}:${period}`)).map((period) => {
                  const lesson = lessonByCell.get(`${compactDay}:${period}`)
                  // This column is the only place the day view shows a time, so
                  // it must be the lesson's own time whenever one is scheduled.
                  // The bell default is a placeholder for an empty slot.
                  const slot = slotForGrade(activeBellSchedule, period, selectedGrade)
                  const slotTimes = getSlotTimes(activeBellSchedule, period, selectedGrade)
                  const displayPeriod = slot?.shiftNumber === 2 ? slot.shiftPeriodNumber : period
                  const startTime = lesson?.startTime ?? slotTimes.start
                  const endTime = lesson?.endTime ?? slotTimes.end
                  const isBreakAfterThis = showBigBreakInView && period === bigBreak.afterPeriod

                  return (
                    <div key={period} className="divide-y divide-border">
                      <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-3 p-3 sm:grid-cols-[92px_minmax(0,1fr)] sm:p-4">
                        <div className="flex flex-col items-center justify-center rounded-xl bg-muted/60 px-2 py-3 text-center">
                          <span className="text-xs font-extrabold text-primary">{tr("{period}-soat", { period: displayPeriod })}</span>
                          <span className="mt-1 font-mono text-[11px] text-muted-foreground">{startTime}</span>
                          <span className="font-mono text-[11px] text-muted-foreground">{endTime}</span>
                        </div>
                        {lesson ? (
                          <div className="min-w-0 rounded-xl border border-input bg-card p-3 shadow-2xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="subject-text truncate text-sm font-bold" style={{ "--subject-color": lesson.subjectColor } as CSSProperties}>{tr(lesson.subjectName)}</p>
                                <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-muted-foreground">{ownLessons ? <><BookOpen className="size-3.5 shrink-0" />{lesson.className}</> : <><User className="size-3.5 shrink-0" />{lesson.teacherName}{lesson.coTeacherName ? ` · ${lesson.coTeacherName}` : ""}</>}</p>
                                <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><MapPin className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />{lesson.room || tr("Xona belgilanmagan")}</p>
                              </div>
                              {canManage && (
                                <div className="flex shrink-0 gap-1">
                                  <Button variant="ghost" size="icon-sm" onClick={() => edit(lesson)} aria-label={tr("{subjectName} darsini tahrirlash", { subjectName: tr(lesson.subjectName) })}><Pencil className="size-3.5" /></Button>
                                  <Button variant="ghost" size="icon-sm" onClick={() => { if (window.confirm(t.common.confirmDelete)) remove.mutate(lesson.id) }} aria-label={tr("{subjectName} darsini o‘chirish", { subjectName: tr(lesson.subjectName) })}><Trash2 className="size-3.5 text-red-500" /></Button>
                                </div>
                              )}
                            </div>
                          </div>
                        ) : canManage ? (
                          <button
                            type="button"
                            onClick={() => canManage && add(compactDay, period)}
                            disabled={!canManage}
                            className="flex min-h-20 items-center justify-center rounded-xl border border-dashed border-border text-xs font-semibold text-muted-foreground transition enabled:hover:border-primary/40 enabled:hover:bg-muted enabled:hover:text-primary"
                          >
                            <><Plus className="mr-1 size-3.5" />{tr("Dars qo‘shish")}</>
                          </button>
                        ) : null}
                      </div>

                      {/* 🍱 Big Break Card for mobile */}
                      {isBreakAfterThis && (
                        <div className="mx-3 my-2 rounded-xl border border-amber-500/25 bg-amber-50 dark:bg-amber-500/10 p-3 shadow-2xs">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="grid size-7 place-items-center rounded-lg bg-amber-200/80 dark:bg-amber-500/15 text-amber-900 dark:text-amber-200">
                                <Utensils className="size-3.5" />
                              </span>
                              <div>
                                <p className="text-xs font-extrabold text-amber-900 dark:text-amber-100">{tr("Katta tanaffus · {minutes} daqiqa", { minutes: bigBreak.durationMinutes })}</p>
                                <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">{tr("{gradesLabel} (Tushlik vaqti)", { gradesLabel: bigBreak.gradesLabel })}</p>
                              </div>
                            </div>
                            <span className="rounded-md border border-amber-300 dark:border-amber-700 bg-card/90 px-2 py-1 font-mono text-xs font-bold text-amber-900 dark:text-amber-200 shadow-2xs">
                              {bigBreak.start}–{bigBreak.end}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>

          <div className="timetable-desktop mt-6 hidden overflow-x-auto pb-2 xl:block">
          <div className="min-w-[960px] rounded-lg border border-border bg-card shadow-xs overflow-hidden">
            {/* Table Header: school week columns */}
            <div className="grid border-b border-border bg-muted/60 divide-x divide-border" style={{ gridTemplateColumns: `110px repeat(${daysOfWeek.length}, minmax(0, 1fr))` }}>
              <div className="py-3.5 px-3 text-center text-xs font-bold text-primary uppercase tracking-wider flex items-center justify-center gap-1.5">
                <Clock3 className="size-3.5 text-amber-600 dark:text-amber-400" />
                <span>{tr("Vaqt")}</span>
              </div>
              {daysOfWeek.map((day) => {
                const isToday = day === todayDay
                return (
                  <div
                    key={day}
                    className={`py-3.5 px-4 text-center text-xs font-bold uppercase tracking-wider transition-colors ${
                      isToday ? "bg-primary/10 text-primary border-t-2 border-primary" : "text-foreground"
                    }`}
                  >
                    <div className="flex items-center justify-center gap-1.5">
                      <span>{t.weekdays[day as keyof typeof t.weekdays] ?? day}</span>
                      {isToday && (
                        <span className="size-1.5 rounded-full bg-primary" title={tr("Bugun")} />
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* Period Rows */}
            <div className="divide-y divide-border">
              {visibleDesktopPeriods.map((period) => {
                const slot = slotForGrade(activeBellSchedule, period, selectedGrade)
                const slotTimes = getSlotTimes(activeBellSchedule, period, selectedGrade)
                const displayPeriod = slot?.shiftNumber === 2 ? slot.shiftPeriodNumber : period
                const startTime = slotTimes.start
                const endTime = slotTimes.end
                const isBreakAfterThis = showBigBreakInView && period === bigBreak.afterPeriod

                return (
                  <div key={period}>
                    <div className="grid divide-x divide-border items-stretch min-h-[104px]" style={{ gridTemplateColumns: `110px repeat(${daysOfWeek.length}, minmax(0, 1fr))` }}>
                      {/* Left Time Slot Column */}
                      <div className="p-3 bg-muted/40 flex flex-col items-center justify-center text-center">
                        <span className="text-xs font-extrabold text-primary">{tr("{period}-soat", { period: displayPeriod })}</span>
                        <span className="mt-1 text-[11px] font-mono font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded-md border border-border">
                          {startTime}
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground mt-0.5">
                          {endTime}
                        </span>
                      </div>

                      {/* Day Cells */}
                      {daysOfWeek.map((day) => {
                        const lesson = lessonByCell.get(`${day}:${period}`)
                        const isToday = day === todayDay

                        return (
                          <div
                            key={day}
                            className={`group relative p-2.5 transition-colors flex flex-col justify-between ${
                              isToday ? "bg-muted/40" : "bg-card"
                            } hover:bg-muted/60`}
                          >
                            {lesson ? (
                              <div className="h-full flex flex-col justify-between rounded-xl border border-input bg-card p-2.5 shadow-2xs transition-colors hover:border-primary/50 hover:shadow-xs">
                                <div>
                                  <div className="flex items-start justify-between gap-1">
                                    <span
                                      className="subject-text inline-block px-2 py-0.5 rounded-md text-[11px] font-bold tracking-tight truncate max-w-[120px]"
                                      style={{
                                        "--subject-color": lesson.subjectColor,
                                        backgroundColor: `${lesson.subjectColor}15`,
                                        borderLeft: `3px solid ${lesson.subjectColor}`,
                                      } as CSSProperties}
                                    >
                                      {tr(lesson.subjectName)}
                                    </span>

                                    {canManage && (
                                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition">
                                        <button
                                          type="button"
                                          onClick={() => edit(lesson)}
                                          className="p-1 text-muted-foreground hover:text-primary rounded hover:bg-muted transition"
                                          title={t.common.edit}
                                          aria-label={tr("{subjectName} darsini tahrirlash", { subjectName: tr(lesson.subjectName) })}
                                        >
                                          <Pencil className="size-3" />
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => {
                                            if (window.confirm(t.common.confirmDelete)) remove.mutate(lesson.id)
                                          }}
                                          className="p-1 text-muted-foreground hover:text-red-600 rounded hover:bg-red-500/10 transition"
                                          title={t.common.delete}
                                          aria-label={tr("{subjectName} darsini o‘chirish", { subjectName: tr(lesson.subjectName) })}
                                        >
                                          <Trash2 className="size-3" />
                                        </button>
                                      </div>
                                    )}
                                  </div>

                                  <p className="mt-1.5 text-xs font-semibold text-foreground truncate flex items-center gap-1">
                                    {ownLessons ? <BookOpen className="size-3 text-muted-foreground shrink-0" /> : <User className="size-3 text-muted-foreground shrink-0" />}
                                    <span className="truncate">{ownLessons ? lesson.className : `${lesson.teacherName}${lesson.coTeacherName ? ` · ${lesson.coTeacherName}` : ""}`}</span>
                                  </p>
                                </div>

                                <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground pt-1.5 border-t border-border/70">
                                  <span className="font-mono text-muted-foreground font-medium">
                                    {lesson.startTime}–{lesson.endTime}
                                  </span>
                                  <span className="flex items-center gap-0.5 font-medium text-muted-foreground bg-muted/60 px-1.5 py-0.5 rounded border border-border/70">
                                    <MapPin className="size-2.5 text-amber-600 dark:text-amber-400" />
                                    {lesson.room || "—"}
                                  </span>
                                </div>
                              </div>
                            ) : (
                              canManage ? <div className="h-full min-h-[76px] rounded-xl border border-dashed border-border/70 hover:border-primary/40 hover:bg-muted/50 flex items-center justify-center transition group/empty">
                                  <button
                                    type="button"
                                    onClick={() => add(day, period)}
                                    className="opacity-0 group-hover/empty:opacity-100 flex items-center gap-1 text-[11px] font-semibold text-primary px-2 py-1 rounded-md bg-card border border-input shadow-2xs transition"
                                  >
                                    <Plus className="size-3" />{" "}{tr("Dars qo‘shish")}</button>
                              </div> : <div aria-hidden="true" />
                            )}
                          </div>
                        )
                      })}
                    </div>

                    {/* 🍱 Big Break (45 min) Banner Row */}
                    {isBreakAfterThis && (
                      <div
                        className="grid divide-x divide-amber-200/80 dark:divide-amber-400/35 bg-amber-50/70 dark:bg-amber-500/10 border-y-2 border-amber-300/80 dark:border-amber-400/35 py-2.5 px-3 items-center"
                        style={{ gridTemplateColumns: `110px 1fr` }}
                      >
                        <div className="text-center flex flex-col items-center justify-center">
                          <span className="text-[11px] font-extrabold uppercase tracking-wider text-amber-900 dark:text-amber-200 flex items-center gap-1">
                            <Utensils className="size-3 text-amber-700 dark:text-amber-300" />{tr("Tushlik")}</span>
                          <span className="font-mono text-[11px] font-bold text-amber-900 dark:text-amber-200 mt-0.5 bg-amber-200/80 dark:bg-amber-500/15 px-1.5 py-0.5 rounded border border-amber-300/80 dark:border-amber-400/35">
                            {bigBreak.start}–{bigBreak.end}
                          </span>
                        </div>
                        <div className="px-4 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="rounded-full bg-amber-500/20 text-amber-950 dark:text-amber-200 border border-amber-400/50 px-2.5 py-0.5 text-[11px] font-bold">{tr("{minutes} daqiqa", { minutes: bigBreak.durationMinutes })}</span>
                            <span className="text-xs font-extrabold text-amber-950 dark:text-amber-200">{tr("Katta tanaffus va tushlik vaqti")}</span>
                            <span className="text-xs text-amber-800/80 dark:text-amber-200 hidden md:inline">{tr("— {gradesLabel} uchun oshxona va dam olish", { gradesLabel: bigBreak.gradesLabel })}</span>
                          </div>
                          <span className="text-[11px] font-bold text-amber-900/80 dark:text-amber-200 hidden sm:inline">{tr("{afterPeriod}-soatdan keyin", { afterPeriod: bigBreak.afterPeriod })}</span>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        </div>
        </>
      )}

      {/* Edit/Add Lesson Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[92svh] overflow-y-auto bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-primary">{editingId ? t.timetable.dialogTitleEdit : t.timetable.dialogTitleNew}</DialogTitle>
            <DialogDescription>{t.timetable.dialogDesc}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <EntrySelect
              label={t.timetable.selectClass}
              value={form.classId}
              onChange={(classId) => {
                const classItem = refs.data?.classes.find((item) => item.id === classId)
                const currentSlot = refs.data?.timeSlots.find((item) => item.id === form.timeSlotId)
                const allowedPeriods = visiblePeriodsForGrade(activeBellSchedule, classItem?.grade)
                const fallbackPeriod = allowedPeriods[0] ?? 1
                const periodNumber = currentSlot && allowedPeriods.includes(currentSlot.periodNumber) ? currentSlot.periodNumber : fallbackPeriod
                const targetSlot = refs.data?.timeSlots.find((item) => item.periodNumber === periodNumber) ?? currentSlot
                const slotTimes = getSlotTimes(activeBellSchedule, periodNumber, classItem?.grade)
                setForm({
                  ...form,
                  classId,
                  timeSlotId: targetSlot?.id ?? form.timeSlotId,
                  room: classItem?.room ?? form.room,
                  startTime: slotTimes.start,
                  endTime: slotTimes.end,
                })
              }}
              items={refs.data?.classes.filter((item) => item.isActive).map((item) => [item.id, `${tr(item.name)} · ${item.track === "EXACT" ? t.timetable.exactTrack : t.timetable.naturalTrack}`]) ?? []}
            />
            <EntrySelect
              label={t.timetable.selectSubject}
              value={form.subjectId}
              onChange={(subjectId) => {
                const teachers = refs.data?.teachers.filter((teacher) => teacher.subjectIds.includes(subjectId)) ?? []
                const teacherId = teachers.some((teacher) => teacher.id === form.teacherId) ? form.teacherId : (teachers[0]?.id ?? "")
                const coTeacherId = teachers.some((teacher) => teacher.id === form.coTeacherId && teacher.id !== teacherId) ? form.coTeacherId : ""
                setForm({ ...form, subjectId, teacherId, coTeacherId })
              }}
              items={availableSubjects.map((item) => [item.id, tr(item.name)])}
              placeholder={t.common.filter}
            />
            <EntrySelect
              label={t.timetable.selectTeacher}
              value={form.teacherId}
              onChange={(teacherId) => setForm({ ...form, teacherId, coTeacherId: teacherId === form.coTeacherId ? "" : form.coTeacherId })}
              items={availableTeachers.map((item) => [item.id, item.fullName])}
              placeholder={form.subjectId ? tr("Ustozni tanlang") : tr("Avval fanni tanlang")}
              disabled={!form.subjectId}
            />
            <EntrySelect
              label={tr("2-o‘qituvchi (ixtiyoriy)")}
              value={form.coTeacherId || "NONE"}
              onChange={(coTeacherId) => setForm({ ...form, coTeacherId: coTeacherId === "NONE" ? "" : coTeacherId })}
              items={[["NONE", tr("Qo‘shilmagan")], ...availableCoTeachers.map((item) => [item.id, item.fullName])]}
              disabled={!form.subjectId || !form.teacherId}
            />
            <EntrySelect
              label={t.timetable.selectWeekday}
              value={String(form.weekday)}
              onChange={(weekday) => setForm({ ...form, weekday: Number(weekday) })}
              items={daysOfWeek.map((day) => [String(day), t.weekdays[day as keyof typeof t.weekdays] ?? String(day)])}
            />
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="new-subject-name">{t.timetable.addCustomSubject}</Label>
              <div className="flex gap-2">
                <Input
                  id="new-subject-name"
                  value={newSubjectName}
                  onChange={(event) => setNewSubjectName(event.target.value)}
                  placeholder={t.timetable.customSubjectPlaceholder}
                  className="bg-muted"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => quickSubject.mutate()}
                  disabled={quickSubject.isPending || newSubjectName.trim().length < 2 || !form.teacherId}
                >
                  <Plus />{t.timetable.customSubjectButton}
                </Button>
              </div>
            </div>
            <EntrySelect
              label={t.timetable.selectTimeSlot}
              value={form.timeSlotId}
              onChange={(timeSlotId) => {
                const slot = refs.data?.timeSlots.find((item) => item.id === timeSlotId)
                const targetClass = refs.data?.classes.find((item) => item.id === form.classId)
                const periodNumber = slot?.periodNumber ?? 1
                const slotTimes = getSlotTimes(activeBellSchedule, periodNumber, targetClass?.grade)
                setForm({
                  ...form,
                  timeSlotId,
                  startTime: slotTimes.start,
                  endTime: slotTimes.end,
                })
              }}
              items={(refs.data?.timeSlots ?? []).filter((item) => {
                const targetClass = refs.data?.classes.find((c) => c.id === form.classId)
                return visiblePeriodsForGrade(activeBellSchedule, targetClass?.grade).includes(item.periodNumber)
              }).map((item) => {
                const targetClass = refs.data?.classes.find((c) => c.id === form.classId)
                const slotInfo = slotForGrade(activeBellSchedule, item.periodNumber, targetClass?.grade)
                const times = getSlotTimes(activeBellSchedule, item.periodNumber, targetClass?.grade)
                const targetBreak = getBigBreakInfo(activeBellSchedule, targetClass?.grade)
                const isBreakAfter = twoShiftSchool
                  ? slotInfo?.shiftNumber === 1 && item.periodNumber === targetBreak.afterPeriod
                  : item.periodNumber === targetBreak.afterPeriod
                const label = slotInfo?.shiftNumber === 2
                  ? tr("2-smena · {period}-soat", { period: slotInfo.shiftPeriodNumber })
                  : `${item.periodNumber}${t.timetable.lessonPeriod}`
                return [
                  item.id,
                  `${label} · ${times.start}–${times.end}${isBreakAfter ? tr(" ({minutes} min tanaffus)", { minutes: targetBreak.durationMinutes }) : ""}`,
                ]
              })}
            />
            <div className="space-y-2">
              <Label>{t.timetable.roomLabel}</Label>
              <Input value={form.room} onChange={(event) => setForm({ ...form, room: event.target.value })} className="bg-muted" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lesson-start-time">{tr("{value} · avtomatik", { value: tr("Boshlanish vaqti") })}</Label>
              <Input id="lesson-start-time" type="time" value={form.startTime} disabled className="bg-muted font-mono" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="lesson-end-time">{tr("{value} · avtomatik", { value: tr("Tugash vaqti") })}</Label>
              <Input id="lesson-end-time" type="time" value={form.endTime} min={form.startTime} disabled className="bg-muted font-mono" />
              {invalidTimeRange && <p className="text-xs font-medium text-red-600 dark:text-red-300">{tr("Tugash vaqti boshlanish vaqtidan keyin bo‘lishi kerak.")}</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>{t.common.cancel}</Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || quickSubject.isPending || formIncomplete} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {t.common.save}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BellScheduleEditor open={bellModalOpen} onOpenChange={setBellModalOpen} canEdit={canEditBellSchedule} />
    </>
  )
}

function ClassSelector({ value, onChange, exactClasses, naturalClasses, loading, placeholder, exactLabel, naturalLabel }: { value: string; onChange: (value: string) => void; exactClasses: References["classes"]; naturalClasses: References["classes"]; loading: boolean; placeholder: string; exactLabel: string; naturalLabel: string }) {
  return (
    <Select value={value} onValueChange={onChange} disabled={loading || (!exactClasses.length && !naturalClasses.length)}>
      <SelectTrigger className="h-10 w-full bg-muted border-input">
        <SelectValue placeholder={loading ? "…" : placeholder} />
      </SelectTrigger>
      <SelectContent className="bg-card">
        {exactClasses.length > 0 && (
          <SelectGroup>
            <SelectLabel>{exactLabel}</SelectLabel>
            {exactClasses.map((item) => <SelectItem key={item.id} value={item.id}>{tr(item.name)}</SelectItem>)}
          </SelectGroup>
        )}
        {exactClasses.length > 0 && naturalClasses.length > 0 && <SelectSeparator />}
        {naturalClasses.length > 0 && (
          <SelectGroup>
            <SelectLabel>{naturalLabel}</SelectLabel>
            {naturalClasses.map((item) => <SelectItem key={item.id} value={item.id}>{tr(item.name)}</SelectItem>)}
          </SelectGroup>
        )}
      </SelectContent>
    </Select>
  )
}

function EntrySelect({ label, value, onChange, items, placeholder = "—", disabled = false }: { label: string; value: string; onChange: (value: string) => void; items: string[][]; placeholder?: string; disabled?: boolean }) {
  return (
    <div className="space-y-2">
      <Label>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger className="w-full bg-muted border-input">
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent className="bg-card">
          {items.map(([id, text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}
