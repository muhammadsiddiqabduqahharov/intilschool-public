import { translateStored } from "@/i18n/runtime"
import { useEffect, useMemo, useRef, useState } from "react"
// O‘CHIRILGAN (ustozlar ligasi kerak emas)
// import { HistoricalTeacherSelect } from "@/components/shared/historical-teacher-select"
import { useSchoolToday } from "@/lib/use-school-today"
import { AlertTriangle, Award, CalendarRange, Download, ImagePlus, Medal, Pencil, Plus, Search, Sparkles, Trash2, Trophy, Undo2, Upload } from "lucide-react"
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useSearchParams } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError, downloadExport } from "@/lib/api"
import { academicYearLabel, academicYearMonths, academicYearStart } from "@/lib/academic-year"
import { formatDateTimeValue, formatDateValue, monthName } from "@/lib/format"
import { prepareImageUpload } from "@/lib/image-upload"
import { useDebouncedValue } from "@/lib/use-debounced-value"
import { roleLabels, type AchievementCenterData, type References, type Role, type XpLedgerEntry } from "@/types"
import { MIN_REASON_LENGTH, XP_SOURCE_LABELS } from "../../shared/skills"

import { tr } from "../../shared/text"
type AchievementUser = { id: string; fullName: string; role: Role; detail: string; classId: string | null; className: string | null; studentCode: string | null }
type AwardMode = "MANUAL" | "PRESET"
type AwardPayload = { userId: string; [key: string]: unknown }
type AwardResult = { id: string; xp: number }

const categoryLabels = {
  CERTIFICATE: tr("Sertifikat"),
  OLYMPIAD: tr("Olimpiada"),
  CHARACTER: tr("Character"),
  ZAKOVAT: tr("Zakovat"),
  TEACHER_CHOICE: tr("Teacher’s Choice"),
  MANUAL: tr("Erkin XP"),
}

// A 4xx answer (other than a timeout) means the server read the request and
// refused it, so nothing was written and a new idempotency key is safe. After a
// timeout or a 5xx the award may well have committed: reusing the same key is
// what stops a retry from granting the XP a second time.
function serverRefusedPayload(error: unknown) {
  return error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 408
}

export function AchievementsPage() {
  const { user } = useAuth()
  const { language } = useTranslation()
  const [searchParams] = useSearchParams()
  const queryClient = useQueryClient()
  // Management may inspect anyone's ledger; admins and coordinators award, edit, revoke and delete XP.
  const canManage = user?.role === "ADMIN" || user?.role === "STAFF" || user?.role === "COORDINATOR"
  const isPrivileged = user?.role === "ADMIN" || user?.role === "COORDINATOR"
  const [year, setYear] = useState(() => academicYearStart().toString())
  const [allYears, setAllYears] = useState(false)
  const [revokeReason, setRevokeReason] = useState("")
  // URL parameters are an admin convenience only. A student or teacher always
  // requests their own result even if somebody shares a URL containing another ID.
  const [selectedUserId, setSelectedUserId] = useState(canManage ? searchParams.get("userId") ?? "" : user?.id ?? "")
  const [userSearch, setUserSearch] = useState("")
  const [roleFilter, setRoleFilter] = useState<Role | "ALL">("ALL")
  const [open, setOpen] = useState(false)
  const [editingItem, setEditingItem] = useState<XpLedgerEntry | null>(null)
  const [revokeId, setRevokeId] = useState<string | null>(null)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [showRevoked, setShowRevoked] = useState(false)
  const [exporting, setExporting] = useState(false)
  // One idempotency key per attempt. It survives a network failure so a retry
  // cannot award the XP twice, and is replaced only when the server has clearly
  // refused the payload, so a corrected form is not rejected as a replay.
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())

  const debouncedUserSearch = useDebouncedValue(userSearch)
  const users = useQuery({
    queryKey: ["achievement-users", debouncedUserSearch],
    queryFn: ({ signal }) => api<{ users: AchievementUser[]; truncated: boolean }>(`/achievements/users?search=${encodeURIComponent(debouncedUserSearch)}`, { signal }),
    enabled: canManage,
    placeholderData: keepPreviousData,
  })
  useEffect(() => {
    if (canManage && !selectedUserId && users.data?.users[0]) setSelectedUserId(users.data.users[0].id)
  }, [canManage, selectedUserId, users.data])
  const query = useQuery({
    queryKey: ["achievements", selectedUserId, allYears ? "ALL" : year],
    queryFn: ({ signal }) => api<AchievementCenterData>(`/achievements?userId=${selectedUserId}&year=${allYears ? "ALL" : year}`, { signal }),
    enabled: Boolean(selectedUserId) && (allYears || /^\d{4}$/.test(year)),
  })
  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references"), enabled: isPrivileged })

  const save = useMutation({
    mutationFn: (payload: AwardPayload) => api<AwardResult>("/league/achievements", { method: "POST", body: JSON.stringify(payload) }),
    onSuccess: (_result, payload) => {
      setSelectedUserId(payload.userId)
      for (const key of ["achievements", "league", "skills", "portfolio"]) void queryClient.invalidateQueries({ queryKey: [key] })
      setOpen(false)
      setRequestId(crypto.randomUUID())
      toast.success(tr("XP foydalanuvchiga qo‘shildi."))
    },
    onError: (error) => {
      if (serverRefusedPayload(error)) setRequestId(crypto.randomUUID())
      toast.error(error instanceof ApiError ? error.message : tr("XP saqlanmadi."))
    },
  })
  const update = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: Record<string, unknown> }) => api<{ message: string }>(`/league/achievements/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
    onSuccess: (result) => {
      for (const key of ["achievements", "league", "skills", "portfolio"]) void queryClient.invalidateQueries({ queryKey: [key] })
      setEditingItem(null)
      toast.success(result.message)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Yutuq saqlanmadi.")),
  })
  const revoke = useMutation({
    mutationFn: (id: string) => api<{ message: string }>(`/league/achievements/${id}/revoke`, { method: "POST", body: JSON.stringify({ reason: revokeReason.trim() }) }),
    onSuccess: (result) => {
      for (const key of ["achievements", "league", "skills", "portfolio"]) void queryClient.invalidateQueries({ queryKey: [key] })
      setRevokeId(null)
      setRevokeReason("")
      toast.success(result.message)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("XP bekor qilinmadi.")),
  })
  const remove = useMutation({
    mutationFn: (id: string) => api<{ message: string }>(`/league/achievements/${id}`, { method: "DELETE" }),
    onSuccess: (result) => {
      for (const key of ["achievements", "league", "skills", "portfolio"]) void queryClient.invalidateQueries({ queryKey: [key] })
      setDeleteId(null)
      toast.success(result.message)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Yutuq o‘chirilmadi.")),
  })

  async function runExport(format: "csv" | "json", allSchool = false) {
    setExporting(true)
    try {
      const params = new URLSearchParams({ format, year: allYears ? "ALL" : year })
      if (!allSchool && selectedUserId) params.set("userId", selectedUserId)
      await downloadExport(`/achievements/export?${params}`, `achievements-export.${format}`)
      toast.success(tr("Yutuqlar ro‘yxati yuklab olindi."))
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : tr("Eksport yuklanmadi."))
    } finally {
      setExporting(false)
    }
  }

  const visibleUsers = useMemo(() => {
    const matches = (users.data?.users ?? []).filter((item) => roleFilter === "ALL" || item.role === roleFilter)
    const selected = users.data?.users.find((item) => item.id === selectedUserId)
    const limited = matches.slice(0, 100)
    return selected && !limited.some((item) => item.id === selected.id) ? [selected, ...limited] : limited
  }, [roleFilter, selectedUserId, users.data?.users])

  const data = query.data
  const validYear = allYears || /^\d{4}$/.test(year)
  const approvedAchievements = data?.achievements.filter((item) => item.status === "APPROVED") ?? []
  const revokedCount = data?.achievements.filter((item) => item.status === "REVOKED" || item.status === "REJECTED").length ?? 0
  const visibleAchievements = useMemo(() => {
    if (!data?.achievements) return []
    if (!isPrivileged) return approvedAchievements
    return showRevoked ? data.achievements : approvedAchievements
  }, [data?.achievements, isPrivileged, showRevoked, approvedAchievements])
  const revoking = data?.achievements.find((item) => item.id === revokeId) ?? null
  const deleting = data?.achievements.find((item) => item.id === deleteId) ?? null
  const monthly = useMemo(() => academicYearMonths(year).map(({ month, monthKey }) => ({
    month,
    ...(data?.monthlyXp.find((item) => item.monthKey === monthKey) ?? { monthKey, xp: 0, achievementCount: 0 }),
  })), [data?.monthlyXp, year])
  const maxXp = Math.max(1, ...monthly.map((item) => item.xp))

  return (
    <>
      <PageHeader
        title={tr("Yutuqlar va XP")}
        description={tr("Har bir XP nima uchun, qayerdan, kim kiritgani va kim tasdiqlagani bilan — barcha yillar bo‘yicha.")}
        action={
          <div className="flex flex-wrap gap-2">
            {(selectedUserId || user?.role === "STUDENT") && validYear && (
              <>
                <Button variant="outline" size="sm" disabled={exporting} onClick={() => void runExport("csv")}><Download />{tr("CSV eksport")}</Button>
                <Button variant="outline" size="sm" disabled={exporting} onClick={() => void runExport("json")}><Download />{tr("JSON")}</Button>
              </>
            )}
            {canManage && validYear && (
              <Button variant="outline" size="sm" disabled={exporting} onClick={() => void runExport("csv", true)}><Download />{tr("Maktab CSV")}</Button>
            )}
            {isPrivileged && <Button asChild variant="outline"><Link to="/operations?tab=choice">{tr("Teacher’s Choice")}</Link></Button>}
            {isPrivileged && (
              <Button onClick={() => { setRequestId(crypto.randomUUID()); setOpen(true) }} disabled={users.isLoading || users.isError} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                <Plus />{tr("Mukofot XP berish")}
              </Button>
            )}
          </div>
        }
      />

      <div className="mt-6 grid gap-3 rounded-lg border border-border bg-card p-4 lg:grid-cols-[minmax(220px,1fr)_220px_144px] lg:items-end shadow-xs">
        {canManage && (
          <>
            <div className="space-y-1.5">
              <Label htmlFor="achievement-user-search" className="text-xs font-semibold text-muted-foreground">{tr("Foydalanuvchini qidirish")}</Label>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input id="achievement-user-search" value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder={tr("Ism, sinf yoki lavozim…")} className="pl-9 bg-muted border-input" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold text-muted-foreground">{tr("Rol bo‘yicha")}</Label>
              <Select value={roleFilter} onValueChange={(value) => setRoleFilter(value as Role | "ALL")}>
                <SelectTrigger className="w-full bg-muted border-input"><SelectValue /></SelectTrigger>
                <SelectContent className="bg-card">
                  <SelectItem value="ALL">{tr("Barcha rollar")}</SelectItem>
                  {(["STUDENT"] as Role[]).map((role) => (
                    <SelectItem key={role} value={role}>{roleLabels[role]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </>
        )}
        <div className="space-y-1.5">
          <Label className="text-xs font-semibold text-muted-foreground">{tr("O‘quv yili boshlanishi")}</Label>
          <Input type="number" min="2020" max="2100" value={year} disabled={allYears} onChange={(event) => setYear(event.target.value.slice(0, 4))} className="bg-muted border-input" />
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
            <input type="checkbox" checked={allYears} onChange={(event) => setAllYears(event.target.checked)} className="size-4 accent-[var(--primary)]" />{tr("Barcha yillar tarixi")}</label>
        </div>
      </div>

      {canManage && (
        <div className="mt-3 rounded-lg border border-border bg-card p-4 shadow-xs">
          <Label className="text-xs font-semibold text-muted-foreground">{tr("Tanlangan foydalanuvchi")}</Label>
          <Select value={selectedUserId} onValueChange={setSelectedUserId} disabled={users.isLoading || users.isError}>
            <SelectTrigger className="mt-1.5 w-full bg-muted border-input">
              <SelectValue placeholder={users.isError ? tr("Ro‘yxat yuklanmadi") : tr("Foydalanuvchini tanlang")} />
            </SelectTrigger>
            <SelectContent className="bg-card">
              {visibleUsers.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.fullName} · {roleLabels[item.role]}{item.detail ? ` · ${item.detail}` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {users.data?.truncated && (
            <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">{tr("Ro‘yxat to‘liq emas. Kerakli odamni topish uchun qidiruvni aniqlashtiring.")}</p>
          )}
        </div>
      )}

      {!validYear ? (
        <div className="mt-5"><EmptyState icon={CalendarRange} title={tr("Hisobot yilini to‘liq kiriting")} description={tr("Yil 4 ta raqamdan iborat bo‘lishi kerak, masalan 2026.")} /></div>
      ) : query.isError ? (
        <div className="mt-5"><EmptyState icon={AlertTriangle} title={tr("XP ma’lumotlari yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Sahifani yangilab qayta urinib ko‘ring.")} /></div>
      ) : query.isLoading || !data ? (
        <div className="mt-5"><LoadingBlock /></div>
      ) : (
        <>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="bg-secondary text-primary font-semibold">{roleLabels[data.user.role]}</Badge>
            {data.user.detail && <Badge variant="outline" className="border-border">{data.user.detail}</Badge>}
            <span className="text-sm font-bold text-foreground">{data.user.fullName}</span>
          </div>

          <section className="mt-4 grid gap-4 sm:grid-cols-3">
            <Metric icon={CalendarRange} label={allYears ? tr("Joriy o‘quv yili XP") : tr("{value} o‘quv yili XP", { value: academicYearLabel(year) })} value={`${data.user.yearlyXp} XP`} tone="indigo" />
            <Metric icon={Trophy} label={tr("Umumiy XP")} value={`${data.user.lifetimeXp} XP`} tone="amber" />
            <Metric icon={Medal} label={tr("Barcha yutuqlar")} value={String(data.user.achievementCount)} tone="emerald" />
          </section>

          {data.yearlyXp.length > 0 && (
            <section className="mt-5" aria-labelledby="yearly-xp-title">
              <h2 id="yearly-xp-title" className="section-title">{tr("O‘quv yillari bo‘yicha XP")}</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {data.yearlyXp.map((item) => (
                  <button
                    key={item.year}
                    type="button"
                    onClick={() => { setAllYears(false); setYear(item.year) }}
                    aria-pressed={!allYears && item.year === year}
                    className={`metric-card p-4 text-left ${!allYears && item.year === year ? "ring-2 ring-primary" : ""}`}
                  >
                    <p className="text-xs font-medium text-muted-foreground">{tr("{value} o‘quv yili", { value: academicYearLabel(item.year) })}</p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-foreground">{item.xp} XP</p>
                    <p className="text-xs text-muted-foreground">{tr("{achievementCount} ta yozuv", { achievementCount: item.achievementCount })}</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Monthly XP Bar Chart */}
          {!allYears && <Card className="mt-5 rounded-lg border border-border bg-card shadow-xs">
            <CardHeader className="py-4 border-b border-border/70">
              <CardTitle className="text-sm font-bold text-primary">{tr("Oylik XP dinamikasi ({value})", { value: academicYearLabel(year) })}</CardTitle>
              <CardDescription className="text-xs">{tr("Har bir ustun shu oyda tasdiqlangan XP va yutuqlar yig‘indisi.")}</CardDescription>
            </CardHeader>
            <CardContent className="pt-6">
              <div className="grid h-52 grid-cols-12 items-end gap-2 px-2">
                {monthly.map((item) => (
                  <div key={item.monthKey} className="flex h-full min-w-0 flex-col items-center justify-end gap-2">
                    <span className="text-[11px] font-bold text-primary">{item.xp || ""}</span>
                    <div
                      className="w-full rounded-t-lg bg-secondary overflow-hidden"
                      style={{ height: `${Math.max(item.xp ? 8 : 4, (item.xp / maxXp) * 140)}px` }}
                    >
                      <div className="h-full w-full rounded-t-lg bg-primary transition-colors duration-300" />
                    </div>
                    <span className="text-[11px] font-semibold capitalize text-muted-foreground">{monthName(item.month, language).slice(0, 3)}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>}

          {/* List of achievements */}
          <Card className="mt-5 rounded-lg border border-border bg-card shadow-xs">
            <CardHeader className="py-4 border-b border-border/70 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <CardTitle className="text-sm font-bold text-foreground">{tr("XP tarixi")}</CardTitle>
                <CardDescription className="text-xs">{tr("{value} {length} ta amaldagi yozuv{value2}", { value: allYears ? tr("Barcha yillarda") : tr("{value} o‘quv yilida", { value: academicYearLabel(year) }), length: approvedAchievements.length, value2: isPrivileged && revokedCount ? tr(" · {revokedCount} ta qaytarib olingan", { revokedCount: revokedCount }) : "" })}</CardDescription>
              </div>
              {isPrivileged && revokedCount > 0 && (
                <label className="flex items-center gap-2 text-xs font-medium text-muted-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showRevoked}
                    onChange={(event) => setShowRevoked(event.target.checked)}
                    className="size-4 rounded border-border accent-primary cursor-pointer"
                  />
                  <span>{tr("Qaytarib olinganlarni ko‘rsatish ({count})", { count: revokedCount })}</span>
                </label>
              )}
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {visibleAchievements.length === 0 ? (
                <EmptyState icon={Award} title={tr("Bu yil XP kiritilmagan")} description={tr("XP berilgach oylik va yillik natijalar avtomatik hisoblanadi.")} />
              ) : (
                visibleAchievements.map((item) => (
                  <LedgerRow
                    key={item.id}
                    item={item}
                    language={language}
                    onEdit={isPrivileged && item.status === "APPROVED" && !item.certificateId && item.source !== "CERTIFICATE" && item.source !== "TEACHER_FROM_STUDENT" ? () => setEditingItem(item) : undefined}
                    onRevoke={isPrivileged && item.status === "APPROVED" && item.source !== "TEACHER_FROM_STUDENT" ? () => { setRevokeReason(""); setRevokeId(item.id) } : undefined}
                    onDelete={isPrivileged && !item.certificateId && item.source !== "CERTIFICATE" && item.source !== "TEACHER_FROM_STUDENT" ? () => setDeleteId(item.id) : undefined}
                  />
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}

      {data && isPrivileged && (open || editingItem) && (
        <AddAchievementDialog
          key={editingItem ? `edit-${editingItem.id}` : requestId}
          requestId={requestId}
          open
          onOpenChange={(next) => { if (!next) { setOpen(false); setEditingItem(null) } }}
          data={data}
          subjects={refs.data?.subjects ?? []}
          classes={refs.data?.classes ?? []}
          users={users.data?.users ?? []}
          selectedUserId={selectedUserId}
          editingItem={editingItem}
          pending={editingItem ? update.isPending : save.isPending}
          onSave={(payload) => editingItem ? update.mutate({ id: editingItem.id, payload }) : save.mutate(payload as AwardPayload)}
        />
      )}

      <Dialog open={Boolean(deleteId)} onOpenChange={(value) => { if (!value) setDeleteId(null) }}>
        <DialogContent className="bg-card sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-foreground">{tr("Yutuq yozuvini o‘chirish")}</DialogTitle>
            <DialogDescription>
              {deleting ? tr("“{title}” (+{xp} XP) yozuvi bazadan butunlay o‘chiriladi (audit jurnalida saqlanadi).", { title: deleting.title, xp: deleting.xp }) : ""}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteId(null)}>{tr("Bekor qilish")}</Button>
            <Button variant="destructive" disabled={remove.isPending} onClick={() => deleteId && remove.mutate(deleteId)}>
              {remove.isPending ? tr("O‘chirilmoqda…") : tr("Ha, o‘chirish")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(revokeId)} onOpenChange={(value) => { if (!value) { setRevokeId(null); setRevokeReason("") } }}>
        <DialogContent className="bg-card sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-foreground">{tr("XP’ni qaytarib olish")}</DialogTitle>
            <DialogDescription>{tr("{value}Yozuv o‘chirilmaydi: kim, qachon va nima uchun qaytarib olgani bilan tarixda qoladi va jami XP’dan ayriladi.{value2}", { value: revoking ? tr("“{title}” — {xp} XP. ", { title: revoking.title, xp: revoking.xp }) : "", value2: revoking?.source === "CERTIFICATE" ? tr(" Bog‘liq sertifikat ham bekor qilinadi.") : "" })}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="revoke-xp-reason" className="text-xs">{tr("Sabab")}{" "}<span className="text-red-500">*</span></Label>
            <Textarea id="revoke-xp-reason" rows={3} maxLength={1000} value={revokeReason} onChange={(event) => setRevokeReason(event.target.value)} placeholder={tr("Masalan: natija bekor qilingani haqida tuman bo‘limi xati")} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRevokeId(null)}>{tr("Yopish")}</Button>
            <Button variant="destructive" disabled={revoke.isPending || revokeReason.trim().length < MIN_REASON_LENGTH} onClick={() => revokeId && revoke.mutate(revokeId)}>
              {revoke.isPending ? tr("Saqlanmoqda…") : tr("XP’ni qaytarib olish")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** One XP row, fully explained: for what, from where, who entered and approved it, and any revocation. */
function LedgerRow({ item, language, onEdit, onRevoke, onDelete }: { item: XpLedgerEntry; language: ReturnType<typeof useTranslation>["language"]; onEdit?: () => void; onRevoke?: () => void; onDelete?: () => void }) {
  const inactive = item.status !== "APPROVED"
  return (
    <div className={`flex gap-4 rounded-xl border border-border p-4 transition hover:bg-muted/60 ${inactive ? "bg-muted/60" : "bg-card"}`}>
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
        <Sparkles className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className={`text-sm font-bold text-foreground ${inactive ? "line-through decoration-1" : ""}`}>{translateStored(item.title)}</p>
          <Badge variant={inactive ? "destructive" : "secondary"} className={inactive ? "" : "bg-secondary text-primary font-bold"}>
            {item.status === "REVOKED" ? tr("{xp} XP qaytarib olingan", { xp: item.xp }) : item.status === "REJECTED" ? tr("Rad etilgan") : tr("+{xp} XP", { xp: item.xp })}
          </Badge>
          <Badge variant="outline" className="border-border text-muted-foreground">{XP_SOURCE_LABELS[item.source] ?? item.source}</Badge>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          {categoryLabels[item.category]} · {tr(item.ruleLabel)}{item.subjectName ? ` · ${tr(item.subjectName)}` : ""} · {formatDateValue(item.achievementDate, language)}
        </p>
        {item.details && <p className="mt-1.5 text-xs leading-5 text-foreground">{translateStored(item.details)}</p>}
        {item.imageUrl && <img src={item.imageUrl} alt={tr("{title} rasmi", { title: translateStored(item.title) })} loading="lazy" className="mt-3 max-h-80 w-full rounded-xl border border-border object-cover" />}
        <dl className="mt-2 grid gap-x-4 gap-y-0.5 text-[11px] text-muted-foreground sm:grid-cols-2">
          <div><dt className="inline">{tr("Kiritgan:")}{" "}</dt><dd className="inline font-medium text-foreground">{item.awardedByName}</dd></div>
          <div><dt className="inline">{tr("Tasdiqlagan:")}{" "}</dt><dd className="inline font-medium text-foreground">{item.approvedByName ?? "—"}</dd></div>
          <div><dt className="inline">{tr("Yozilgan:")}{" "}</dt><dd className="inline">{formatDateTimeValue(item.recordedAt, language)}</dd></div>
          {item.evidenceReference && <div><dt className="inline">{tr("Dalil:")}{" "}</dt><dd className="inline break-all">{item.evidenceReference}</dd></div>}
        </dl>
        {item.status === "REVOKED" && (
          <p className="mt-2 rounded-md border border-destructive/25 bg-destructive/5 px-2.5 py-1.5 text-[11px] text-destructive">{tr("Qaytarib olgan: {value}{value2} — {value3}", { value: item.revokedByName ?? "—", value2: item.revokedAt ? ` · ${formatDateTimeValue(item.revokedAt, language)}` : "", value3: item.revokeReason || tr("sabab ko‘rsatilmagan") })}</p>
        )}
      </div>
      {(onEdit || onRevoke || onDelete) && (
        <div className="flex shrink-0 flex-col gap-1">
          {onEdit && (
            <Button variant="ghost" size="icon-sm" onClick={onEdit} aria-label={tr("Yutuqni tahrirlash")} title={tr("Yutuqni tahrirlash")}>
              <Pencil className="size-4 text-muted-foreground hover:text-primary" />
            </Button>
          )}
          {onRevoke && (
            <Button variant="ghost" size="icon-sm" onClick={onRevoke} aria-label={tr("XP’ni qaytarib olish")} title={tr("XP’ni qaytarib olish")}>
              <Undo2 className="size-4 text-muted-foreground hover:text-destructive" />
            </Button>
          )}
          {onDelete && (
            <Button variant="ghost" size="icon-sm" onClick={onDelete} aria-label={tr("Yutuqni o‘chirish")} title={tr("Yutuqni o‘chirish")}>
              <Trash2 className="size-4 text-muted-foreground hover:text-destructive" />
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function Metric({ icon: Icon, label, value, tone }: { icon: typeof Trophy; label: string; value: string; tone: "indigo" | "amber" | "emerald" }) {
  return (
    <div className="metric-card p-5 flex items-center gap-4">
      <span className={`metric-icon metric-${tone === "emerald" ? "green" : tone}`}>
        <Icon className="size-5" />
      </span>
      <div>
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <p className="mt-1 text-2xl font-bold text-foreground">{value}</p>
      </div>
    </div>
  )
}

function AddAchievementDialog({ requestId, open, onOpenChange, data, subjects, classes, users, selectedUserId, editingItem, pending, onSave }: { requestId: string; open: boolean; onOpenChange: (open: boolean) => void; data: AchievementCenterData; subjects: References["subjects"]; classes: References["classes"]; users: AchievementUser[]; selectedUserId: string; editingItem?: XpLedgerEntry | null; pending: boolean; onSave: (payload: Record<string, unknown>) => void }) {
  const editing = Boolean(editingItem)
  const selectedUser = users.find((item) => item.id === selectedUserId)
  const initialTarget = selectedUser?.role === "STUDENT" ? selectedUser : users.find((item) => item.role === "STUDENT")
  const [targetRole, setTargetRole] = useState<Role>(initialTarget?.role ?? "STUDENT")
  const [classId, setClassId] = useState(initialTarget?.classId ?? classes.find((item) => item.isActive)?.id ?? "")
  const [targetUserId, setTargetUserId] = useState(initialTarget?.id ?? "")
  const [awardMode, setAwardMode] = useState<AwardMode>(editingItem ? (editingItem.source === "ADMIN_REWARD" ? "MANUAL" : "PRESET") : "MANUAL")
  const [rewardKind, setRewardKind] = useState(editingItem?.rewardKind ?? (editingItem?.source === "ADMIN_REWARD" ? "OTHER" : ""))
  const [ruleId, setRuleId] = useState(editingItem?.ruleId ?? "")
  const [xp, setXp] = useState(editingItem ? String(editingItem.xp) : "10")
  const [subjectId, setSubjectId] = useState(editingItem?.subjectId ?? "NONE")
  const [title, setTitle] = useState(editingItem?.title ?? "")
  const [details, setDetails] = useState(editingItem?.details ?? "")
  const today = useSchoolToday()
  const [date, setDate] = useState(editingItem?.achievementDate ?? today)
  const [teacherIds, setTeacherIds] = useState<string[]>([])
  // O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
  // const historical = targetRole === "STUDENT" && subjectId !== "NONE" && date < today
  const historical = false
  const [evidenceReference, setEvidenceReference] = useState(editingItem?.evidenceReference ?? "")
  const [imageUrl, setImageUrl] = useState("")
  const [imageAction, setImageAction] = useState<"keep" | "replace" | "clear">("keep")
  const [imagePreparing, setImagePreparing] = useState(false)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const rule = data.rules.find((item) => item.id === ruleId)
  const targetUsers = users.filter((item) => item.role === targetRole && (targetRole !== "STUDENT" || item.classId === classId))
  const targetUser = users.find((item) => item.id === targetUserId)
  const finalXp = awardMode === "MANUAL" ? Number(xp) : (rule?.xp ?? 0)
  const valid = editing
    ? (title.trim().length >= 2 && details.trim().length >= 3 && date <= today && finalXp >= 1 && finalXp <= 1000 && (awardMode === "MANUAL" ? Boolean(rewardKind && evidenceReference.trim() && details.trim().length >= 10) : Boolean(ruleId)))
    : ((!historical || teacherIds.length > 0) && Boolean(targetUserId) && (targetRole !== "STUDENT" || Boolean(classId)) && title.trim().length >= 2 && details.trim().length >= 3 && date <= today && finalXp >= 1 && finalXp <= 1000 && (awardMode === "MANUAL" ? Boolean(rewardKind && evidenceReference.trim() && details.trim().length >= 10) : Boolean(ruleId)))

  function changeRole(value: string) {
    const nextRole = value as Role
    setTargetRole(nextRole)
    setTeacherIds([])
    if (nextRole === "STUDENT") {
      const nextClassId = classId || classes.find((item) => item.isActive)?.id || ""
      setClassId(nextClassId)
      setTargetUserId(users.find((item) => item.role === "STUDENT" && item.classId === nextClassId)?.id ?? "")
    } else {
      setTargetUserId(users.find((item) => item.role === nextRole)?.id ?? "")
    }
  }

  function changeClass(nextClassId: string) {
    setClassId(nextClassId)
    setTeacherIds([])
    setTargetUserId(users.find((item) => item.role === "STUDENT" && item.classId === nextClassId)?.id ?? "")
  }

  function handleRuleChange(newRuleId: string) {
    setRuleId(newRuleId)
    const selected = data.rules.find((r) => r.id === newRuleId)
    if (selected && (!title || data.rules.some((r) => r.label === title))) {
      setTitle(selected.label)
    }
  }

  async function selectImage(file?: File) {
    if (!file) return
    setImagePreparing(true)
    try {
      setImageUrl(await prepareImageUpload(file, { maxDimension: 1600 }))
      setImageAction("replace")
      toast.success(tr("Yutuq rasmi tayyorlandi."))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Rasm yuklanmadi."))
    } finally {
      setImagePreparing(false)
      if (imageInputRef.current) imageInputRef.current.value = ""
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl bg-card">
        <DialogHeader>
          <DialogTitle className="text-primary">{editing ? tr("Yutuqni tahrirlash") : tr("XP berish")}</DialogTitle>
          <DialogDescription>
            {editing
              ? tr("{value} uchun yutuq ma’lumotlarini yangilang.", { value: data.user.fullName })
              : tr("{value} uchun XP miqdori va berilish sababini kiriting.", { value: targetUser ? `${targetUser.fullName}${targetUser.className ? ` · ${targetUser.className}` : ""}` : tr("Avval foydalanuvchini tanlang") })}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {!editing && (
            <div className="rounded-xl border border-border bg-muted/60 p-4 sm:col-span-2">
              <p className="mb-3 text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">{tr("XP kimga beriladi?")}</p>
              <div className="grid gap-4 sm:grid-cols-2">
                <FieldSelect label={tr("Foydalanuvchi turi")} value={targetRole} onChange={changeRole} items={(["STUDENT"] as Role[]).map((role) => [role, roleLabels[role]])} />
                {targetRole === "STUDENT" && <FieldSelect label={tr("Sinf")} value={classId} onChange={changeClass} items={classes.filter((item) => item.isActive).map((item) => [item.id, `${tr(item.name)} · ${item.track === "EXACT" ? tr("Aniq fanlar") : tr("Tabiiy fanlar")}`])} />}
                <div className={targetRole === "STUDENT" ? "sm:col-span-2" : ""}>
                  <FieldSelect label={targetRole === "STUDENT" ? tr("O‘quvchi") : roleLabels[targetRole]} value={targetUserId} onChange={(value) => { setTargetUserId(value); setTeacherIds([]) }} items={targetUsers.map((item) => [item.id, `${item.fullName}${item.studentCode ? ` · ${item.studentCode}` : ""}${item.detail && targetRole !== "STUDENT" ? ` · ${item.detail}` : ""}`])} />
                </div>
              </div>
            </div>
          )}
          <div className={awardMode === "PRESET" ? "sm:col-span-2" : ""}>
            <FieldSelect label={tr("Mukofot turi")} value={awardMode} onChange={(value) => setAwardMode(value as AwardMode)} items={[["PRESET", tr("Tayyor yutuq qoidasi")], ["MANUAL", tr("Erkin XP miqdori")]]} />
          </div>
          {awardMode === "MANUAL" ? (
            <div className="space-y-1.5">
              <Label htmlFor="manual-xp" className="text-xs">{tr("XP miqdori")}</Label>
              <Input id="manual-xp" type="number" min="1" max="1000" value={xp} onChange={(event) => setXp(event.target.value)} className="bg-muted" />
            </div>
          ) : (
            <RuleSelect label={tr("XP qoidasi")} value={ruleId} onChange={handleRuleChange} rules={data.rules} />
          )}
          {awardMode === "MANUAL" && <div className="space-y-2 sm:col-span-2">
            <FieldSelect label={tr("Mukofot sababi")} value={rewardKind} onChange={setRewardKind} items={[["PROJECT", tr("Loyiha")], ["SERVICE", tr("Maktabga yordam")], ["COMPETITION", tr("Musobaqadagi faollik")], ["OTHER", tr("Boshqa aniq faoliyat")]]} />
            <p className="text-xs text-muted-foreground">{tr("Sertifikat uchun XP faqat Sertifikatlar bo‘limida beriladi. Bu yerda aniq tadbir yoki bajarilgan ishni ko‘rsating.")}</p>
          </div>}
          <div className="space-y-2">
            <FieldSelect label={tr("Fan (ixtiyoriy)")} value={subjectId} onChange={(value) => { setSubjectId(value); setTeacherIds([]) }} items={[["NONE", tr("Fan tanlanmagan")], ...subjects.filter((item) => item.isActive).map((item) => [item.id, tr(item.name)])]} />
            {/* O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
            {targetRole === "STUDENT" && subjectId !== "NONE" && !historical && (
              <p className="text-xs leading-5 text-emerald-700 dark:text-emerald-300">{tr("Shu sinfga tanlangan fandan biriktirilgan barcha faol ustozlarga ham bir xil XP avtomatik beriladi.")}</p>
            )}
            */}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="award-date" className="text-xs">{tr("Sana")}</Label>
            <Input id="award-date" type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} className="bg-muted" />
          </div>
          {/* O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
          {historical && <HistoricalTeacherSelect value={teacherIds} onChange={setTeacherIds} />}
          */}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="award-title" className="text-xs">{tr("Nima uchun?")}{" "}<span className="text-red-500">*</span></Label>
            <Input id="award-title" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder={rule?.label ?? tr("Masalan: Maktab tadbiridagi faolligi uchun")} className="bg-muted" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="award-details" className="text-xs">{tr("Batafsil izoh")}{" "}<span className="text-red-500">*</span></Label>
            <Textarea id="award-details" value={details} maxLength={1000} onChange={(event) => setDetails(event.target.value)} placeholder={tr("Erishilgan natijani yozing…")} className="bg-muted" />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="evidence-reference" className="text-xs">{awardMode === "MANUAL" ? tr("Tadbir yoki ishning yagona raqami (majburiy)") : tr("Dalil / Hujjat havolasi (ixtiyoriy)")}</Label>
            <Input id="evidence-reference" value={evidenceReference} maxLength={500} onChange={(event) => setEvidenceReference(event.target.value)} placeholder={tr("Masalan: loyiha-2026-10-13-01")} className="bg-muted" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label className="text-xs">{tr("Yutuq rasmi (ixtiyoriy)")}</Label>
            <input ref={imageInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => void selectImage(event.target.files?.[0])} />
            {imageUrl ? (
              <div className="overflow-hidden rounded-xl border border-input bg-muted/60">
                <img src={imageUrl} alt={tr("Yutuq rasmi ko‘rinishi")} className="max-h-72 w-full object-cover" />
                <div className="flex items-center justify-between gap-3 p-3">
                  <span className="flex items-center gap-2 text-xs font-medium text-emerald-700 dark:text-emerald-300"><ImagePlus className="size-4" />{tr("Rasm qo‘shildi")}</span>
                  <Button type="button" variant="ghost" size="sm" onClick={() => { setImageUrl(""); setImageAction(editing ? "clear" : "keep") }}><Trash2 className="size-4" />{tr("Olib tashlash")}</Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Button type="button" variant="outline" disabled={imagePreparing} onClick={() => imageInputRef.current?.click()} className="w-full border-dashed bg-muted/60 py-6">
                  <Upload className="size-4" />{imagePreparing ? tr("Rasm tayyorlanmoqda…") : editing && editingItem?.imageUrl && imageAction === "keep" ? tr("Yangi rasm bilan almashtirish") : tr("Kompyuterdan rasm tanlash")}
                </Button>
                {editing && editingItem?.imageUrl && imageAction === "keep" && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setImageAction("clear")} className="text-destructive">
                    <Trash2 className="size-4" />{tr("Mavjud rasmni olib tashlash")}
                  </Button>
                )}
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">{tr("JPG, PNG yoki WebP · maksimal 10 MB. Rasm avtomatik siqiladi.")}</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr("Bekor qilish")}</Button>
          <Button
            disabled={pending || imagePreparing || !valid}
            onClick={() => onSave(editing ? {
              awardMode,
              rewardKind: awardMode === "MANUAL" ? rewardKind : undefined,
              ruleId: awardMode === "PRESET" ? ruleId : null,
              xp: awardMode === "MANUAL" ? finalXp : null,
              subjectId: subjectId === "NONE" ? null : subjectId,
              title,
              details,
              achievementDate: date,
              evidenceReference: evidenceReference.trim() || null,
              ...(imageAction !== "keep" ? { imageUrl: imageAction === "clear" ? "" : imageUrl } : {}),
            } : {
              requestId,
              userId: targetUserId,
              teacherIds: historical ? teacherIds : undefined,
              awardMode,
              rewardKind: awardMode === "MANUAL" ? rewardKind : undefined,
              ruleId: awardMode === "PRESET" ? ruleId : null,
              xp: awardMode === "MANUAL" ? finalXp : null,
              subjectId: subjectId === "NONE" ? null : subjectId,
              title,
              details,
              achievementDate: date,
              evidenceReference: evidenceReference.trim() || null,
              imageUrl,
            })}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
          >
            {pending ? tr("Saqlanmoqda…") : editing ? tr("O‘zgarishlarni saqlash") : tr("+{value} XP berish", { value: finalXp || 0 })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function FieldSelect({ label, value, onChange, items }: { label: string; value: string; onChange: (value: string) => void; items: string[][] }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full bg-muted border-input"><SelectValue placeholder={tr("Tanlang")} /></SelectTrigger>
        <SelectContent className="bg-card">{items.map(([id, text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  )
}

function RuleSelect({
  label,
  value,
  onChange,
  rules,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  rules: AchievementCenterData["rules"]
}) {
  const groups = useMemo(() => {
    const map = new Map<string, typeof rules>()
    const order = ["CERTIFICATE", "OLYMPIAD", "ZAKOVAT", "CHARACTER"]
    for (const rule of rules) {
      const cat = rule.category || "OTHER"
      if (!map.has(cat)) map.set(cat, [])
      map.get(cat)!.push(rule)
    }
    return Array.from(map.entries()).sort(([a], [b]) => {
      const ia = order.indexOf(a)
      const ib = order.indexOf(b)
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib)
    })
  }, [rules])

  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label className="text-xs">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full bg-muted border-input">
          <SelectValue placeholder={tr("XP qoidasini tanlang")} />
        </SelectTrigger>
        <SelectContent className="bg-card max-h-80">
          {groups.map(([category, items]) => (
            <SelectGroup key={category}>
              <SelectLabel className="font-bold text-[11px] uppercase tracking-wider text-primary py-1 px-2">
                {category === "CERTIFICATE" ? tr("Milliy va xalqaro sertifikatlar") : (categoryLabels[category as keyof typeof categoryLabels] ?? category)}
              </SelectLabel>
              {items.map((item) => (
                <SelectItem key={item.id} value={item.id} className="py-2 cursor-pointer">
                  <div className="flex items-center justify-between w-full gap-3">
                    <span className="font-medium text-foreground">{tr(item.label)}</span>
                    <Badge variant="secondary" className="font-bold text-xs shrink-0 bg-secondary text-primary">
                      +{item.xp} XP
                    </Badge>
                  </div>
                </SelectItem>
              ))}
            </SelectGroup>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

