import { translateStored } from "@/i18n/runtime"
import { isStrongPassword, passwordRequirement } from "../../shared/password-policy"
import { useEffect, useMemo, useState } from "react"
import { Award, BookOpenCheck, Download, ExternalLink, FileText, Flag, GraduationCap, KeyRound, LockKeyhole, Medal, Pencil, Sparkles, Trophy } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useSearchParams } from "react-router-dom"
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError, downloadExport } from "@/lib/api"
import { formatDateValue, formatMonthKey } from "@/lib/format"
import type { PortfolioData, References, User, UserStatus } from "@/types"
import type { Certificate } from "@/features/skills/api"
import { CertificateCards, CertificateImageDialog, IssuedOnDialog } from "@/features/skills/certificates-panel"
import { academicYearLabel, academicYearOfMonth } from "@/lib/academic-year"
import { XP_SOURCE_LABELS } from "../../shared/skills"

import { tr } from "../../shared/text"
const categoryLabels = { CERTIFICATE: tr("Sertifikat"), OLYMPIAD: tr("Olimpiada"), CHARACTER: tr("Character"), ZAKOVAT: tr("Zakovat"), TEACHER_CHOICE: tr("Teacher’s Choice"), MANUAL: tr("Erkin XP") }
type StudentAccountForm = { username: string; fullName: string; status: UserStatus; classId: string; studentCode: string; phone: string; email: string; password: string }
type PortfolioStudent = { studentId: string; fullName: string; studentCode: string; classId: string; className: string }
const emptyAccountForm: StudentAccountForm = { username: "", fullName: "", status: "ACTIVE", classId: "", studentCode: "", phone: "", email: "", password: "" }

export function PortfolioPage() {
  const { user } = useAuth()
  const { t, language } = useTranslation()
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const studentId = user?.role === "STUDENT" ? user.id : params.get("studentId") ?? ""
  const [classFilter, setClassFilter] = useState("")
  const [bio, setBio] = useState("")
  const [futureGoal, setFutureGoal] = useState("")
  const [publicProfileEnabled, setPublic] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [accountForm, setAccountForm] = useState<StudentAccountForm>(emptyAccountForm)
  const canEditPortfolio = user?.role === "ADMIN" || user?.role === "COORDINATOR"
  const canEditAccount = user?.role === "ADMIN"
  const [exporting, setExporting] = useState(false)
  const studentPicker = useQuery({ queryKey: ["portfolio-students"], queryFn: () => api<{ students: PortfolioStudent[] }>("/portfolio/students"), enabled: user?.role !== "STUDENT" })
  const portfolio = useQuery({ queryKey: ["portfolio", studentId], queryFn: () => api<PortfolioData>(`/portfolio?studentId=${studentId}`), enabled: Boolean(studentId) })
  const references = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references"), enabled: canEditAccount })
  const account = useQuery({ queryKey: ["user", studentId], queryFn: () => api<{ user: User }>(`/users/${studentId}`), enabled: canEditAccount && Boolean(studentId) })

  async function runExport(format: "csv" | "json") {
    if (!studentId) return
    setExporting(true)
    try {
      await downloadExport(`/portfolio/export?studentId=${studentId}&format=${format}`, `portfolio-export.${format}`)
      toast.success(tr("Portfolio yuklab olindi."))
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : tr("Eksport yuklanmadi."))
    } finally {
      setExporting(false)
    }
  }

  useEffect(() => {
    if (portfolio.data) {
      setBio(portfolio.data.student.bio)
      setFutureGoal(portfolio.data.student.futureGoal)
      setPublic(portfolio.data.student.publicProfileEnabled)
    }
  }, [portfolio.data])

  useEffect(() => {
    if (!studentId || classFilter || !studentPicker.data?.students.length) return
    setClassFilter(studentPicker.data.students.find((row) => row.studentId === studentId)?.className ?? "")
  }, [classFilter, studentPicker.data?.students, studentId])

  const save = useMutation({
    mutationFn: () => api("/portfolio", { method: "PATCH", body: JSON.stringify({ ...(canEditPortfolio ? { studentId } : {}), bio, futureGoal, publicProfileEnabled }) }),
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["portfolio"] }); toast.success(t.common.saved) },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : t.common.errorOccurred),
  })
  const saveAccount = useMutation({
    mutationFn: () => api(`/users/${studentId}`, {
      method: "PATCH",
      body: JSON.stringify({
        username: accountForm.username,
        fullName: accountForm.fullName,
        role: "STUDENT",
        status: accountForm.status,
        classId: accountForm.classId,
        studentCode: accountForm.studentCode,
        position: null,
        phone: accountForm.phone,
        email: accountForm.email,
        subjectIds: [],
        ...(accountForm.password ? { password: accountForm.password } : {}),
      }),
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["user", studentId] })
      void queryClient.invalidateQueries({ queryKey: ["portfolio", studentId] })
      void queryClient.invalidateQueries({ queryKey: ["league"] })
      void queryClient.invalidateQueries({ queryKey: ["portfolio-students"] })
      void queryClient.invalidateQueries({ queryKey: ["users"] })
      setAccountOpen(false)
      toast.success(accountForm.password ? tr("O‘quvchi ma’lumotlari va yangi paroli saqlandi.") : tr("O‘quvchi ma’lumotlari saqlandi."))
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("O‘quvchi ma’lumotlari saqlanmadi.")),
  })

  function editAccount() {
    if (!account.data?.user) return
    const selectedUser = account.data.user
    setAccountForm({ username: selectedUser.username, fullName: selectedUser.fullName, status: selectedUser.status, classId: selectedUser.classId ?? "", studentCode: selectedUser.studentCode ?? "", phone: selectedUser.phone, email: selectedUser.email, password: "" })
    setAccountOpen(true)
  }

  if (!user) return null
  const classes = [...new Set((studentPicker.data?.students ?? []).map((row) => row.className))].sort((left, right) => left.localeCompare(right, "uz", { numeric: true }))
  const students = (studentPicker.data?.students ?? []).filter((row) => row.className === classFilter)
  const passwordIsValid = !accountForm.password || isStrongPassword(accountForm.password)
  const accountInvalid = accountForm.fullName.trim().length < 3 || !/^[a-zA-Z0-9._-]{3,50}$/.test(accountForm.username.trim()) || !accountForm.classId || accountForm.studentCode.trim().length < 2 || !passwordIsValid

  return (
    <>
      <PageHeader
        title={t.portfolio.title}
        description={t.portfolio.description}
        action={portfolio.data ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" disabled={exporting} onClick={() => void runExport("csv")}><Download />{tr("CSV eksport")}</Button>
            <Button variant="outline" size="sm" disabled={exporting} onClick={() => void runExport("json")}><Download />{tr("JSON")}</Button>
          </div>
        ) : undefined}
      />
      {user.role !== "STUDENT" && (
        <div className="mt-6 grid gap-4 rounded-xl border border-border bg-card p-4 shadow-sm sm:grid-cols-2">
          <div>
            <Label className="mb-2 block">{tr("1. Sinfni tanlang")}</Label>
            <Select value={classFilter} onValueChange={(value) => { setClassFilter(value); setParams({}) }} disabled={studentPicker.isLoading || studentPicker.isError}>
              <SelectTrigger className="w-full"><SelectValue placeholder={studentPicker.isError ? tr("Sinflar yuklanmadi") : tr("Sinfni tanlang")} /></SelectTrigger>
              <SelectContent>{classes.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div>
            <Label className="mb-2 block">{tr("2. O‘quvchini tanlang")}</Label>
            <Select value={students.some((row) => row.studentId === studentId) ? studentId : ""} onValueChange={(value) => setParams({ studentId: value })} disabled={!classFilter || studentPicker.isLoading || studentPicker.isError}>
              <SelectTrigger className="w-full"><SelectValue placeholder={classFilter ? tr("O‘quvchini tanlang") : tr("Avval sinfni tanlang")} /></SelectTrigger>
              <SelectContent>{students.map((row) => <SelectItem key={row.studentId} value={row.studentId}>{row.fullName} · {row.studentCode}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {studentPicker.isError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm sm:col-span-2">
              <span>{tr("Sinflar va o‘quvchilar yuklanmadi. Internet yoki baza ulanishini tekshiring.")}</span>
              <Button size="sm" variant="outline" onClick={() => void studentPicker.refetch()}>{tr("Qayta urinish")}</Button>
            </div>
          )}
        </div>
      )}
      {!studentId ? (
        <div className="mt-5"><EmptyState icon={GraduationCap} title={tr("O‘quvchini tanlang")} description={tr("Portfolio ko‘rish uchun yuqoridagi ro‘yxatdan o‘quvchini tanlang.")} /></div>
      ) : portfolio.isLoading ? (
        <div className="mt-5"><LoadingBlock /></div>
      ) : portfolio.data ? (
        <PortfolioContent data={portfolio.data} language={language} editable={canEditPortfolio} canEditAccount={canEditAccount} accountLoading={account.isLoading} onEditAccount={editAccount} bio={bio} setBio={setBio} futureGoal={futureGoal} setFutureGoal={setFutureGoal} publicProfileEnabled={publicProfileEnabled} setPublic={setPublic} pending={save.isPending} onSave={() => save.mutate()} />
      ) : (
        <div className="mt-5"><EmptyState icon={LockKeyhole} title={tr("Portfolio ochilmadi")} description={tr("O‘quvchi mavjudligini va ruxsatingizni tekshiring.")} /></div>
      )}
      <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>{tr("O‘quvchi ma’lumotlarini tahrirlash")}</DialogTitle><DialogDescription>{tr("Profil, login, sinf va aloqa ma’lumotlarini shu yerdan boshqaring.")}</DialogDescription></DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <AccountField label={tr("F.I.Sh.")} value={accountForm.fullName} onChange={(fullName) => setAccountForm({ ...accountForm, fullName })} />
            <AccountField label={tr("Login")} value={accountForm.username} onChange={(username) => setAccountForm({ ...accountForm, username })} />
            <div className="space-y-2"><Label>{tr("Sinf")}</Label><Select value={accountForm.classId} onValueChange={(classId) => setAccountForm({ ...accountForm, classId })}><SelectTrigger className="w-full"><SelectValue placeholder={tr("Sinfni tanlang")} /></SelectTrigger><SelectContent>{references.data?.classes.filter((item) => item.isActive).map((item) => <SelectItem key={item.id} value={item.id}>{tr(item.name)} · {item.track === "EXACT" ? tr("Aniq fanlar") : tr("Tabiiy fanlar")}</SelectItem>)}</SelectContent></Select></div>
            <AccountField label={tr("O‘quvchi kodi")} value={accountForm.studentCode} onChange={(studentCode) => setAccountForm({ ...accountForm, studentCode })} />
            <AccountField label={tr("Telefon")} value={accountForm.phone} onChange={(phone) => setAccountForm({ ...accountForm, phone })} />
            <AccountField label={tr("Email (ixtiyoriy)")} type="email" value={accountForm.email} onChange={(email) => setAccountForm({ ...accountForm, email })} />
            <div className="flex items-end sm:col-span-2"><label className="flex h-10 w-full items-center justify-between rounded-lg border px-3 text-sm"><span>{tr("Akkaunt faol")}</span><Switch checked={accountForm.status === "ACTIVE"} onCheckedChange={(checked) => setAccountForm({ ...accountForm, status: checked ? "ACTIVE" : "INACTIVE" })} /></label></div>
            <div className="space-y-2 sm:col-span-2"><Label className="flex items-center gap-2"><KeyRound className="size-4" />{tr("Yangi vaqtinchalik parol")}</Label><Input type="password" value={accountForm.password} onChange={(event) => setAccountForm({ ...accountForm, password: event.target.value })} placeholder={tr("O‘zgartirmaslik uchun bo‘sh qoldiring")} />{accountForm.password && !passwordIsValid && <p className="text-xs text-destructive">{passwordRequirement}</p>}<p className="text-xs text-muted-foreground">{tr("Yangi parol berilsa, o‘quvchi keyingi kirishda uni almashtiradi.")}</p></div>
          </div>
          <DialogFooter><Button variant="outline" onClick={() => setAccountOpen(false)}>{tr("Bekor qilish")}</Button><Button disabled={saveAccount.isPending || accountInvalid} onClick={() => saveAccount.mutate()}>{saveAccount.isPending ? tr("Saqlanmoqda…") : tr("Ma’lumotlarni saqlash")}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function PortfolioContent({ data, language, editable, canEditAccount, accountLoading, onEditAccount, bio, setBio, futureGoal, setFutureGoal, publicProfileEnabled, setPublic, pending, onSave }: { data: PortfolioData; language: "uz" | "ru" | "en" | "kaa"; editable: boolean; canEditAccount: boolean; accountLoading: boolean; onEditAccount: () => void; bio: string; setBio: (value: string) => void; futureGoal: string; setFutureGoal: (value: string) => void; publicProfileEnabled: boolean; setPublic: (value: boolean) => void; pending: boolean; onSave: () => void }) {
  // Certificate-category XP given before the certificate register existed stays listed with its record.
  const legacyCertificates = data.achievements.filter((item) => item.category === "CERTIFICATE" && item.source !== "CERTIFICATE")
  const [viewingCertificate, setViewingCertificate] = useState<Certificate | null>(null)
  const [editingCertificateDate, setEditingCertificateDate] = useState<Certificate | null>(null)
  const superAdmin = useAuth().user?.isSuperAdmin === true
  // The archive keeps every year; newest year first, each with its XP total.
  const years = useMemo(() => {
    const groups = new Map<number, PortfolioData["achievements"]>()
    for (const item of data.achievements) {
      const year = academicYearOfMonth(item.monthKey)
      groups.set(year, [...(groups.get(year) ?? []), item])
    }
    return [...groups.entries()].sort(([left], [right]) => right - left)
      .map(([year, items]) => ({ year, items, xp: items.reduce((sum, item) => sum + item.xp, 0) }))
  }, [data.achievements])

  return (
    <>
      <section className="mt-5 overflow-hidden rounded-lg border border-primary/30 bg-gov-navy p-6 text-white shadow-md sm:p-8">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-center">
          <div className="flex items-center gap-4">
            <span className="grid size-16 shrink-0 place-items-center rounded-lg bg-primary text-xl font-bold shadow-lg ring-2 ring-primary/30">
              {data.student.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("")}
            </span>
            <div>
              <Badge className="border-white/15 bg-white/10 text-white hover:bg-white/15">
                {data.student.className} · {data.student.track === "EXACT" ? tr("Aniq fanlar") : tr("Tabiiy fanlar")}
              </Badge>
              <h2 className="mt-3 text-2xl font-semibold text-white">{data.student.fullName}</h2>
              <p className="mt-1 text-sm text-white/70">{data.student.studentCode}</p>
              {canEditAccount && <Button variant="outline" size="sm" className="mt-4 border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white" disabled={accountLoading} onClick={onEditAccount}><Pencil />{accountLoading ? tr("Yuklanmoqda…") : tr("Ma’lumotlarni tahrirlash")}</Button>}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-white/10 bg-white/5 px-5 py-4">
              <p className="text-3xl font-semibold tabular-nums text-white">{data.student.totalXp}</p>
              <p className="mt-1 text-xs text-white/70">{tr("Jami XP")}</p>
            </div>
            <div className="rounded-xl border border-white/10 bg-white/5 px-5 py-4">
              <p className="text-3xl font-semibold text-amber-300">{data.student.achievementCount}</p>
              <p className="mt-1 text-xs text-white/70">{tr("Yutuq")}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label={tr("Portfolio yutuqlari statistikasi")}>
        <StatCard label={tr("1-o‘rin")} value={data.stats.firstPlaceCount} tone="amber" />
        <StatCard label={tr("2-o‘rin")} value={data.stats.secondPlaceCount} tone="blue" />
        <StatCard label={tr("3-o‘rin")} value={data.stats.thirdPlaceCount} tone="amber" />
        <StatCard label={tr("Fan g‘olibi")} value={data.stats.subjectWinnerCount} tone="indigo" />
        <StatCard label={tr("Sertifikat")} value={data.stats.certificateCount} tone="green" />
      </section>

      <section className="mt-5 grid gap-5 xl:grid-cols-[.7fr_1.3fr]">
        <div className="space-y-5">
          <Card className="border border-border bg-card shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Sparkles className="size-5 text-primary" />{tr("Men haqimda")}</CardTitle>
            </CardHeader>
            <CardContent>
              {editable ? (
                <Textarea value={bio} onChange={(event) => setBio(event.target.value)} placeholder={tr("Qiziqishlaringiz va kuchli tomonlaringiz…")} />
              ) : (
                <p className="text-sm leading-6 text-muted-foreground">{data.student.bio || tr("Hali ma’lumot kiritilmagan.")}</p>
              )}
            </CardContent>
          </Card>

          <Card className="border border-border bg-card shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Flag className="size-5 text-primary" />{tr("Kelajak maqsadim")}</CardTitle>
            </CardHeader>
            <CardContent>
              {editable ? (
                <Textarea value={futureGoal} onChange={(event) => setFutureGoal(event.target.value)} placeholder={tr("Kelajakdagi maqsadingiz…")} />
              ) : (
                <p className="text-sm leading-6 text-muted-foreground">{data.student.futureGoal || tr("Hali maqsad kiritilmagan.")}</p>
              )}
            </CardContent>
          </Card>

          {editable && (
            <Card className="border border-border bg-card shadow-sm">
              <CardContent className="flex items-center justify-between gap-4 p-5">
                <div>
                  <p className="font-medium">{tr("Ommaviy profil")}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{tr("Keyingi bosqichdagi public leaderboard uchun tayyor sozlama")}</p>
                </div>
                <Switch checked={publicProfileEnabled} onCheckedChange={setPublic} />
              </CardContent>
              <div className="px-5 pb-5">
                <Button className="w-full" disabled={pending} onClick={onSave}>
                  {pending ? tr("Saqlanmoqda…") : tr("Portfolio ma’lumotlarini saqlash")}
                </Button>
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card className="border border-border bg-card shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><BookOpenCheck className="size-5 text-primary" />{tr("Fan g‘olibliklari")}</CardTitle>
              <CardDescription>{tr("Nominatsiya nomi, fan va berilgan oy bilan doimiy tarix")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.subjectWins.length === 0 ? (
                <EmptyState icon={Trophy} title={tr("Fan g‘olibligi hali yo‘q")} description={tr("Oy fani g‘olibi tanlanganda nominatsiya shu yerda saqlanadi.")} />
              ) : data.subjectWins.map((win) => (
                <div key={`${win.monthKey}-${win.subjectId}`} className="rounded-xl border border-border bg-card p-4 transition hover:bg-muted/30">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="mt-1 size-3 shrink-0 rounded-full" style={{ backgroundColor: win.subjectColor }} />
                      <div>
                        <p className="font-semibold">{tr(win.nominationName)}</p>
                        <p className="mt-1 text-sm text-muted-foreground">{tr(win.subjectName)} · {formatMonthKey(win.monthKey, language)}</p>
                      </div>
                    </div>
                    <Badge variant="secondary">{tr("Fan g‘olibi")}</Badge>
                  </div>
                  {win.notes && <p className="mt-3 text-sm leading-6 text-muted-foreground">{win.notes}</p>}
                  {win.chosenByName && <p className="mt-2 text-xs text-muted-foreground">{tr("Tasdiqlagan: {chosenByName}", { chosenByName: win.chosenByName })}</p>}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border border-border bg-card shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><FileText className="size-5 text-emerald-400" />{tr("Sertifikatlar")}</CardTitle>
              <CardDescription>{tr("Faqat tasdiqlangan sertifikatlar; muddati tugagan sertifikat va uning XP’si saqlanib qoladi")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.certificates.length > 0 && <CertificateCards certificates={data.certificates} showHolder={false} onViewImage={setViewingCertificate} onEditDate={superAdmin ? setEditingCertificateDate : undefined} />}
              {data.certificates.length === 0 && legacyCertificates.length === 0 ? (
                <EmptyState icon={FileText} title={tr("Sertifikat hali yo‘q")} description={tr("Sertifikat yutug‘i qo‘shilganda u shu arxivda saqlanadi.")} />
              ) : legacyCertificates.map((item) => (
                <div key={item.id} className="rounded-xl border border-border bg-card p-4 transition hover:bg-muted/30">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold">{translateStored(item.title)}</p>
                      <p className="mt-1 text-sm text-muted-foreground">{tr(item.ruleLabel)}{item.subjectName ? ` · ${tr(item.subjectName)}` : ""}</p>
                    </div>
                    <Badge variant="secondary" className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">+{item.xp} XP</Badge>
                  </div>
                  {item.details && <p className="mt-3 text-sm leading-6 text-muted-foreground">{translateStored(item.details)}</p>}
                  {item.imageUrl && <img src={item.imageUrl} alt={tr("{title} rasmi", { title: translateStored(item.title) })} loading="lazy" className="mt-3 max-h-80 w-full rounded-xl border border-border object-cover" />}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>{formatDateValue(item.achievementDate, language)}</span>
                    {item.evidenceReference && <EvidenceReference value={item.evidenceReference} />}
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      <Card className="mt-5 border border-border bg-card shadow-sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Medal className="size-5 text-amber-500" />{tr("To‘liq yutuqlar arxivi")}</CardTitle>
          <CardDescription>{tr("Barcha o‘quv yillari bo‘yicha: nima uchun, qancha XP, kim kiritgan va kim tasdiqlagan")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {data.achievements.length === 0 ? (
            <EmptyState icon={Award} title={tr("Hali yutuq kiritilmagan")} description={tr("Ma’muriyat yutuqlarni qo‘shgach ular shu yerda ko‘rinadi.")} />
          ) : years.map((group) => (
            <section key={group.year} aria-labelledby={`portfolio-year-${group.year}`}>
              <div className="mb-3 flex items-baseline justify-between gap-3 border-b border-border pb-2">
                <h3 id={`portfolio-year-${group.year}`} className="text-sm font-bold text-foreground">{tr("{value} o‘quv yili", { value: academicYearLabel(group.year) })}</h3>
                <span className="text-sm font-bold tabular-nums text-primary">{tr("{xp} XP · {length} ta", { xp: group.xp, length: group.items.length })}</span>
              </div>
              <div className="space-y-3">
                {group.items.map((item) => (
            <div key={item.id} className="flex gap-4 rounded-xl border border-border bg-card p-4 transition hover:bg-muted/30">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <Award className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{translateStored(item.title)}</p>
                  {item.rank && <Badge variant="outline">{tr("{rank}-o‘rin", { rank: item.rank })}</Badge>}
                  <Badge variant="secondary">+{item.xp} XP</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{categoryLabels[item.category]} · {tr(item.ruleLabel)}{item.subjectName ? ` · ${tr(item.subjectName)}` : ""}</p>
                {item.details && <p className="mt-2 text-sm leading-6 text-muted-foreground">{translateStored(item.details)}</p>}
                {item.imageUrl && <img src={item.imageUrl} alt={tr("{title} rasmi", { title: translateStored(item.title) })} loading="lazy" className="mt-3 max-h-80 w-full rounded-xl border border-border object-cover" />}
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>{tr("{date} · {value} · Kiritgan: {awardedByName}{value2}", { date: formatDateValue(item.achievementDate, language), value: XP_SOURCE_LABELS[item.source] ?? item.source, awardedByName: item.awardedByName, value2: item.approvedByName && item.approvedByName !== item.awardedByName ? tr(" · Tasdiqlagan: {approvedByName}", { approvedByName: item.approvedByName }) : "" })}</span>
                  {item.evidenceReference && <EvidenceReference value={item.evidenceReference} />}
                </div>
              </div>
            </div>
          ))}
              </div>
            </section>
          ))}
        </CardContent>
      </Card>
      <CertificateImageDialog certificate={viewingCertificate} onClose={() => setViewingCertificate(null)} />
      {superAdmin && <IssuedOnDialog certificate={editingCertificateDate} onClose={() => setEditingCertificateDate(null)} />}
    </>
  )
}

function StatCard({ label, value, tone }: { label: string; value: number; tone: "amber" | "blue" | "indigo" | "green" }) {
  return (
    <Card className="metric-card">
      <CardContent className="flex items-center gap-4 p-4">
        <span className={`metric-icon metric-${tone}`}>
          <Trophy className="size-5" />
        </span>
        <div>
          <p className="text-2xl font-semibold">{value}</p>
          <p className="text-xs font-medium text-muted-foreground">{label}</p>
        </div>
      </CardContent>
    </Card>
  )
}

function AccountField({ label, value, onChange, type = "text" }: { label: string; value: string; onChange: (value: string) => void; type?: string }) {
  return <div className="space-y-2"><Label>{label}</Label><Input type={type} value={value} onChange={(event) => onChange(event.target.value)} /></div>
}

function EvidenceReference({ value }: { value: string }) {
  if (/^https?:\/\//i.test(value)) {
    return (
      <a href={value} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">{tr("Hujjatni ochish")}<ExternalLink className="size-3" />
      </a>
    )
  }
  return <span className="font-medium">{tr("Dalil: {value}", { value: value })}</span>
}
