import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ImagePlus } from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { api, ApiError } from "@/lib/api"
import { prepareImageUpload } from "@/lib/image-upload"
import type { References } from "@/types"
import { certificateLevels, certificateNeedsSubject, certificateRange, certificateScaleSummary, certificateXp, isValidCertificateResult, resolveXpScale } from "../../../shared/certificate-xp"
import { schoolDate } from "../../../shared/school-date"
import { CERTIFICATE_CATEGORIES, MAX_CERTIFICATE_XP, MIN_REASON_LENGTH, defaultExpiry, type CertificateCategory } from "../../../shared/skills"
import { useCertificateHolders, type Certificate, type SkillFramework } from "./api"
import { fieldClass } from "./skill-badges"

import { tr } from "../../../shared/text"
/**
 * admin    — enters anyone's certificate; it is approved on the spot with the XP set here;
 * homeroom — a class teacher enters a student of their class; it waits for approval;
 * self     — a teacher uploads their own certificate; it waits for the admin.
 */
export type CertificateEntryMode = "admin" | "homeroom" | "self"

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  framework: SkillFramework
  mode: CertificateEntryMode
  /** Pre-selects a person (e.g. from a student's skill profile). */
  holder?: { id: string; fullName: string; role: "STUDENT" | "TEACHER" } | null
  /** Present when editing an existing certificate. */
  certificate?: Certificate | null
}

export function CertificateDialog({ open, onOpenChange, framework, mode, holder: fixedHolder, certificate }: Props) {
  const queryClient = useQueryClient()
  const today = schoolDate()
  const editing = Boolean(certificate)
  const requestId = useRef(crypto.randomUUID())
  const holders = useCertificateHolders(open && mode !== "self" && !fixedHolder && !editing)
  const [holderRole, setHolderRole] = useState<"STUDENT" | "TEACHER">(mode === "self" ? "TEACHER" : "STUDENT")
  const [classFilter, setClassFilter] = useState("")
  const [holderId, setHolderId] = useState("")
  const [typeId, setTypeId] = useState("")
  const [title, setTitle] = useState("")
  const [result, setResult] = useState("")
  const [subjectId, setSubjectId] = useState("")
  const [issuer, setIssuer] = useState("")
  const [credentialId, setCredentialId] = useState("")
  const [issuedOn, setIssuedOn] = useState(today)
  const [expiresOn, setExpiresOn] = useState("")
  const [imageData, setImageData] = useState("")
  const [imageAction, setImageAction] = useState<"keep" | "replace" | "clear">("keep")
  const [xp, setXp] = useState("")
  const [xpNote, setXpNote] = useState("")
  const [preparing, setPreparing] = useState(false)
  const [error, setError] = useState("")

  // Reset on open. Keyed on primitives: a caller passing an inline holder object must not wipe the form on every render.
  const fixedHolderId = fixedHolder?.id ?? ""
  const fixedHolderRole = fixedHolder?.role
  const editingCertId = certificate?.id ?? ""
  useEffect(() => {
    if (!open) return
    if (certificate) {
      setHolderRole(certificate.holderRole)
      setHolderId(certificate.holderId); setClassFilter("")
      setTypeId(certificate.typeId); setTitle(certificate.title); setResult(certificate.result)
      setSubjectId(certificate.subjectId ?? ""); setIssuer(certificate.issuer); setCredentialId(certificate.credentialId)
      setIssuedOn(certificate.issuedOn); setExpiresOn(certificate.expiresOn ?? "")
      setImageData(""); setImageAction("keep")
      setXp(certificate.xpAwarded == null ? "" : String(certificate.xpAwarded))
      setXpNote(certificate.xpNote ?? ""); setError("")
      return
    }
    setHolderRole(fixedHolderRole ?? (mode === "self" ? "TEACHER" : "STUDENT"))
    setHolderId(fixedHolderId); setClassFilter("")
    setTypeId(""); setTitle(""); setResult(""); setSubjectId(""); setIssuer(""); setCredentialId("")
    setIssuedOn(schoolDate()); setExpiresOn(""); setImageData(""); setImageAction("keep"); setXp(""); setXpNote(""); setError("")
  }, [open, mode, fixedHolderId, fixedHolderRole, editingCertId])

  const type = framework.certificateTypes.find((item) => item.id === typeId)
  // Ustoz sertifikati XP’siz — ustozlar uchun XP O‘CHIRILGAN (ustozlar ligasi kerak emas).
  const noXp = holderRole === "TEACHER"
  // The level decides the XP (shared/certificate-xp.ts); other types keep their own default.
  const scale = resolveXpScale(type?.code, type?.xpScale)
  const needsSubject = certificateNeedsSubject(scale)
  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references"), enabled: open && needsSubject })
  const subjects = (refs.data?.subjects ?? []).filter((subject) => subject.isActive && subject.name !== "Kelajak soati")
  const subjectName = subjects.find((subject) => subject.id === subjectId)?.name ?? null
  const levels = certificateLevels(scale)
  const range = certificateRange(scale)
  const scaleSummary = certificateScaleSummary(scale)
  const resultValid = !scale || isValidCertificateResult(scale, result)
  const scaledXp = scale ? certificateXp(scale, result, subjectName) : null
  // A scaled type earns nothing until its result is filled in correctly.
  const suggestedXp = noXp ? 0 : scale ? scaledXp ?? 0 : type?.defaultXp ?? 0
  const xpValue = xp === "" ? suggestedXp : Number(xp)
  const showXpInputs = (editing ? certificate?.status === "VERIFIED" : mode === "admin") && !noXp
  const xpChanged = showXpInputs && type != null && xpValue !== suggestedXp

  const people = useMemo(() => (holders.data?.holders ?? []).filter((person) => person.role === holderRole), [holders.data, holderRole])
  const classes = useMemo(() => [...new Map(people.filter((person) => person.classId).map((person) => [person.classId!, person.className!])).entries()], [people])
  const visiblePeople = people.filter((person) => holderRole !== "STUDENT" || !classFilter || person.classId === classFilter)

  const grouped = useMemo(() => (Object.keys(CERTIFICATE_CATEGORIES) as CertificateCategory[])
    .map((category) => ({
      category,
      types: framework.certificateTypes.filter((item) => item.category === category && (item.audience === "ALL" || item.audience === holderRole)),
    }))
    .filter((group) => group.types.length > 0), [framework.certificateTypes, holderRole])
  // An empty issue date means "today": the server dates the certificate the day it is entered.
  const suggestedExpiry = type ? defaultExpiry(issuedOn || today, type.validityMonths) : null

  function chooseType(nextId: string) {
    const next = framework.certificateTypes.find((item) => item.id === nextId)
    // Keep a title the person typed; replace only the automatic one.
    if (!title || title === type?.name) setTitle(next?.name ?? "")
    setTypeId(nextId)
    // A level of one scale means nothing on another.
    if (next?.code !== type?.code && (resolveXpScale(next?.code, next?.xpScale) || resolveXpScale(type?.code, type?.xpScale))) setResult("")
    setXp("")
  }

  // The XP field follows the level until someone types their own amount.
  function chooseResult(next: string) {
    setResult(next)
    setXp("")
  }

  async function chooseImage(file: File | undefined) {
    if (!file) return
    setPreparing(true)
    try {
      setImageData(await prepareImageUpload(file))
      setImageAction("replace")
      setError("")
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setPreparing(false)
    }
  }

  const save = useMutation({
    mutationFn: () => certificate
      ? api<{ message: string }>(`/certificates/${certificate.id}`, {
          method: "PUT",
          body: JSON.stringify({
            typeId, title: title.trim(), result: result.trim(),
            subjectId: needsSubject ? subjectId || null : null,
            issuer: issuer.trim(), credentialId: credentialId.trim(), issuedOn, expiresOn,
            ...(imageAction !== "keep" ? { imageData: imageAction === "clear" ? "" : imageData } : {}),
            ...(showXpInputs ? { xp: xpValue, xpNote: xpNote.trim() } : {}),
          }),
        })
      : api<{ message: string }>("/certificates", {
          method: "POST",
          body: JSON.stringify({
            id: requestId.current, holderId: mode === "self" ? undefined : holderId, typeId, title: title.trim(), result: result.trim(),
            subjectId: needsSubject ? subjectId || null : null,
            issuer: issuer.trim(), credentialId: credentialId.trim(), issuedOn, expiresOn, imageData,
            ...(mode === "admin" ? { xp: xpValue, xpNote: xpNote.trim() } : {}),
          }),
        }),
    onSuccess: (response) => {
      requestId.current = crypto.randomUUID()
      toast.success(response.message)
      for (const key of ["skills", "dashboard-insights", "achievements", "league", "portfolio"]) {
        void queryClient.invalidateQueries({ queryKey: [key] })
      }
      onOpenChange(false)
    },
    onError: (failure) => {
      // A refused request wrote nothing, so a corrected form gets a fresh key.
      if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 && failure.status !== 408) requestId.current = crypto.randomUUID()
      setError(failure instanceof ApiError ? failure.message : tr("Sertifikat saqlanmadi."))
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!editing && mode !== "self" && !holderId) return setError(holderRole === "STUDENT" ? tr("O‘quvchini tanlang.") : tr("Ustozni tanlang."))
    if (!typeId) return setError(tr("Sertifikat turini tanlang."))
    if (title.trim().length < 2) return setError(tr("Sertifikat nomini yozing."))
    if (!resultValid) {
      return setError(range
        ? tr("Ballni {min}–{max} oralig‘ida kiriting.", { min: range.min, max: range.max }) + (range.step > 1 ? ` ${tr("{step} ga karrali bo‘lsin.", { step: range.step })}` : "")
        : tr("Natija yoki darajani ro‘yxatdan tanlang."))
    }
    if (needsSubject && !subjectId) return setError(tr("Milliy sertifikat qaysi fandan ekanini tanlang."))
    if (!issuedOn || issuedOn > today) return setError(tr("Berilgan sanani to‘g‘ri kiriting."))
    if (expiresOn && expiresOn < (issuedOn || today)) return setError(tr("Amal qilish muddati berilgan sanadan oldin bo‘lmasin."))
    if (!editing && mode !== "admin" && !imageData) return setError(tr("Sertifikat nusxasini rasm sifatida biriktiring."))
    if (showXpInputs && (!Number.isInteger(xpValue) || xpValue < 0 || xpValue > MAX_CERTIFICATE_XP)) return setError(tr("XP 0 dan {MAX_CERTIFICATE_XP} gacha bo‘lsin.", { MAX_CERTIFICATE_XP: MAX_CERTIFICATE_XP }))
    if (xpChanged && xpNote.trim().length < MIN_REASON_LENGTH) return setError(tr("Tavsiya etilgan {suggestedXp} XP o‘zgartirildi — sababini yozing.", { suggestedXp: suggestedXp }))
    setError("")
    save.mutate()
  }

  const heading = editing
    ? tr("Sertifikatni tahrirlash")
    : mode === "self" ? tr("Sertifikatimni yuklash") : mode === "admin" ? tr("Sertifikat kiritish") : tr("O‘quvchi sertifikatini kiritish")
  // Ustoz sertifikatiga XP berilmaydi, shuning uchun matnlarda ham XP eslatilmaydi.
  const description = editing
    ? tr("{holderName} sertifikati ma’lumotlarini yangilang; bog‘liq XP va sana shu zahoti yangilanadi.", { holderName: certificate?.holderName ?? "" })
    : mode === "admin"
      ? (noXp ? tr("Kiritilgan sertifikat darhol tasdiqlanadi.") : tr("Kiritilgan sertifikat darhol tasdiqlanadi va belgilangan XP qo‘shiladi."))
      : mode === "self"
        ? tr("Admin nusxani tekshirib tasdiqlagach, sertifikat profilingizda ko‘rinadi.")
        : tr("Ma’muriyat tasdiqlagach XP qo‘shiladi va sertifikat o‘quvchi profilida ko‘rinadi.")

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{heading}</DialogTitle>
          <DialogDescription>{!editing && fixedHolder ? `${fixedHolder.fullName}. ` : ""}{description}</DialogDescription>
        </DialogHeader>

        <form className="space-y-4" onSubmit={submit} noValidate>
          {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-[0.8125rem] font-medium text-destructive">{error}</p>}

          {!editing && mode !== "self" && !fixedHolder && (
            <fieldset className="grid gap-4 rounded-md border border-border bg-muted/40 p-3 sm:grid-cols-3">
              <legend className="px-1 text-xs font-semibold text-muted-foreground">{tr("Sertifikat egasi")}</legend>
              {mode === "admin" && (
                <div className="space-y-1.5">
                  <Label htmlFor="holder-role">{tr("Kim")}</Label>
                  <select id="holder-role" className={fieldClass} value={holderRole} onChange={(event) => { setHolderRole(event.target.value as typeof holderRole); setHolderId(""); setClassFilter(""); setTypeId("") }}>
                    <option value="STUDENT">{tr("O‘quvchi")}</option>
                    <option value="TEACHER">{tr("Ustoz")}</option>
                  </select>
                </div>
              )}
              {holderRole === "STUDENT" && (
                <div className="space-y-1.5">
                  <Label htmlFor="holder-class">{tr("Sinf")}</Label>
                  <select id="holder-class" className={fieldClass} value={classFilter} onChange={(event) => { setClassFilter(event.target.value); setHolderId("") }}>
                    <option value="">{tr("Barcha sinflar")}</option>
                    {classes.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                  </select>
                </div>
              )}
              <div className={`space-y-1.5 ${mode === "admin" ? "" : "sm:col-span-2"}`}>
                <Label htmlFor="holder-person">{holderRole === "STUDENT" ? tr("O‘quvchi") : tr("Ustoz")}</Label>
                <select id="holder-person" className={fieldClass} value={holderId} disabled={holders.isLoading} onChange={(event) => setHolderId(event.target.value)}>
                  <option value="">{holders.isLoading ? tr("Yuklanmoqda…") : tr("Tanlang…")}</option>
                  {visiblePeople.map((person) => (
                    <option key={person.id} value={person.id}>{person.fullName}{person.className ? ` · ${person.className}` : ""}</option>
                  ))}
                </select>
              </div>
            </fieldset>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="certificate-type">{tr("Turi")}</Label>
              <select id="certificate-type" className={fieldClass} value={typeId} onChange={(event) => chooseType(event.target.value)}>
                <option value="">{tr("Tanlang…")}</option>
                {grouped.map((group) => (
                  <optgroup key={group.category} label={CERTIFICATE_CATEGORIES[group.category]}>
                    {group.types.map((item) => <option key={item.id} value={item.id}>{tr(item.name)}</option>)}
                  </optgroup>
                ))}
              </select>
              {type && <p className="text-xs text-muted-foreground">{!noXp && <>{tr("Tavsiya etilgan XP:")}{" "}<strong className="text-foreground">{scale && !result ? tr("darajaga qarab") : suggestedXp}</strong></>}{type.skillName ? tr(" · Ko‘nikma: {skillName}", { skillName: tr(type.skillName) }) : ""}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="certificate-title">{tr("Nomi")}</Label>
              <Input id="certificate-title" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="certificate-result">{range ? tr("Umumiy ball ({min}–{max})", { min: range.min, max: range.max }) : tr("Natija yoki daraja")}</Label>
              {levels ? (
                <select id="certificate-result" className={fieldClass} value={result} onChange={(event) => chooseResult(event.target.value)}>
                  <option value="">{tr("Darajani tanlang…")}</option>
                  {levels.map((level) => <option key={level} value={level}>{level}</option>)}
                </select>
              ) : (
                <Input id="certificate-result" value={result} maxLength={60} inputMode={range ? "numeric" : undefined}
                  aria-invalid={scale != null && result !== "" && !resultValid}
                  placeholder={range ? `${range.min}–${range.max}` : type?.levelHint || tr("Masalan: B2, 7.5, 1-o‘rin")} onChange={(event) => chooseResult(event.target.value)} />
              )}
              {scale && !noXp && result && (
                <p className={`text-xs ${resultValid ? "text-muted-foreground" : "text-destructive"}`}>
                  {!resultValid
                    ? (range ? tr("Ballni {min}–{max} oralig‘ida kiriting.", { min: range.min, max: range.max }) : tr("Darajani ro‘yxatdan tanlang."))
                    : scaledXp ? tr("Shu daraja uchun: +{xp} XP", { xp: scaledXp }) : tr("Bu daraja uchun XP berilmaydi.")}
                </p>
              )}
            </div>
            {needsSubject && (
              <div className="space-y-1.5">
                <Label htmlFor="certificate-subject">{tr("Fan")}</Label>
                <select id="certificate-subject" className={fieldClass} value={subjectId} disabled={refs.isLoading} onChange={(event) => { setSubjectId(event.target.value); setXp("") }}>
                  <option value="">{refs.isLoading ? tr("Yuklanmoqda…") : tr("Fanni tanlang…")}</option>
                  {subjects.map((subject) => <option key={subject.id} value={subject.id}>{tr(subject.name)}</option>)}
                </select>
              </div>
            )}
            {scaleSummary && !noXp && (
              <p className="text-xs text-muted-foreground sm:col-span-2">{tr("XP jadvali:")}{" "}{scaleSummary}</p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="certificate-issuer">{tr("Bergan tashkilot")}</Label>
              <Input id="certificate-issuer" value={issuer} maxLength={160} placeholder={tr("Masalan: British Council")} onChange={(event) => setIssuer(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="certificate-issued">{tr("Berilgan sana")}</Label>
              <input id="certificate-issued" type="date" className={fieldClass} value={issuedOn} max={today} onChange={(event) => setIssuedOn(event.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="certificate-expires">{tr("Amal qilish muddati")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
              <input id="certificate-expires" type="date" className={fieldClass} value={expiresOn} min={issuedOn || today} onChange={(event) => setExpiresOn(event.target.value)} />
              <p className="text-xs text-muted-foreground">{noXp ? (suggestedExpiry ? tr("Bo‘sh qoldirilsa: {suggestedExpiry}", { suggestedExpiry }) : tr("Bo‘sh qoldirilsa: muddatsiz")) : tr("{value} · muddat tugasa ham XP saqlanadi", { value: suggestedExpiry ? tr("Bo‘sh qoldirilsa: {suggestedExpiry}", { suggestedExpiry: suggestedExpiry }) : tr("Bo‘sh qoldirilsa: muddatsiz") })}</p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="certificate-credential">{tr("Sertifikat raqami")}{" "}<span className="font-normal text-muted-foreground">{tr("(ixtiyoriy)")}</span></Label>
              <Input id="certificate-credential" value={credentialId} maxLength={120} className="font-mono" onChange={(event) => setCredentialId(event.target.value)} />
            </div>
          </div>

          {showXpInputs && (
            <div className="grid gap-4 rounded-md border border-border bg-muted/40 p-3 sm:grid-cols-[10rem_1fr]">
              <div className="space-y-1.5">
                <Label htmlFor="certificate-xp">{tr("Beriladigan XP")}</Label>
                <Input id="certificate-xp" type="number" min={0} max={MAX_CERTIFICATE_XP} value={xp === "" ? String(suggestedXp) : xp} onChange={(event) => setXp(event.target.value)} disabled={!type} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="certificate-xp-note">{tr("XP izohi")}{" "}{xpChanged ? <span className="text-destructive">*</span> : <span className="font-normal text-muted-foreground">{tr("(tavsiyadan farq qilsa majburiy)")}</span>}</Label>
                <Textarea id="certificate-xp-note" rows={2} maxLength={1000} value={xpNote} onChange={(event) => setXpNote(event.target.value)} placeholder={tr("Masalan: C1 daraja — tavsiyadan yuqori natija")} />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="certificate-image">{tr("Nusxasi (rasm)")}{editing || mode === "admin" ? <span className="font-normal text-muted-foreground">{" "}{tr("(ixtiyoriy)")}</span> : null}</Label>
              {editing && (certificate?.hasImage || imageData) && imageAction !== "clear" && (
                <button type="button" onClick={() => { setImageData(""); setImageAction("clear") }} className="text-xs font-medium text-destructive hover:underline">
                  {tr("Rasmni olib tashlash")}
                </button>
              )}
            </div>
            <label htmlFor="certificate-image" className="flex cursor-pointer items-center gap-3 rounded-md border border-dashed border-input bg-muted p-3 transition-colors hover:border-primary">
              {imageData
                ? <img src={imageData} alt={tr("Tanlangan sertifikat nusxasi")} className="h-20 w-28 rounded-sm border border-border object-cover" />
                : <span className="grid h-20 w-28 place-items-center rounded-sm border border-border bg-card text-muted-foreground"><ImagePlus aria-hidden="true" /></span>}
              <span className="text-[0.8125rem] text-muted-foreground">
                {preparing ? tr("Rasm tayyorlanmoqda…") : imageData ? tr("Boshqa rasm tanlash") : editing && certificate?.hasImage && imageAction === "keep" ? tr("Mavjud nusxa saqlanadi (almashtirish uchun tanlang)") : tr("JPG, PNG yoki WebP rasm tanlang")}
              </span>
            </label>
            <input id="certificate-image" type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(event) => void chooseImage(event.target.files?.[0])} />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{tr("Bekor qilish")}</Button>
            <Button type="submit" disabled={save.isPending || preparing}>
              {save.isPending ? tr("Saqlanmoqda…") : editing ? tr("O‘zgarishlarni saqlash") : mode === "admin" ? (noXp ? tr("Tasdiqlash") : tr("Tasdiqlash va {xpValue} XP berish", { xpValue: xpValue })) : tr("Tekshiruvga yuborish")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

