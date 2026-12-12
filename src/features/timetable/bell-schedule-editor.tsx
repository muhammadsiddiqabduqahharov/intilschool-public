import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Clock3, Save, SunMoon, Utensils } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ApiError, api } from "@/lib/api"
import { DEFAULT_BELL_SCHEDULE, hasBigBreak, hasTwoShifts, withGeneratedSlots, type BellSchedule, type BellScheduleSettings } from "@/lib/bell-schedule"
import { tr } from "../../../shared/text"

function editable(schedule: BellSchedule): BellScheduleSettings {
  return {
    firstLessonStart: schedule.firstLessonStart,
    lessonDurationMinutes: schedule.lessonDurationMinutes,
    periodCount: schedule.periodCount,
    periodDurations: schedule.periodDurations.slice(0, schedule.periodCount),
    regularBreakMinutes: 5,
    bigBreakEnabled: schedule.bigBreakEnabled !== false,
    secondShiftPeriodFrom: schedule.secondShiftPeriodFrom ?? null,
    secondShiftStart: schedule.secondShiftStart ?? null,
    secondShiftGrades: schedule.secondShiftGrades ?? [],
    profiles: schedule.profiles.map(({ slots: _slots, ...profile }) => profile),
  }
}

export function BellScheduleEditor({ open, onOpenChange, canEdit }: { open: boolean; onOpenChange: (open: boolean) => void; canEdit: boolean }) {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: ["bell-schedule"], queryFn: () => api<BellSchedule>("/bell-schedule"), enabled: open })
  const [draft, setDraft] = useState<BellScheduleSettings>(() => editable(DEFAULT_BELL_SCHEDULE))

  useEffect(() => { if (query.data) setDraft(editable(query.data)) }, [query.data])
  const preview = useMemo(() => withGeneratedSlots(draft), [draft])

  const save = useMutation({
    mutationFn: () => api<BellSchedule>("/bell-schedule", { method: "PUT", body: JSON.stringify(draft) }),
    onSuccess: (data) => {
      queryClient.setQueryData(["bell-schedule"], data)
      void queryClient.invalidateQueries({ queryKey: ["timetable"] })
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] })
      void queryClient.invalidateQueries({ queryKey: ["references"] })
      toast.success(tr("Qo‘ng‘iroqlar jadvali saqlandi."))
      onOpenChange(false)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Jadvalni saqlab bo‘lmadi.")),
  })

  function setCommonDuration(value: number) {
    const duration = Math.max(20, Math.min(120, value || 20))
    setDraft((current) => ({ ...current, lessonDurationMinutes: duration, periodDurations: Array(current.periodCount).fill(duration) }))
  }

  function setPeriodCount(value: number) {
    const periodCount = Math.max(2, Math.min(12, value || 2))
    setDraft((current) => ({
      ...current,
      periodCount,
      periodDurations: Array.from({ length: periodCount }, (_, index) => current.periodDurations[index] ?? current.lessonDurationMinutes),
      profiles: current.profiles.map((profile) => ({ ...profile, bigBreakAfter: Math.min(profile.bigBreakAfter, periodCount - 1) })),
    }))
  }

  function updateProfile(index: number, change: Partial<BellScheduleSettings["profiles"][number]>) {
    setDraft((current) => ({ ...current, profiles: current.profiles.map((profile, item) => item === index ? { ...profile, ...change } : profile) }))
  }

  function toggleGrade(index: number, grade: number) {
    const profile = draft.profiles[index]
    const otherIndex = index === 0 ? 1 : 0
    const other = draft.profiles[otherIndex]
    if (profile.grades.includes(grade)) {
      if (profile.grades.length > 1) updateProfile(index, { grades: profile.grades.filter((item) => item !== grade) })
      return
    }
    updateProfile(index, { grades: [...profile.grades, grade].sort((a, b) => a - b) })
    if (other.grades.includes(grade)) updateProfile(otherIndex, { grades: other.grades.filter((item) => item !== grade) })
  }

  function toggleSecondShift(enabled: boolean) {
    setDraft((current) => ({
      ...current,
      secondShiftPeriodFrom: enabled ? Math.min(current.periodCount, Math.max(2, current.secondShiftPeriodFrom ?? 7)) : null,
      secondShiftStart: enabled ? (current.secondShiftStart || "13:15") : null,
      secondShiftGrades: enabled ? (current.secondShiftGrades ?? []) : [],
    }))
  }

  function toggleSecondShiftGrade(grade: number) {
    setDraft((current) => {
      const existing = current.secondShiftGrades ?? []
      const next = existing.includes(grade) ? existing.filter((item) => item !== grade) : [...existing, grade].sort((a, b) => a - b)
      return { ...current, secondShiftGrades: next }
    })
  }

  const twoShiftEnabled = hasTwoShifts(draft)
  const bigBreakEnabled = hasBigBreak(draft)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[94svh] overflow-y-auto bg-card sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-primary"><Clock3 className="size-5 text-amber-600 dark:text-amber-300" />{tr("Qo‘ng‘iroqlar va tanaffuslar")}</DialogTitle>
          <DialogDescription>{tr("Barcha sinflar bir vaqtda boshlaydi. Oddiy tanaffus doim 5 daqiqa; katta tanaffus sinf guruhiga qarab belgilanadi.")}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-4 rounded-lg border border-border bg-muted/30 p-4 sm:grid-cols-4">
          <Field label={tr("Birinchi dars")} htmlFor="bell-first"><Input id="bell-first" type="time" value={draft.firstLessonStart} disabled={!canEdit} onChange={(event) => setDraft({ ...draft, firstLessonStart: event.target.value })} /></Field>
          <Field label={tr("Dars davomiyligi")} htmlFor="bell-duration"><Input id="bell-duration" type="number" min={20} max={120} value={draft.lessonDurationMinutes} disabled={!canEdit} onChange={(event) => setCommonDuration(Number(event.target.value))} /></Field>
          <Field label={tr("Darslar soni")} htmlFor="bell-count"><Input id="bell-count" type="number" min={2} max={12} value={draft.periodCount} disabled={!canEdit} onChange={(event) => setPeriodCount(Number(event.target.value))} /></Field>
          <Field label={tr("Oddiy tanaffus")} htmlFor="bell-break"><Input id="bell-break" value={tr("5 daqiqa")} disabled className="font-semibold" /></Field>
        </div>

        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Utensils className="size-4 text-amber-600 dark:text-amber-300" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold text-foreground">{tr("Katta tanaffus")}</p>
                <p className="text-xs text-muted-foreground">
                  {bigBreakEnabled
                    ? tr("Tanlangan darsdan keyin katta tanaffus qo‘yiladi.")
                    : tr("Katta tanaffus o‘chirilgan — barcha darslar orasida 5 daqiqalik oddiy tanaffus bo‘ladi.")}
                </p>
              </div>
            </div>
            <div className="inline-flex rounded-lg border border-border bg-card p-1" role="group" aria-label={tr("Katta tanaffus")}>
              <Button
                type="button"
                size="sm"
                variant={bigBreakEnabled ? "default" : "ghost"}
                disabled={!canEdit}
                onClick={() => setDraft((current) => ({ ...current, bigBreakEnabled: true }))}
              >
                {tr("Katta tanaffus bor")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={!bigBreakEnabled ? "default" : "ghost"}
                disabled={!canEdit}
                onClick={() => setDraft((current) => ({ ...current, bigBreakEnabled: false }))}
              >
                {tr("Katta tanaffus yo‘q")}
              </Button>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-border bg-muted/20 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <SunMoon className="size-4 text-primary" aria-hidden="true" />
              <div>
                <p className="text-sm font-bold text-foreground">{tr("Ikkinchi smena tartibi")}</p>
                <p className="text-xs text-muted-foreground">{tr("Tanlangan sinflar abetdan keyingi smenada, qolgan sinflar 1-smenada o‘qiydi.")}</p>
              </div>
            </div>
            <Switch checked={twoShiftEnabled} disabled={!canEdit || draft.periodCount < 4} onCheckedChange={toggleSecondShift} aria-label={tr("Ikkinchi smena tartibi")} />
          </div>
          {twoShiftEnabled && (
            <div className="grid gap-4 border-t border-border/60 pt-3 sm:grid-cols-[180px_180px_1fr]">
              <Field label={tr("2-smena boshlanish soati")} htmlFor="second-shift-period">
                <Input id="second-shift-period" type="number" min={2} max={draft.periodCount} value={draft.secondShiftPeriodFrom ?? 7} disabled={!canEdit} onChange={(event) => setDraft({ ...draft, secondShiftPeriodFrom: Math.max(2, Math.min(draft.periodCount, Number(event.target.value) || 2)) })} />
              </Field>
              <Field label={tr("2-smena boshlanish vaqti")} htmlFor="second-shift-start">
                <Input id="second-shift-start" type="time" value={draft.secondShiftStart ?? "13:15"} disabled={!canEdit} onChange={(event) => setDraft({ ...draft, secondShiftStart: event.target.value })} />
              </Field>
              <div className="space-y-1.5">
                <Label>{tr("2-smenada o‘qiydigan sinflar")}</Label>
                <div className="flex flex-wrap gap-1.5">
                  {Array.from({ length: 11 }, (_, item) => item + 1).map((grade) => (
                    <Button key={grade} type="button" size="sm" variant={(draft.secondShiftGrades ?? []).includes(grade) ? "default" : "outline"} disabled={!canEdit} onClick={() => toggleSecondShiftGrade(grade)}>
                      {grade}
                    </Button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div>
          <div className="mb-2 flex items-center justify-between"><h3 className="font-bold text-primary">{tr("Har bir dars davomiyligi")}</h3><Badge variant="outline">{tr("Keyingi vaqtlar avtomatik siljiydi")}</Badge></div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {draft.periodDurations.map((duration, index) => (
              <label key={index} className="rounded-xl border border-border bg-card p-2 text-center text-xs font-semibold">
                {tr("{value}-soat", { value: index + 1 })}
                <Input type="number" min={20} max={120} value={duration} disabled={!canEdit} className="mt-1 h-8 text-center" onChange={(event) => setDraft((current) => ({ ...current, periodDurations: current.periodDurations.map((item, itemIndex) => itemIndex === index ? Number(event.target.value) : item) }))} />
              </label>
            ))}
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          {preview.profiles.map((profile, index) => (
            <section key={profile.key} className={`rounded-lg border p-4 ${profile.key === "JUNIOR" ? "border-amber-500/30 bg-amber-500/5" : "border-primary/30 bg-secondary0/5"}`}>
              <div className="flex items-center justify-between gap-2"><h3 className="font-extrabold text-primary">{tr(profile.name)}</h3><Badge variant="outline">{tr("{value}-sinflar", { value: profile.grades.join(", ") })}</Badge></div>
              <div className="mt-3">
                <Label>{tr("Guruhga kiradigan sinflar")}</Label>
                <div className="mt-2 flex flex-wrap gap-1.5">{Array.from({ length: 11 }, (_, item) => item + 1).map((grade) => <Button key={grade} type="button" size="sm" variant={profile.grades.includes(grade) ? "default" : "outline"} disabled={!canEdit} onClick={() => toggleGrade(index, grade)}>{grade}</Button>)}</div>
              </div>
              {bigBreakEnabled ? (
                <div className="mt-4 grid grid-cols-2 gap-3">
                  <Field label={tr("Nechanchi soatdan keyin")} htmlFor={`break-after-${index}`}><Input id={`break-after-${index}`} type="number" min={1} max={Math.max(1, draft.periodCount - 1)} value={profile.bigBreakAfter} disabled={!canEdit} onChange={(event) => updateProfile(index, { bigBreakAfter: Number(event.target.value) })} /></Field>
                  <Field label={tr("Katta tanaffus (daqiqa)")} htmlFor={`break-minutes-${index}`}><Input id={`break-minutes-${index}`} type="number" min={5} max={180} value={profile.bigBreakMinutes} disabled={!canEdit} onChange={(event) => updateProfile(index, { bigBreakMinutes: Number(event.target.value) })} /></Field>
                </div>
              ) : (
                <p className="mt-4 rounded-lg border border-dashed border-border bg-card/60 px-3 py-2 text-xs text-muted-foreground">
                  {tr("Katta tanaffus yo‘q — darslar orasida 5 daqiqalik oddiy tanaffus qo‘llanadi.")}
                </p>
              )}
              <div className="mt-4 overflow-hidden rounded-xl border border-border bg-card">
                {profile.slots.map((slot, slotIndex) => {
                  const prevSlot = profile.slots[slotIndex - 1]
                  const startsSecondShift = Boolean(twoShiftEnabled && prevSlot && slot.shiftNumber === 2 && prevSlot.shiftNumber === 1)
                  return (
                  <div key={slot.periodNumber}>
                    {startsSecondShift && (
                      <div className="flex items-center justify-between border-b border-primary/20 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary">
                        <span>{tr("2-smena")}</span>
                        <span>{prevSlot.endTime} → {slot.startTime}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between border-b border-border px-3 py-2 text-sm">
                      <span className="font-bold">
                        {slot.shiftNumber === 2 ? tr("2-smena · {value}-soat", { value: slot.shiftPeriodNumber }) : tr("{value}-soat", { value: slot.periodNumber })}
                      </span>
                      <span className="font-mono">{slot.startTime}–{slot.endTime}</span>
                    </div>
                    {slot.isBigBreakAfter && slot.periodNumber < draft.periodCount && <div className="flex items-center justify-between border-b border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-900 dark:text-amber-200"><span className="flex items-center gap-1"><Utensils className="size-3.5" />{tr("Katta tanaffus")}</span><span>{slot.endTime}–{profile.slots[slot.periodNumber]?.startTime} · {tr("{value} daqiqa", { value: slot.breakAfterMinutes })}</span></div>}
                  </div>
                  )
                })}
              </div>
            </section>
          ))}
        </div>

        {query.isError && <p className="text-sm font-semibold text-red-600 dark:text-red-300">{tr("Qo‘ng‘iroqlar sozlamasini yuklab bo‘lmadi.")}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr("Yopish")}</Button>
          {canEdit && <Button onClick={() => save.mutate()} disabled={save.isPending || query.isLoading}><Save />{tr("Saqlash va barcha darslarga qo‘llash")}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label htmlFor={htmlFor}>{label}</Label>{children}</div>
}
