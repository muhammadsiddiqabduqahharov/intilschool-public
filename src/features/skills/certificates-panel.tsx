import { useEffect, useState, type FormEvent } from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { Ban, CalendarDays, Download, Eye, FileBadge, Pencil, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"

import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useAuth } from "@/auth/auth-context"
import { api, ApiError, downloadExport } from "@/lib/api"
import { formatDateTimeValue, formatDateValue } from "@/lib/format"
import type { Role } from "@/types"
import { schoolDate } from "../../../shared/school-date"
import { MAX_CERTIFICATE_XP, MIN_REASON_LENGTH, SKILL_LEVELS } from "../../../shared/skills"
import { useCertificateHolders, useCertificates, type Certificate, type CertificateFilter, type HolderScope, type SkillFramework } from "./api"
import { CertificateDialog, type CertificateEntryMode } from "./certificate-dialog"
import { CertificateStatusBadge, ValidityBadge, fieldClass } from "./skill-badges"

import { tr } from "../../../shared/text"
const FILTERS: Array<[CertificateFilter, string]> = [
  ["", tr("Barchasi")],
  ["PENDING", tr("Tekshiruvda")],
  ["VERIFIED", tr("Tasdiqlangan")],
  ["EXPIRING", tr("Muddati yaqin")],
  ["REJECTED", tr("Rad etilgan")],
  ["REVOKED", tr("Bekor qilingan")],
]

function invalidateCertificateViews(queryClient: ReturnType<typeof useQueryClient>) {
  for (const key of ["skills", "dashboard-insights", "achievements", "league", "portfolio"]) void queryClient.invalidateQueries({ queryKey: [key] })
}

/** One certificate with its whole trail: who entered it, who decided, how much XP and why. */
export function CertificateCards({ certificates, showHolder, onViewImage, onReview, onRevoke, onEditDate, onEdit, onDelete }: {
  certificates: Certificate[]
  showHolder: boolean
  onViewImage: (certificate: Certificate) => void
  onReview?: (certificate: Certificate) => void
  onRevoke?: (certificate: Certificate) => void
  /** Super administrators only. */
  onEditDate?: (certificate: Certificate) => void
  onEdit?: (certificate: Certificate) => void
  onDelete?: (certificate: Certificate) => void
}) {
  const today = schoolDate()
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-card)]">
      {certificates.map((certificate) => (
        <li key={certificate.id} className="list-row flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start">
          <div className="min-w-0 flex-1">
            <p className="text-[0.6875rem] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{tr(certificate.typeName)}</p>
            <p className="mt-0.5 font-semibold text-foreground">
              {certificate.title}
              {certificate.result && <span className="ml-2 rounded-sm bg-secondary px-1.5 py-0.5 text-xs font-bold text-secondary-foreground">{certificate.result}</span>}
              {certificate.subjectName && <span className="ml-2 text-sm font-medium text-muted-foreground">· {tr(certificate.subjectName)}</span>}
              {certificate.status === "VERIFIED" && certificate.xpAwarded != null && certificate.holderRole !== "TEACHER" && (
                <span className="ml-2 rounded-sm bg-success-soft px-1.5 py-0.5 text-xs font-bold text-success">+{certificate.xpAwarded} XP</span>
              )}
            </p>
            <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {showHolder && (
                <span className="font-medium text-foreground">
                  {certificate.holderName}{certificate.holderRole === "TEACHER" ? tr(" · ustoz") : certificate.className ? ` · ${certificate.className}` : ""}
                </span>
              )}
              <span>{tr("Berilgan: {date}", { date: formatDateValue(certificate.issuedOn) })}</span>
              <span>{certificate.expiresOn ? tr("Muddati: {date}", { date: formatDateValue(certificate.expiresOn) }) : tr("Muddatsiz")}</span>
              {certificate.status === "VERIFIED" && <ValidityBadge expiresOn={certificate.expiresOn} today={today} />}
            </p>
            <dl className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
              <div><dt className="inline">{tr("Kiritgan:")}{" "}</dt><dd className="inline text-foreground">{certificate.submittedByName}</dd> · {formatDateTimeValue(certificate.createdAt)}</div>
              {certificate.reviewedByName && certificate.status !== "PENDING" && (
                <div>
                  <dt className="inline">{certificate.status === "REJECTED" ? tr("Rad etgan: ") : tr("Tasdiqlagan: ")}</dt>
                  <dd className="inline text-foreground">{certificate.reviewedByName}</dd>{certificate.reviewedAt ? ` · ${formatDateTimeValue(certificate.reviewedAt)}` : ""}
                </div>
              )}
              {certificate.xpAwarded != null && certificate.xpAwarded !== certificate.xpSuggested && certificate.holderRole !== "TEACHER" && (
                <div>{tr("XP: tavsiya {xpSuggested} → berilgan {xpAwarded}{value}", { xpSuggested: certificate.xpSuggested, xpAwarded: certificate.xpAwarded, value: certificate.xpNote ? ` — ${certificate.xpNote}` : "" })}</div>
              )}
              {certificate.status === "REJECTED" && certificate.reviewNote && <div className="text-destructive">{tr("Sabab: {reviewNote}", { reviewNote: certificate.reviewNote })}</div>}
              {certificate.status === "REVOKED" && (
                <div className="text-destructive">{tr("Bekor qilgan: {value}{value2} — {revokeReason}", { value: certificate.revokedByName ?? "—", value2: certificate.revokedAt ? ` · ${formatDateTimeValue(certificate.revokedAt)}` : "", revokeReason: certificate.revokeReason })}</div>
              )}
            </dl>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <CertificateStatusBadge status={certificate.status} />
            {certificate.hasImage && (
              <Button variant="outline" size="sm" onClick={() => onViewImage(certificate)}><Eye aria-hidden="true" />{tr("Nusxa")}</Button>
            )}
            {onReview && certificate.canReview && <Button size="sm" onClick={() => onReview(certificate)}>{tr("Ko‘rib chiqish")}</Button>}
            {onEdit && certificate.canEdit && (
              <Button variant="outline" size="sm" onClick={() => onEdit(certificate)}><Pencil aria-hidden="true" />{tr("Tahrirlash")}</Button>
            )}
            {onEditDate && (certificate.status === "PENDING" || certificate.status === "VERIFIED") && (
              <Button variant="outline" size="sm" onClick={() => onEditDate(certificate)}><CalendarDays aria-hidden="true" />{tr("Sanani o‘zgartirish")}</Button>
            )}
            {onRevoke && certificate.canRevoke && (
              <Button variant="outline" size="sm" className="text-destructive" onClick={() => onRevoke(certificate)}><Ban aria-hidden="true" />{tr("Bekor qilish")}</Button>
            )}
            {onDelete && certificate.canDelete && (
              <Button variant="outline" size="sm" className="text-destructive" onClick={() => onDelete(certificate)}><Trash2 aria-hidden="true" />{tr("O‘chirish")}</Button>
            )}
          </div>
        </li>
      ))}
    </ul>
  )
}

export function CertificateImageDialog({ certificate, onClose }: { certificate: Certificate | null; onClose: () => void }) {
  const [image, setImage] = useState<string | null>(null)
  const [error, setError] = useState("")
  const certificateId = certificate?.id

  useEffect(() => {
    if (!certificateId) return
    let cancelled = false
    setImage(null); setError("")
    api<{ imageData: string }>(`/certificates/${certificateId}/image`)
      .then((result) => { if (!cancelled) setImage(result.imageData) })
      .catch((failure) => { if (!cancelled) setError(failure instanceof ApiError ? failure.message : tr("Nusxa yuklanmadi.")) })
    return () => { cancelled = true }
  }, [certificateId])

  return (
    <Dialog open={Boolean(certificate)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{certificate?.title}</DialogTitle>
          <DialogDescription>{certificate?.holderName} · {tr(certificate?.typeName ?? "")}</DialogDescription>
        </DialogHeader>
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p>
          : image ? <img src={image} alt={tr("{title} nusxasi", { title: certificate?.title })} className="max-h-[70svh] w-full rounded-md border border-border object-contain" />
          : <LoadingBlock label={tr("Nusxa yuklanmoqda…")} />}
      </DialogContent>
    </Dialog>
  )
}

function ReviewDialog({ certificate, framework, onClose }: { certificate: Certificate | null; framework: SkillFramework; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [decision, setDecision] = useState<"VERIFIED" | "REJECTED">("VERIFIED")
  const [note, setNote] = useState("")
  const [xp, setXp] = useState("")
  const [xpNote, setXpNote] = useState("")
  const [level, setLevel] = useState("")
  const [error, setError] = useState("")
  const skillName = framework.domains.flatMap((domain) => domain.skills).find((skill) => skill.id === certificate?.skillId)?.name
  // Ustoz sertifikati XP’siz tasdiqlanadi — ustozlar uchun XP O‘CHIRILGAN (ustozlar ligasi kerak emas).
  const teacherHolder = certificate?.holderRole === "TEACHER"
  const suggested = certificate?.xpSuggested ?? 0
  const xpValue = xp === "" ? suggested : Number(xp)
  const xpChanged = xpValue !== suggested
  const certificateId = certificate?.id

  useEffect(() => {
    if (certificateId) { setDecision("VERIFIED"); setNote(""); setXp(""); setXpNote(""); setLevel(""); setError("") }
  }, [certificateId])

  const review = useMutation({
    mutationFn: () => api<{ message: string }>(`/certificates/${certificateId}`, {
      method: "PATCH",
      body: JSON.stringify(decision === "VERIFIED"
        ? { status: decision, note: note.trim(), xp: xpValue, xpNote: xpNote.trim(), level: level ? Number(level) : null }
        : { status: decision, note: note.trim() }),
    }),
    onSuccess: (result) => {
      toast.success(result.message)
      invalidateCertificateViews(queryClient)
      onClose()
    },
    onError: (failure) => setError(failure instanceof ApiError ? failure.message : tr("Qaror saqlanmadi.")),
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (decision === "REJECTED" && note.trim().length < MIN_REASON_LENGTH) return setError(tr("Rad etish sababini kamida 5 belgida yozing."))
    if (decision === "VERIFIED" && (!Number.isInteger(xpValue) || xpValue < 0 || xpValue > MAX_CERTIFICATE_XP)) return setError(tr("XP 0 dan {MAX_CERTIFICATE_XP} gacha bo‘lsin.", { MAX_CERTIFICATE_XP: MAX_CERTIFICATE_XP }))
    if (decision === "VERIFIED" && xpChanged && xpNote.trim().length < MIN_REASON_LENGTH) return setError(tr("Tavsiya etilgan {suggested} XP o‘zgartirildi — sababini yozing.", { suggested: suggested }))
    setError("")
    review.mutate()
  }

  return (
    <Dialog open={Boolean(certificate)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tr("Sertifikatni ko‘rib chiqish")}</DialogTitle>
          <DialogDescription>{tr("{holderName}{value} · {title}{value2}. Kiritgan: {submittedByName}.", { holderName: certificate?.holderName, value: certificate?.holderRole === "TEACHER" ? tr(" (ustoz)") : certificate?.className ? ` · ${certificate.className}` : "", title: certificate?.title, value2: certificate?.result ? ` (${certificate.result})` : "", submittedByName: certificate?.submittedByName })}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={submit} noValidate>
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-[0.8125rem] font-medium text-destructive">{error}</p>}
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={tr("Qaror")}>
            {([["VERIFIED", tr("Tasdiqlash")], ["REJECTED", tr("Rad etish")]] as const).map(([value, label]) => (
              <button key={value} type="button" role="radio" aria-checked={decision === value} onClick={() => setDecision(value)}
                className={`rounded-md border px-3 py-2.5 text-sm font-semibold transition-colors ${decision === value ? "border-primary bg-accent text-accent-foreground ring-1 ring-primary" : "border-border bg-card text-foreground hover:bg-muted"}`}>
                {label}
              </button>
            ))}
          </div>
          {decision === "VERIFIED" && !teacherHolder && (
            <div className="grid gap-3 rounded-md border border-border bg-muted/40 p-3 sm:grid-cols-[9rem_1fr]">
              <div className="space-y-1.5">
                <Label htmlFor="review-xp">{tr("Beriladigan XP")}</Label>
                <Input id="review-xp" type="number" min={0} max={MAX_CERTIFICATE_XP} value={xp === "" ? String(suggested) : xp} onChange={(event) => setXp(event.target.value)} />
                <p className="text-xs text-muted-foreground">{tr("Tavsiya: {suggested}", { suggested: suggested })}</p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="review-xp-note">{tr("XP izohi")}{" "}{xpChanged ? <span className="text-destructive">*</span> : <span className="font-normal text-muted-foreground">{tr("(o‘zgartirilsa majburiy)")}</span>}</Label>
                <Textarea id="review-xp-note" rows={2} maxLength={1000} value={xpNote} onChange={(event) => setXpNote(event.target.value)} placeholder={tr("Masalan: fan olimpiadasi viloyat bosqichi — tavsiyadan yuqori")} />
              </div>
            </div>
          )}
          {decision === "VERIFIED" && skillName && certificate?.holderRole === "STUDENT" && (
            <div className="space-y-1.5">
              <Label htmlFor="review-level">“{tr(skillName)}{tr("” ko‘nikmasi darajasi")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
              <select id="review-level" className={fieldClass} value={level} onChange={(event) => setLevel(event.target.value)}>
                <option value="">{tr("Ko‘nikma profiliga qo‘shmaslik")}</option>
                {SKILL_LEVELS.map((item) => <option key={item.level} value={item.level}>{item.level} — {tr(item.name)}</option>)}
              </select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="review-note">{tr("Izoh{value}", { value: decision === "REJECTED" ? "" : " (ixtiyoriy)" })}</Label>
            <Textarea id="review-note" rows={3} maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{tr("Bekor qilish")}</Button>
            <Button type="submit" variant={decision === "REJECTED" ? "destructive" : "default"} disabled={review.isPending}>
              {review.isPending ? tr("Saqlanmoqda…") : decision === "VERIFIED" ? (teacherHolder ? tr("Tasdiqlash") : tr("Tasdiqlash (+{value} XP)", { value: Number.isFinite(xpValue) ? xpValue : 0 })) : tr("Rad etish")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function RevokeDialog({ certificate, onClose }: { certificate: Certificate | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")
  const certificateId = certificate?.id
  useEffect(() => { if (certificateId) { setReason(""); setError("") } }, [certificateId])

  const revoke = useMutation({
    mutationFn: () => api<{ message: string }>(`/certificates/${certificateId}/revoke`, { method: "POST", body: JSON.stringify({ reason: reason.trim() }) }),
    onSuccess: (result) => {
      toast.success(result.message)
      invalidateCertificateViews(queryClient)
      onClose()
    },
    onError: (failure) => setError(failure instanceof ApiError ? failure.message : tr("Bekor qilinmadi.")),
  })

  return (
    <Dialog open={Boolean(certificate)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{tr("Sertifikatni bekor qilish")}</DialogTitle>
          <DialogDescription>{tr("{holderName} · {title}. {value}Sertifikat profildan olinadi; yozuv sababi bilan tarixda qoladi.", { holderName: certificate?.holderName, title: certificate?.title, value: certificate?.xpAwarded ? tr("Berilgan {xpAwarded} XP ham qaytarib olinadi. ", { xpAwarded: certificate.xpAwarded }) : "" })}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={(event) => {
          event.preventDefault()
          if (reason.trim().length < MIN_REASON_LENGTH) return setError(tr("Sababini kamida 5 belgida yozing."))
          setError("")
          revoke.mutate()
        }}>
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-[0.8125rem] font-medium text-destructive">{error}</p>}
          <div className="space-y-1.5">
            <Label htmlFor="revoke-reason">{tr("Sabab")}</Label>
            <Textarea id="revoke-reason" rows={3} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={tr("Masalan: hujjat haqiqiy emasligi aniqlandi")} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{tr("Yopish")}</Button>
            <Button type="submit" variant="destructive" disabled={revoke.isPending}>{revoke.isPending ? tr("Saqlanmoqda…") : tr("Bekor qilish")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Super administrators move a certificate to its real issue date; its XP moves to that month. */
export function IssuedOnDialog({ certificate, onClose }: { certificate: Certificate | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const today = schoolDate()
  const [issuedOn, setIssuedOn] = useState("")
  const [error, setError] = useState("")
  const certificateId = certificate?.id
  useEffect(() => { if (certificate) { setIssuedOn(certificate.issuedOn); setError("") } }, [certificate])

  const save = useMutation({
    mutationFn: () => api<{ message: string }>(`/certificates/${certificateId}/issued-on`, { method: "PUT", body: JSON.stringify({ issuedOn }) }),
    onSuccess: (result) => {
      toast.success(result.message)
      invalidateCertificateViews(queryClient)
      onClose()
    },
    onError: (failure) => setError(failure instanceof ApiError ? failure.message : tr("Sana saqlanmadi.")),
  })

  return (
    <Dialog open={Boolean(certificate)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Berilgan sanani o‘zgartirish")}</DialogTitle>
          <DialogDescription>{tr("{holderName} · {title}. XP yangi sananing oyiga o‘tadi.", { holderName: certificate?.holderName, title: certificate?.title })}</DialogDescription>
        </DialogHeader>
        <form className="space-y-4" noValidate onSubmit={(event) => {
          event.preventDefault()
          if (!issuedOn || issuedOn > today) return setError(tr("Berilgan sanani to‘g‘ri kiriting."))
          setError("")
          save.mutate()
        }}>
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-[0.8125rem] font-medium text-destructive">{error}</p>}
          <div className="space-y-1.5">
            <Label htmlFor="certificate-new-issued">{tr("Berilgan sana")}</Label>
            <input id="certificate-new-issued" type="date" className={fieldClass} value={issuedOn} max={today} onChange={(event) => setIssuedOn(event.target.value)} />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>{tr("Yopish")}</Button>
            <Button type="submit" disabled={save.isPending || issuedOn === certificate?.issuedOn}>{save.isPending ? tr("Saqlanmoqda…") : tr("Saqlash")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DeleteCertificateDialog({ certificate, onClose }: { certificate: Certificate | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [error, setError] = useState("")
  const certificateId = certificate?.id
  useEffect(() => { if (certificateId) setError("") }, [certificateId])

  const remove = useMutation({
    mutationFn: () => api<{ message: string }>(`/certificates/${certificateId}`, { method: "DELETE" }),
    onSuccess: (result) => {
      toast.success(result.message)
      invalidateCertificateViews(queryClient)
      onClose()
    },
    onError: (failure) => setError(failure instanceof ApiError ? failure.message : tr("Sertifikat o‘chirilmadi.")),
  })

  return (
    <Dialog open={Boolean(certificate)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tr("Sertifikatni o‘chirish")}</DialogTitle>
          <DialogDescription>
            {tr("{holderName} · {title}. {value}Sertifikat yozuvi bazadan butunlay o‘chiriladi (audit jurnalida saqlanadi).", {
              holderName: certificate?.holderName,
              title: certificate?.title,
              value: certificate?.xpAwarded ? tr("Berilgan {xpAwarded} XP ham olib tashlanadi. ", { xpAwarded: certificate.xpAwarded }) : "",
            })}
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-[0.8125rem] font-medium text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{tr("Bekor qilish")}</Button>
          <Button type="button" variant="destructive" disabled={remove.isPending} onClick={() => remove.mutate()}>
            {remove.isPending ? tr("O‘chirilmoqda…") : tr("Ha, o‘chirish")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type Scope = { id: string; label: string; holderRole: HolderScope; self?: boolean }

export function CertificatesPanel({ framework, role, userId, initialStatus }: {
  framework: SkillFramework
  role: Role
  userId: string
  initialStatus: CertificateFilter
}) {
  const management = role === "ADMIN" || role === "STAFF" || role === "COORDINATOR"
  const privileged = role === "ADMIN" || role === "COORDINATOR"
  const scopes: Scope[] = management
    ? [{ id: "students", label: tr("O‘quvchilar"), holderRole: "STUDENT" }, { id: "teachers", label: tr("Ustozlar"), holderRole: "TEACHER" }]
    : role === "TEACHER"
      ? [{ id: "students", label: tr("O‘quvchilarim"), holderRole: "STUDENT" }, { id: "mine", label: tr("Mening sertifikatlarim"), holderRole: "TEACHER", self: true }]
      : []
  const [scopeId, setScopeId] = useState(scopes[0]?.id ?? "")
  const scope = scopes.find((item) => item.id === scopeId)
  const [status, setStatus] = useState<CertificateFilter>(initialStatus)
  const [viewing, setViewing] = useState<Certificate | null>(null)
  const [reviewing, setReviewing] = useState<Certificate | null>(null)
  const [revoking, setRevoking] = useState<Certificate | null>(null)
  const [editing, setEditing] = useState<Certificate | null>(null)
  const [deleting, setDeleting] = useState<Certificate | null>(null)
  const [editingDate, setEditingDate] = useState<Certificate | null>(null)
  const [entryMode, setEntryMode] = useState<CertificateEntryMode | null>(null)
  const [exporting, setExporting] = useState(false)
  const superAdmin = useAuth().user?.isSuperAdmin === true
  const certificates = useCertificates(status, scope?.holderRole ?? "", scope?.self ? userId : null)
  const holders = useCertificateHolders(role === "TEACHER")
  const isHomeroomTeacher = (holders.data?.homeroomClasses.length ?? 0) > 0

  useEffect(() => setStatus(initialStatus), [initialStatus])

  async function runExport(format: "csv" | "json") {
    setExporting(true)
    try {
      const params = new URLSearchParams({ format, status })
      if (scope?.holderRole) params.set("holderRole", scope.holderRole)
      await downloadExport(`/certificates/export?${params}`, `certificates-export.${format}`)
      toast.success(tr("Sertifikatlar ro‘yxati yuklab olindi."))
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : tr("Eksport yuklanmadi."))
    } finally {
      setExporting(false)
    }
  }

  // Class teachers, admins and coordinators enter certificates; staff only reviews; students only see their verified ones.
  const addButton = privileged
    ? { mode: "admin" as const, label: tr("Sertifikat kiritish") }
    : role === "TEACHER" && scope?.self
      ? { mode: "self" as const, label: tr("Sertifikatimni yuklash") }
      : role === "TEACHER" && isHomeroomTeacher
        ? { mode: "homeroom" as const, label: tr("O‘quvchi sertifikatini kiritish") }
        : null

  const emptyText = role === "STUDENT"
    ? tr("Sinf rahbaringiz kiritgan sertifikat ma’muriyat tasdiqlagach shu yerda ko‘rinadi.")
    : role === "STAFF"
      ? tr("Tanlangan filtr bo‘yicha sertifikat yo‘q. Sertifikatlarni sinf rahbarlari, koordinator va admin kiritadi.")
      : tr("Tanlangan filtr bo‘yicha sertifikat yo‘q.")

  return (
    <section className="space-y-4" aria-label={tr("Sertifikatlar")}>
      {role === "TEACHER" && !isHomeroomTeacher && scope?.id === "students" && !holders.isLoading && (
        <p className="rounded-md border border-border bg-muted/50 px-3 py-2.5 text-[0.8125rem] text-muted-foreground">{tr("Siz sinf rahbari etib biriktirilmagansiz: dars beradigan o‘quvchilaringizning faqat tasdiqlangan sertifikatlari ko‘rinadi.")}</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          {scopes.length > 1 && (
            <div className="pill-tabs" role="group" aria-label={tr("Kimning sertifikatlari")}>
              {scopes.map((item) => (
                <button key={item.id} type="button" aria-pressed={scopeId === item.id} className={`pill-tab ${scopeId === item.id ? "pill-tab-active" : ""}`} onClick={() => setScopeId(item.id)}>
                  {tr(item.label)}
                </button>
              ))}
            </div>
          )}
          {role !== "STUDENT" && (
            <div className="pill-tabs" role="group" aria-label={tr("Holat bo‘yicha filtr")}>
              {FILTERS.map(([value, label]) => (
                <button key={value || "ALL"} type="button" aria-pressed={status === value} className={`pill-tab ${status === value ? "pill-tab-active" : ""}`} onClick={() => setStatus(value)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {management && (
            <>
              <Button variant="outline" size="sm" disabled={exporting} onClick={() => void runExport("csv")}><Download aria-hidden="true" />{tr("CSV eksport")}</Button>
              <Button variant="outline" size="sm" disabled={exporting} onClick={() => void runExport("json")}><Download aria-hidden="true" />{tr("JSON")}</Button>
            </>
          )}
          {addButton && <Button onClick={() => setEntryMode(addButton.mode)}><Plus aria-hidden="true" />{addButton.label}</Button>}
        </div>
      </div>

      {certificates.isLoading ? <LoadingBlock /> : certificates.isError ? (
        <EmptyState icon={FileBadge} title={tr("Sertifikatlar yuklanmadi")} description={certificates.error instanceof ApiError ? certificates.error.message : tr("Qayta urinib ko‘ring.")} />
      ) : certificates.data && certificates.data.certificates.length > 0 ? (
        <CertificateCards
          certificates={certificates.data.certificates}
          showHolder={role !== "STUDENT" && !scope?.self}
          onViewImage={setViewing}
          onReview={setReviewing}
          onEdit={privileged ? setEditing : undefined}
          onRevoke={privileged ? setRevoking : undefined}
          onDelete={privileged ? setDeleting : undefined}
          onEditDate={superAdmin ? setEditingDate : undefined}
        />
      ) : (
        <EmptyState icon={FileBadge} title={tr("Sertifikat topilmadi")} description={emptyText} />
      )}

      <CertificateImageDialog certificate={viewing} onClose={() => setViewing(null)} />
      {management && <ReviewDialog certificate={reviewing} framework={framework} onClose={() => setReviewing(null)} />}
      {privileged && <RevokeDialog certificate={revoking} onClose={() => setRevoking(null)} />}
      {privileged && <DeleteCertificateDialog certificate={deleting} onClose={() => setDeleting(null)} />}
      {superAdmin && <IssuedOnDialog certificate={editingDate} onClose={() => setEditingDate(null)} />}
      {(entryMode || editing) && (
        <CertificateDialog
          open
          onOpenChange={(open) => { if (!open) { setEntryMode(null); setEditing(null) } }}
          framework={framework}
          mode={entryMode ?? "admin"}
          certificate={editing}
        />
      )}
    </section>
  )
}
