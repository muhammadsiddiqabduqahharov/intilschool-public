import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, ChevronsUpDown, Crown, HeartHandshake, Pencil, Plus, School, ShieldCheck, Trash2, UserPlus, UsersRound, X } from "lucide-react"
import { toast } from "sonner"

import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError } from "@/lib/api"
import { monthName } from "@/lib/format"
import { useSchoolToday } from "@/lib/use-school-today"
import type { ConductData, ConductNominee } from "@/types"
import { CONDUCT_CLASS_LIMIT, CONDUCT_REASON_MAX, CONDUCT_SCHOOL_LIMIT } from "../../shared/conduct-policy"

import { tr } from "../../shared/text"
type PeriodType = "MONTHLY" | "YEARLY"
type Student = ConductData["students"][number] & { className: string }
type Draft = { studentId: string; reason: string }
type EditTarget = { scope: "CLASS" | "SCHOOL"; classId: string | null; title: string; nominees: ConductNominee[] }

const placeStyles = [
  "bg-amber-500/15 text-amber-800 ring-amber-500/30 dark:text-amber-300",
  "bg-slate-400/15 text-slate-700 ring-slate-400/30 dark:text-slate-300",
  "bg-orange-700/15 text-orange-800 ring-orange-700/25 dark:text-orange-300",
  "bg-primary/10 text-primary ring-primary/20",
  "bg-primary/10 text-primary ring-primary/20",
]

const ALL = "ALL"

export function ConductPage() {
  const today = useSchoolToday()
  const { language } = useTranslation()
  const queryClient = useQueryClient()
  const currentMonth = today.slice(0, 7)
  const currentAcademicYear = String(Number(today.slice(5, 7)) >= 9 ? Number(today.slice(0, 4)) : Number(today.slice(0, 4)) - 1)
  const [periodType, setPeriodType] = useState<PeriodType>("MONTHLY")
  const [month, setMonth] = useState(currentMonth)
  const [academicYear, setAcademicYear] = useState(currentAcademicYear)
  const [classFilter, setClassFilter] = useState(ALL)
  const [onlyMine, setOnlyMine] = useState(false)
  const [editing, setEditing] = useState<EditTarget | null>(null)
  const periodKey = periodType === "MONTHLY" ? month : academicYear
  const validPeriod = periodType === "MONTHLY" ? /^\d{4}-\d{2}$/.test(month) : /^\d{4}$/.test(academicYear)

  const query = useQuery({
    queryKey: ["conduct", periodKey],
    queryFn: () => api<ConductData>(`/conduct?period=${periodKey}`),
    enabled: validPeriod,
  })
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["conduct"] })
  const save = useMutation({
    mutationFn: (payload: { scope: "CLASS" | "SCHOOL"; classId: string | null; nominees: Draft[] }) =>
      api<{ message: string }>("/conduct/nominations", { method: "PUT", body: JSON.stringify({ periodKey, ...payload }) }),
    onSuccess: (result) => { void invalidate(); setEditing(null); toast.success(result.message) },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Nominatsiya saqlanmadi.")),
  })

  const data = query.data
  const classNames = useMemo(() => new Map((data?.classes ?? []).map((item) => [item.id, item.name])), [data?.classes])
  const students: Student[] = useMemo(() => (data?.students ?? []).map((student) => ({ ...student, className: classNames.get(student.classId) ?? "" })), [data?.students, classNames])
  const editable = new Set(data?.permissions.editableClassIds ?? [])
  const canEditSomeClasses = editable.size > 0
  const canEditAllClasses = Boolean(data && data.classes.length > 0 && data.classes.every((item) => editable.has(item.id)))
  const visibleClasses = (data?.classes ?? [])
    .filter((item) => classFilter === ALL || item.id === classFilter)
    .filter((item) => !onlyMine || editable.has(item.id))
  const filledClasses = (data?.classes ?? []).filter((item) => item.nominees.length > 0).length
  const periodLabel = periodType === "MONTHLY" ? `${monthName(Number(month.slice(5, 7)), language)} ${month.slice(0, 4)}` : tr("{academicYear}–{value} o‘quv yili", { academicYear: academicYear, value: Number(academicYear) + 1 })
  const yearOptions = Array.from({ length: 6 }, (_, index) => String(Number(currentAcademicYear) - index))

  // Class winners are the natural shortlist for the school TOP-5.
  const classWinners = (data?.classes ?? []).flatMap((item) => item.nominees.filter((nominee) => nominee.place === 1))

  return (
    <>
      <PageHeader
        title={tr("Eng odobli o‘quvchilar")}
        description={tr("Har bir sinfdan eng odobli 3 nafar va maktab bo‘yicha eng odobli 5 nafar o‘quvchi. Tanlovni administrator tayinlagan mas’ul shaxslar o‘tkazadi.")}
      />

      <div className="mt-6 flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-bold text-foreground">{tr("Nominatsiya davri")}</p>
          <p className="mt-1 text-[11px] text-muted-foreground">{tr("Har oy yoki butun o‘quv yili uchun alohida ro‘yxat saqlanadi.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-border bg-muted p-1" role="tablist" aria-label={tr("Davr turi")}>
            {(["MONTHLY", "YEARLY"] as const).map((type) => (
              <button key={type} type="button" role="tab" aria-selected={periodType === type} onClick={() => setPeriodType(type)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${periodType === type ? "bg-card text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"}`}>
                {type === "MONTHLY" ? tr("Oylik") : tr("O‘quv yili")}
              </button>
            ))}
          </div>
          {periodType === "MONTHLY" ? (
            <Input aria-label={tr("Oy")} type="month" max={currentMonth} value={month} onChange={(event) => event.target.value && setMonth(event.target.value)} className="w-40 border-input bg-muted" />
          ) : (
            <Select value={academicYear} onValueChange={setAcademicYear}>
              <SelectTrigger aria-label={tr("O‘quv yili")} className="w-40 border-input bg-muted"><SelectValue /></SelectTrigger>
              <SelectContent className="bg-card">{yearOptions.map((year) => <SelectItem key={year} value={year}>{year}–{Number(year) + 1}</SelectItem>)}</SelectContent>
            </Select>
          )}
        </div>
      </div>

      {query.isLoading ? <div className="mt-5"><LoadingBlock /></div> : query.isError || !data ? (
        <div className="mt-5"><EmptyState icon={HeartHandshake} title={tr("Nominatsiya yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Qayta urinib ko‘ring.")} /></div>
      ) : <>
        <SchoolBoard
          nominees={data.school}
          periodLabel={periodLabel}
          canEdit={data.permissions.canNominateSchool}
          onEdit={() => setEditing({ scope: "SCHOOL", classId: null, title: tr("Maktab bo‘yicha TOP-{CONDUCT_SCHOOL_LIMIT} · {periodLabel}", { CONDUCT_SCHOOL_LIMIT: CONDUCT_SCHOOL_LIMIT, periodLabel: periodLabel }), nominees: data.school })}
        />

        <section className="mt-8">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-lg font-extrabold text-foreground"><School className="size-5 text-primary" />{tr("Sinflar bo‘yicha — har sinfdan")}{" "}{CONDUCT_CLASS_LIMIT} nafar</h2>
              <p className="mt-1 text-xs text-muted-foreground">{tr("{periodLabel}: {filledClasses} / {length} sinf ro‘yxatini e’lon qildi.", { periodLabel: periodLabel, filledClasses: filledClasses, length: data.classes.length })}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {canEditSomeClasses && !canEditAllClasses && (
                <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <Switch checked={onlyMine} onCheckedChange={setOnlyMine} />{tr("Faqat mening sinflarim")}</label>
              )}
              <Select value={classFilter} onValueChange={setClassFilter}>
                <SelectTrigger aria-label={tr("Sinf")} className="w-40 border-input bg-card"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card">
                  <SelectItem value={ALL}>{tr("Barcha sinflar")}</SelectItem>
                  {data.classes.map((item) => <SelectItem key={item.id} value={item.id}>{tr(item.name)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          {visibleClasses.length === 0 ? (
            <div className="mt-4"><EmptyState icon={School} title={tr("Sinf topilmadi")} description={tr("Filtrni o‘zgartirib ko‘ring.")} /></div>
          ) : (
            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {visibleClasses.map((item) => (
                <ClassBoard
                  key={item.id}
                  name={tr(item.name)}
                  homeroomName={item.homeroomName}
                  nominees={item.nominees}
                  canEdit={editable.has(item.id)}
                  onEdit={() => setEditing({ scope: "CLASS", classId: item.id, title: tr("{name} sinfi · {periodLabel}", { name: item.name, periodLabel: periodLabel }), nominees: item.nominees })}
                />
              ))}
            </div>
          )}
        </section>

        {(data.permissions.canManage || data.nominators.length > 0) && <NominatorsCard data={data} />}

        {!data.permissions.canNominateSchool && !canEditSomeClasses && (
          <div className="mt-5 flex items-start gap-3 rounded-lg border border-border bg-card p-4 text-xs text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-300" />
            <p>{tr("O‘quvchilarni nominatsiyaga faqat administrator tayinlagan mas’ul shaxslar belgilaydi: sinf uchun tayinlanganlar o‘z sinfining 3 nafarini, butun maktab uchun tayinlanganlar esa maktab TOP-5 ni tanlaydi.")}</p>
          </div>
        )}
      </>}

      {editing && data && (
        <NominationDialog
          key={`${editing.scope}:${editing.classId}:${periodKey}`}
          target={editing}
          limit={editing.scope === "CLASS" ? CONDUCT_CLASS_LIMIT : CONDUCT_SCHOOL_LIMIT}
          students={editing.scope === "CLASS" ? students.filter((student) => student.classId === editing.classId) : students}
          suggestions={editing.scope === "SCHOOL" ? classWinners : []}
          pending={save.isPending}
          onClose={() => setEditing(null)}
          onSave={(nominees) => save.mutate({ scope: editing.scope, classId: editing.classId, nominees })}
        />
      )}
    </>
  )
}

function PlaceBadge({ place, large = false }: { place: number; large?: boolean }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-full font-extrabold ring-1 ${placeStyles[place - 1] ?? placeStyles[4]} ${large ? "size-10 text-sm" : "size-8 text-xs"}`}>
      {place}
    </span>
  )
}

function SchoolBoard({ nominees, periodLabel, canEdit, onEdit }: { nominees: ConductNominee[]; periodLabel: string; canEdit: boolean; onEdit: () => void }) {
  return (
    <section className="relative mt-5 overflow-hidden rounded-lg border border-primary/30 bg-secondary p-5">
      <div className="pointer-events-none absolute -right-12 -top-12 size-40 rounded-full bg-white/50 dark:bg-white/5" />
      <div className="relative flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-card text-primary shadow-sm dark:text-primary"><Crown className="size-6" /></span>
          <div>
            <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-primary dark:text-primary">{tr("Maktab bo‘yicha TOP-{CONDUCT_SCHOOL_LIMIT}", { CONDUCT_SCHOOL_LIMIT: CONDUCT_SCHOOL_LIMIT })}</p>
            <h2 className="mt-1 text-xl font-extrabold text-foreground">{tr("Maktabning eng odobli o‘quvchilari")}</h2>
            <p className="mt-1 text-xs text-muted-foreground">{periodLabel}</p>
          </div>
        </div>
        {canEdit && <Button onClick={onEdit} className="bg-primary text-primary-foreground hover:bg-primary/90">{nominees.length ? <Pencil /> : <Plus />}{nominees.length ? tr("Tahrirlash") : tr("TOP-5 ni belgilash")}</Button>}
      </div>
      {nominees.length === 0 ? (
        <p className="relative mt-5 rounded-xl border border-dashed border-border bg-card/70 p-4 text-center text-xs text-muted-foreground">{tr("Bu davr uchun maktab TOP-{CONDUCT_SCHOOL_LIMIT} hali e’lon qilinmagan.", { CONDUCT_SCHOOL_LIMIT: CONDUCT_SCHOOL_LIMIT })}</p>
      ) : (
        <ol className="relative mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {nominees.map((nominee) => (
            <li key={nominee.id} className={`flex flex-col gap-2 rounded-xl border border-border bg-card p-4 shadow-xs ${nominee.place === 1 ? "ring-2 ring-amber-500/30" : ""}`}>
              <div className="flex items-center gap-3">
                <PlaceBadge place={nominee.place} large={nominee.place === 1} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-foreground" title={nominee.fullName}>{nominee.fullName}</p>
                  {nominee.className && <p className="text-[11px] font-semibold text-muted-foreground">{tr("{className} sinf", { className: nominee.className })}</p>}
                </div>
              </div>
              {nominee.reason && <p className="text-xs leading-5 text-muted-foreground">{nominee.reason}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

function ClassBoard({ name, homeroomName, nominees, canEdit, onEdit }: { name: string; homeroomName: string | null; nominees: ConductNominee[]; canEdit: boolean; onEdit: () => void }) {
  const slots = Array.from({ length: CONDUCT_CLASS_LIMIT }, (_, index) => nominees.find((nominee) => nominee.place === index + 1) ?? null)
  const author = nominees[0]?.nominatedByName
  return (
    <Card className="gap-0 overflow-hidden rounded-lg border-border bg-card py-0 shadow-xs">
      <CardHeader className="flex flex-row items-start justify-between gap-3 border-b border-border/70 py-4">
        <div className="min-w-0">
          <CardTitle className="text-base text-foreground">{tr("{className} sinf", { className: name })}</CardTitle>
          <CardDescription className="truncate text-[11px]">{homeroomName ? tr("Sinf rahbari: {homeroomName}", { homeroomName: homeroomName }) : tr("Sinf rahbari biriktirilmagan")}</CardDescription>
        </div>
        {canEdit && (
          <Button size="sm" variant={nominees.length ? "outline" : "default"} onClick={onEdit} className={nominees.length ? "" : "bg-primary text-primary-foreground hover:bg-primary/90"}>
            {nominees.length ? <Pencil /> : <Plus />}{nominees.length ? tr("Tahrirlash") : tr("Belgilash")}
          </Button>
        )}
      </CardHeader>
      <CardContent className="p-0">
        <ol className="divide-y divide-border">
          {slots.map((nominee, index) => (
            <li key={index} className="flex items-start gap-3 px-4 py-3">
              <PlaceBadge place={index + 1} />
              {nominee ? (
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground" title={nominee.fullName}>{nominee.fullName}</p>
                  {nominee.reason && <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground" title={nominee.reason}>{nominee.reason}</p>}
                </div>
              ) : <p className="self-center text-xs text-muted-foreground">{tr("Hali tanlanmagan")}</p>}
            </li>
          ))}
        </ol>
        {author && <p className="border-t border-border/70 px-4 py-2 text-[10px] text-muted-foreground">{tr("Belgilagan: {author}", { author: author })}</p>}
      </CardContent>
    </Card>
  )
}

function StudentPicker({ value, students, taken, onChange, placeholder }: { value: string; students: Student[]; taken: Set<string>; onChange: (id: string) => void; placeholder: string }) {
  const [open, setOpen] = useState(false)
  const selected = students.find((student) => student.id === value)
  const grouped = useMemo(() => {
    const groups = new Map<string, Student[]>()
    for (const student of students) groups.set(student.className, [...(groups.get(student.className) ?? []), student])
    return [...groups.entries()]
  }, [students])
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" role="combobox" aria-expanded={open} className="w-full justify-between border-input bg-muted font-normal">
          <span className={`truncate ${selected ? "text-foreground" : "text-muted-foreground"}`}>{selected ? `${selected.fullName}${grouped.length > 1 ? ` · ${selected.className}` : ""}` : placeholder}</span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
        <Command>
          <CommandInput placeholder={tr("Ism yoki sinf bo‘yicha qidirish…")} />
          <CommandList className="max-h-72">
            <CommandEmpty>{tr("O‘quvchi topilmadi.")}</CommandEmpty>
            {grouped.map(([className, items]) => (
              <CommandGroup key={className} heading={grouped.length > 1 ? tr("{className} sinf", { className }) : undefined}>
                {items.map((student) => (
                  <CommandItem
                    key={student.id}
                    value={`${student.fullName} ${student.className} ${student.id}`}
                    disabled={taken.has(student.id) && student.id !== value}
                    onSelect={() => { onChange(student.id); setOpen(false) }}
                  >
                    <span className="flex-1 truncate">{student.fullName}</span>
                    {student.id === value && <Check className="size-4" />}
                    {taken.has(student.id) && student.id !== value && <span className="text-[10px] text-muted-foreground">tanlangan</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}

function NominationDialog({ target, limit, students, suggestions, pending, onClose, onSave }: {
  target: EditTarget
  limit: number
  students: Student[]
  suggestions: ConductNominee[]
  pending: boolean
  onClose: () => void
  onSave: (nominees: Draft[]) => void
}) {
  const [drafts, setDrafts] = useState<Draft[]>(() => Array.from({ length: limit }, (_, index) => {
    const existing = target.nominees.find((nominee) => nominee.place === index + 1)
    return { studentId: existing?.studentId ?? "", reason: existing?.reason ?? "" }
  }))
  const taken = new Set(drafts.map((draft) => draft.studentId).filter(Boolean))
  const known = new Set(students.map((student) => student.id))
  const openSuggestions = suggestions.filter((nominee) => known.has(nominee.studentId) && !taken.has(nominee.studentId))
  const chosen = drafts.filter((draft) => draft.studentId)
  // Places are consecutive: an empty slot between two students would be ambiguous.
  const gap = drafts.findIndex((draft) => !draft.studentId) >= 0 && drafts.slice(drafts.findIndex((draft) => !draft.studentId)).some((draft) => draft.studentId)

  const update = (index: number, patch: Partial<Draft>) => setDrafts((current) => current.map((draft, position) => position === index ? { ...draft, ...patch } : draft))
  function addSuggestion(studentId: string) {
    const index = drafts.findIndex((draft) => !draft.studentId)
    if (index >= 0) update(index, { studentId })
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto bg-card sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-primary"><HeartHandshake className="size-5" />{target.title}</DialogTitle>
          <DialogDescription>{tr("O‘quvchilarni o‘rin tartibida belgilang (ko‘pi bilan {limit} nafar). Qisqa izoh — nima uchun aynan shu o‘quvchi tanlangani — ixtiyoriy, lekin tavsiya etiladi.", { limit: limit })}</DialogDescription>
        </DialogHeader>

        {students.length === 0 ? (
          <EmptyState icon={UsersRound} title={tr("Faol o‘quvchi yo‘q")} description={tr("Bu sinfda faol o‘quvchi topilmadi.")} />
        ) : <>
          {openSuggestions.length > 0 && (
            <div className="rounded-xl border border-border bg-muted/50 p-3">
              <p className="text-[11px] font-bold text-muted-foreground">{tr("Sinflarda 1-o‘rin olganlar — bosib qo‘shing:")}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {openSuggestions.map((nominee) => (
                  <button key={nominee.studentId} type="button" onClick={() => addSuggestion(nominee.studentId)} disabled={chosen.length >= limit}
                    className="rounded-full border border-border bg-card px-3 py-1 text-xs font-semibold text-foreground transition hover:border-primary hover:text-primary disabled:opacity-50">
                    + {nominee.fullName}{nominee.className ? ` · ${nominee.className}` : ""}
                  </button>
                ))}
              </div>
            </div>
          )}
          <ol className="space-y-3">
            {drafts.map((draft, index) => (
              <li key={index} className="rounded-xl border border-border p-3">
                <div className="flex items-center gap-3">
                  <PlaceBadge place={index + 1} />
                  <div className="min-w-0 flex-1">
                    <Label className="sr-only">{tr("{value}-o‘rin", { value: index + 1 })}</Label>
                    <StudentPicker value={draft.studentId} students={students} taken={taken} placeholder={tr("{value}-o‘rin uchun o‘quvchi", { value: index + 1 })} onChange={(studentId) => update(index, { studentId })} />
                  </div>
                  {draft.studentId && (
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={tr("{value}-o‘rinni bo‘shatish", { value: index + 1 })} onClick={() => update(index, { studentId: "", reason: "" })}><X className="size-4" /></Button>
                  )}
                </div>
                {draft.studentId && (
                  <Textarea
                    value={draft.reason}
                    maxLength={CONDUCT_REASON_MAX}
                    onChange={(event) => update(index, { reason: event.target.value })}
                    placeholder={tr("Masalan: kattalarga hurmatli, sinfdoshlariga doim yordam beradi…")}
                    className="mt-2 min-h-16 border-input bg-muted text-sm"
                  />
                )}
              </li>
            ))}
          </ol>
          {gap && <p role="alert" className="text-xs font-semibold text-destructive">{tr("O‘rinlar ketma-ket bo‘lishi kerak: bo‘sh o‘rindan keyin o‘quvchi qoldirmang.")}</p>}
        </>}

        <DialogFooter className="gap-2 sm:justify-between">
          {target.nominees.length > 0 ? (
            <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={pending}
              onClick={() => { if (window.confirm(tr("Bu davr uchun ro‘yxatni butunlay tozalaysizmi?"))) onSave([]) }}>
              <Trash2 />{tr("Ro‘yxatni tozalash")}</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={onClose}>{tr("Bekor qilish")}</Button>
            <Button type="button" disabled={pending || gap || chosen.length === 0} onClick={() => onSave(chosen.map((draft) => ({ studentId: draft.studentId, reason: draft.reason.trim() })))} className="bg-primary text-primary-foreground hover:bg-primary/90">
              {pending ? tr("Saqlanmoqda…") : tr("E’lon qilish")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const SCHOOL_SCOPE = "SCHOOL"

function NominatorsCard({ data }: { data: ConductData }) {
  const queryClient = useQueryClient()
  const [userId, setUserId] = useState("")
  const [scope, setScope] = useState(SCHOOL_SCOPE)
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["conduct"] })
  const onError = (error: unknown) => toast.error(error instanceof ApiError ? error.message : tr("Amal bajarilmadi."))
  const grant = useMutation({
    mutationFn: () => api<{ message: string }>("/conduct/nominators", { method: "POST", body: JSON.stringify({ userId, classId: scope === SCHOOL_SCOPE ? null : scope }) }),
    onSuccess: (result) => { void invalidate(); setUserId(""); toast.success(result.message) },
    onError,
  })
  const homeroom = useMutation({
    mutationFn: () => api<{ message: string }>("/conduct/nominators/homeroom", { method: "POST" }),
    onSuccess: (result) => { void invalidate(); toast.success(result.message) },
    onError,
  })
  const revoke = useMutation({
    mutationFn: (id: string) => api<{ message: string }>(`/conduct/nominators/${id}`, { method: "DELETE" }),
    onSuccess: (result) => { void invalidate(); toast.success(result.message) },
    onError,
  })

  const candidate = data.candidates.find((item) => item.id === userId)
  function chooseUser(id: string) {
    setUserId(id)
    // A homeroom teacher is usually appointed for their own class.
    const own = data.candidates.find((item) => item.id === id)?.homeroomClassIds[0]
    if (own) setScope(own)
  }
  const schoolWide = data.nominators.filter((item) => item.classId === null)
  const perClass = data.nominators.filter((item) => item.classId !== null)
  const roleLabel = (role: string) => role === "STAFF" ? tr("Ma’muriyat") : tr("O‘qituvchi")

  const row = (item: ConductData["nominators"][number]) => (
    <li key={item.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold text-foreground">{item.fullName}</p>
        <p className="text-[11px] text-muted-foreground">{roleLabel(item.role)}{item.className ? tr(" · {className} sinf", { className: item.className }) : ""}</p>
      </div>
      {data.permissions.canManage && (
        <Button variant="ghost" size="icon-sm" aria-label={tr("{fullName} huquqini olib tashlash", { fullName: item.fullName })} disabled={revoke.isPending}
          onClick={() => { if (window.confirm(tr("{fullName}{value} huquqini olib tashlaysizmi?", { fullName: item.fullName, value: item.className ? ` (${item.className})` : " (butun maktab)" }))) revoke.mutate(item.id) }}>
          <Trash2 className="size-4 text-muted-foreground" />
        </Button>
      )}
    </li>
  )

  return (
    <Card className="mt-8 gap-0 overflow-hidden rounded-lg border-border bg-card py-0 shadow-xs">
      <CardHeader className="border-b border-border/70 py-4">
        <CardTitle className="flex items-center gap-2 text-base text-foreground"><ShieldCheck className="size-5 text-emerald-700 dark:text-emerald-300" />{tr("Mas’ul shaxslar")}</CardTitle>
        <CardDescription>
          {data.permissions.canManage
            ? tr("Kim nominatsiya belgilashini tanlang. Sinf uchun tayinlangan shaxs faqat o‘sha sinfning 3 nafarini, butun maktab uchun tayinlangan shaxs esa barcha sinflarni va maktab TOP-5 ni belgilaydi.")
            : tr("Nominatsiyani belgilash huquqi berilgan xodimlar. Tayinlashni administrator boshqaradi.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {data.permissions.canManage && (
          <div className="grid gap-3 border-b border-border/70 bg-muted/40 p-4 md:grid-cols-[1fr_12rem_auto] md:items-end">
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Xodim")}</Label>
              <Select value={userId} onValueChange={chooseUser}>
                <SelectTrigger className="w-full border-input bg-card"><SelectValue placeholder={tr("O‘qituvchi yoki ma’muriyat xodimi")} /></SelectTrigger>
                <SelectContent className="max-h-80 bg-card">
                  {data.candidates.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {item.fullName} · {item.position || roleLabel(item.role)}{item.homeroomClassIds.length ? tr(" · sinf rahbari ({value})", { value: item.homeroomClassIds.map((id) => data.classes.find((c) => c.id === id)?.name).filter(Boolean).join(", ") }) : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">{tr("Qamrovi")}</Label>
              <Select value={scope} onValueChange={setScope}>
                <SelectTrigger className="w-full border-input bg-card"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-80 bg-card">
                  <SelectItem value={SCHOOL_SCOPE}>{tr("Butun maktab")}</SelectItem>
                  {data.classes.map((item) => <SelectItem key={item.id} value={item.id}>{tr("{className} sinf", { className: tr(item.name) })}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <Button disabled={!candidate || grant.isPending} onClick={() => grant.mutate()} className="bg-primary text-primary-foreground hover:bg-primary/90"><UserPlus />{tr("Tayinlash")}</Button>
            <div className="flex flex-wrap items-center gap-2 md:col-span-3">
              <Button variant="outline" size="sm" disabled={homeroom.isPending} onClick={() => homeroom.mutate()}><UsersRound />{tr("Barcha sinf rahbarlarini o‘z sinfiga tayinlash")}</Button>
              <span className="text-[11px] text-muted-foreground">{tr("Sinf rahbari biriktirilgan har bir sinf uchun bir bosishda.")}</span>
            </div>
          </div>
        )}
        {data.nominators.length === 0 ? (
          <p className="p-4 text-center text-xs text-muted-foreground">{tr("Hali hech kim tayinlanmagan. Hozircha nominatsiyani faqat administrator belgilay oladi.")}</p>
        ) : (
          <div className="grid md:grid-cols-2 md:divide-x md:divide-border">
            <div>
              <p className="flex items-center gap-2 px-4 pt-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-muted-foreground">{tr("Butun maktab")}{" "}<Badge variant="outline">{schoolWide.length}</Badge></p>
              {schoolWide.length ? <ul className="divide-y divide-border">{schoolWide.map(row)}</ul> : <p className="px-4 py-3 text-xs text-muted-foreground">{tr("Tayinlanmagan — maktab TOP-5 ni administrator belgilaydi.")}</p>}
            </div>
            <div>
              <p className="flex items-center gap-2 px-4 pt-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-muted-foreground">{tr("Sinflar bo‘yicha")}{" "}<Badge variant="outline">{perClass.length}</Badge></p>
              {perClass.length ? <ul className="divide-y divide-border">{perClass.map(row)}</ul> : <p className="px-4 py-3 text-xs text-muted-foreground">{tr("Sinf bo‘yicha tayinlov yo‘q.")}</p>}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
