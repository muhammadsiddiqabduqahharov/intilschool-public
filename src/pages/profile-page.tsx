import { isStrongPassword, passwordRequirement } from "../../shared/password-policy"
import { useState, type FormEvent } from "react"
import {
  Calendar,
  CreditCard,
  Globe,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Pencil,
  Phone,
  ShieldCheck,
  User,
} from "lucide-react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { MyCertificates } from "@/features/skills/my-certificates"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError } from "@/lib/api"
import { normalizeBirthDate, PROFILE_LIMITS } from "../../shared/profile-fields"

import { tr } from "../../shared/text"
export function ProfilePage() {
  const { user, logout, refresh } = useAuth()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [passwordOpen, setPasswordOpen] = useState(false)
  const [editProfileOpen, setEditProfileOpen] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)

  // Separate individual fields state
  const [firstName, setFirstName] = useState(user?.firstName || "")
  const [lastName, setLastName] = useState(user?.lastName || "")
  const [middleName, setMiddleName] = useState(user?.middleName || "")
  const [birthDate, setBirthDate] = useState(normalizeBirthDate(user?.birthDate || ""))
  const [fieldError, setFieldError] = useState<{ field?: string; message: string } | null>(null)
  const invalid = (field: string) => (fieldError?.field === field ? true : undefined)
  const [pinfl, setPinfl] = useState(user?.pinfl || "")
  // i18n-data: the stored country value
  const [country, setCountry] = useState(user?.country || "O‘zbekiston")
  const [region, setRegion] = useState(user?.region || "")
  const [district, setDistrict] = useState(user?.district || "")
  const [address, setAddress] = useState(user?.address || "")
  const [phone, setPhone] = useState(user?.phone || "")
  const [email, setEmail] = useState(user?.email || "")
  const [position, setPosition] = useState(user?.position || "")

  if (!user) return null

  // Fallbacks if distinct fields are not set
  const nameParts = user.fullName.split(/\s+/)
  const displayFirstName = user.firstName || nameParts[0] || "—"
  const displayLastName = user.lastName || nameParts[1] || "—"
  const displayMiddleName = user.middleName || nameParts.slice(2).join(" ") || "—"
  const displayBirthDate = user.birthDate || "—"
  const displayPinfl = user.pinfl || "—"
  const displayCountry = user.country || t.profile.countryValue || tr("O‘zbekiston")
  const displayRegion = user.region || "—"
  const displayDistrict = user.district || "—"
  const displayAddress = user.address || "—"
  const userRoleLabel = t.roles[user.role] || user.role

  function openEditProfile() {
    if (!user) return
    const parts = user.fullName.split(/\s+/)
    setFirstName(user.firstName || parts[0] || "")
    setLastName(user.lastName || parts[1] || "")
    setMiddleName(user.middleName || parts.slice(2).join(" ") || "")
    setBirthDate(normalizeBirthDate(user.birthDate || ""))
    setPinfl(user.pinfl || "")
    setFieldError(null)
    // i18n-data: the stored country value
    setCountry(user.country || "O‘zbekiston")
    setRegion(user.region || "")
    setDistrict(user.district || "")
    setAddress(user.address || "")
    setPhone(user.phone || "")
    setEmail(user.email || "")
    setPosition(user.position || "")
    setEditProfileOpen(true)
  }

  async function submitEditProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!firstName.trim()) {
      setFieldError({ field: "firstName", message: tr("Ismni kiriting.") })
      document.getElementById("edit-firstName")?.focus()
      return
    }

    setFieldError(null)
    setSavingProfile(true)
    try {
      await api("/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          middleName: middleName.trim(),
          birthDate: normalizeBirthDate(birthDate),
          pinfl: pinfl.trim(),
          country: country.trim() || "O‘zbekiston",
          region: region.trim(),
          district: district.trim(),
          address: address.trim(),
          phone: phone.trim(),
          email: email.trim(),
          position: position.trim() || null,
        }),
      })
      await refresh()
      setEditProfileOpen(false)
      toast.success(tr("Barcha profil ma’lumotlari muvaffaqiyatli saqlandi."))
    } catch (error) {
      const message = error instanceof ApiError ? error.message : t.common.errorOccurred
      const field = error instanceof ApiError ? error.field : undefined
      setFieldError({ field, message })
      if (field) document.getElementById(`edit-${field}`)?.focus()
      toast.error(message)
    } finally {
      setSavingProfile(false)
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (form.get("newPassword") !== form.get("confirmPassword")) {
      toast.error(t.login.passwordMismatch)
      return
    }
    if (!isStrongPassword(String(form.get("newPassword")))) { toast.error(passwordRequirement); return }
    setSavingPassword(true)
    try {
      await api("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({
          currentPassword: form.get("currentPassword"),
          newPassword: form.get("newPassword"),
        }),
      })
      await logout()
      toast.success(t.common.saved)
      navigate("/login", { replace: true })
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t.common.errorOccurred)
    } finally {
      setSavingPassword(false)
    }
  }

  return (
    <>
      <PageHeader
        title={t.profile.title}
        description={t.profile.subtitle}
      />

      <div className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-start">
        {/* Left Card: Avatar & Institution Summary */}
        <div className="w-full lg:w-84 shrink-0 rounded-lg border border-border bg-card p-6 shadow-xs">
          <div className="relative size-28 mx-auto">
            <div className="grid size-28 place-items-center rounded-full bg-muted border-2 border-border text-muted-foreground shadow-inner">
              <User className="size-14" strokeWidth={1.5} />
            </div>
            {user.role === "ADMIN" && (
              <button
                type="button"
                onClick={openEditProfile}
                className="absolute bottom-0 right-0 grid size-8 place-items-center rounded-full bg-primary text-primary-foreground shadow-md hover:bg-primary/90 transition"
                title={tr("Profilni tahrirlash")}
                aria-label={tr("Profilni tahrirlash")}
              >
                <Pencil className="size-3.5" />
              </button>
            )}
          </div>

          <h2 className="mt-5 text-center text-base font-bold tracking-tight text-foreground">
            {user.fullName}
          </h2>
          <p className="mt-1 text-center text-xs font-medium text-muted-foreground">
            {t.profile.roleLabel} <span className="font-semibold text-primary">{userRoleLabel}</span>
          </p>
          <p className="mt-0.5 text-center text-xs text-muted-foreground">
            {t.profile.usernameLabel} <span className="font-mono font-medium text-muted-foreground">@{user.username}</span>
          </p>

          <div className="mt-6 rounded-xl border border-border bg-muted/60 p-4 text-xs space-y-3">
            <div>
              <p className="font-medium text-muted-foreground">{t.profile.institutionBoxTitle}</p>
              <p className="mt-0.5 font-bold text-foreground">{user.institutionName || t.profile.institutionName}</p>
            </div>
            <div className="pt-2 border-t border-border/70">
              <p className="font-medium text-muted-foreground">{t.profile.classPositionLabel}</p>
              <p className="mt-0.5 font-bold text-primary">
                {user.className ?? (user.position ? tr(user.position) : "—")}
              </p>
            </div>
          </div>

          {/* Change password button */}
          <Button
            variant="outline"
            className="mt-5 w-full bg-muted/60 text-foreground border-border hover:bg-muted text-xs font-semibold h-10 shadow-2xs"
            onClick={() => setPasswordOpen(true)}
          >
            <Lock className="size-3.5 mr-1.5 text-muted-foreground" />
            {t.profile.changePasswordButton}
          </Button>
        </div>

        {/* Right Card: Full Profile Details Grid */}
        <div className="flex-1 rounded-lg border border-border bg-card p-6 sm:p-8 shadow-xs">
          <div className="flex items-center justify-between border-b border-border/70 pb-4">
            <h3 className="text-base font-bold text-primary">{t.profile.detailsTitle}</h3>
            <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/25">
              <ShieldCheck className="size-3.5" />{t.profile.verifiedAccount}
            </span>
          </div>

          {/* 11 Separate Profile Fields Display Matrix */}
          <div className="mt-6 grid gap-y-6 gap-x-8 sm:grid-cols-3 text-sm">
            {/* Ismi */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t.profile.firstName}</p>
              <p className="mt-1 font-bold text-foreground truncate">{displayFirstName}</p>
            </div>

            {/* Familiyasi */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t.profile.lastName}</p>
              <p className="mt-1 font-bold text-foreground truncate">{displayLastName}</p>
            </div>

            {/* Otasining ismi */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t.profile.middleName}</p>
              <p className="mt-1 font-bold text-foreground truncate">{displayMiddleName}</p>
            </div>

            {/* Tug'ilgan sana */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <Calendar className="size-3 text-muted-foreground" /> {t.profile.birthDate}
              </p>
              <p className="mt-1 font-semibold text-foreground">{displayBirthDate}</p>
            </div>

            {/* Email */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <Mail className="size-3 text-muted-foreground" /> {t.profile.email}
              </p>
              <p className="mt-1 font-semibold text-foreground truncate">{user.email || "—"}</p>
            </div>

            {/* Telefon raqam */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <Phone className="size-3 text-muted-foreground" /> {t.profile.phone}
              </p>
              <p className="mt-1 font-semibold text-foreground font-mono">{user.phone || "—"}</p>
            </div>

            {/* PINFL / ID */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <CreditCard className="size-3 text-muted-foreground" /> {t.profile.pinflOrId}
              </p>
              <p className="mt-1 font-mono font-bold text-foreground truncate">{displayPinfl}</p>
            </div>

            {/* Davlat */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <Globe className="size-3 text-muted-foreground" /> {t.profile.country}
              </p>
              <p className="mt-1 font-semibold text-foreground">{displayCountry}</p>
            </div>

            {/* Viloyat */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <MapPin className="size-3 text-muted-foreground" /> {t.profile.region}
              </p>
              <p className="mt-1 font-semibold text-foreground">{displayRegion}</p>
            </div>

            {/* Tuman */}
            <div className="p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <MapPin className="size-3 text-muted-foreground" /> {t.profile.district}
              </p>
              <p className="mt-1 font-semibold text-foreground">{displayDistrict}</p>
            </div>

            {/* Manzil */}
            <div className="sm:col-span-2 p-2.5 rounded-xl bg-muted/40 border border-border/70">
              <p className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                <MapPin className="size-3 text-muted-foreground" /> {t.profile.address}
              </p>
              <p className="mt-1 font-semibold text-foreground">{displayAddress}</p>
            </div>
          </div>

          <div className="mt-8 pt-6 border-t border-border/70 flex flex-wrap items-center justify-between gap-3">
            {user.role === "ADMIN" ? (
              <Button
                className="bg-primary hover:bg-primary/90 text-primary-foreground px-5 py-2.5 rounded-lg text-xs font-semibold shadow-xs flex items-center gap-2"
                onClick={openEditProfile}
              >
                <Pencil className="size-3.5" />
                {t.profile.editProfileButton}
              </Button>
            ) : (
              <p className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                <Lock className="size-3.5" />{tr("Profil ma’lumotlarini faqat administrator o‘zgartira oladi.")}</p>
            )}

          </div>
        </div>
      </div>

      {user.role === "TEACHER" && <MyCertificates userId={user.id} />}

      {/* Comprehensive Edit Profile Details Dialog with All Individual Fields */}
      {user.role === "ADMIN" && <Dialog open={editProfileOpen} onOpenChange={setEditProfileOpen}>
        <DialogContent className="sm:max-w-2xl bg-card max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-primary">
              <Pencil className="size-5" />{" "}{tr("Barcha profil ma’lumotlarini tahrirlash")}</DialogTitle>
            <DialogDescription>{tr("Har bir shaxsiy va manzil ma’lumotingizni alohida tahrirlang va saqlang.")}</DialogDescription>
          </DialogHeader>

          <form className="space-y-5" onSubmit={submitEditProfile} noValidate>
            {fieldError && (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-[0.8125rem] font-medium text-destructive">
                {fieldError.message}
              </p>
            )}
            {/* 1-Bo'lim: F.I.Sh. va Tug'ilgan sana */}
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
              <p className="text-xs font-bold text-primary uppercase tracking-wider">{tr("1. Shaxsiy Ma’lumotlar")}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="edit-firstName" className="text-xs font-semibold">{tr("Ismi")}</Label>
                  <Input
                    id="edit-firstName"
                    aria-invalid={invalid("firstName")}
                    maxLength={PROFILE_LIMITS.name}
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                    placeholder={tr("Masalan: MUHAMMADSIDDIQ")}
                    className="bg-card border-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-lastName" className="text-xs font-semibold">{tr("Familiyasi")}</Label>
                  <Input
                    id="edit-lastName"
                    aria-invalid={invalid("lastName")}
                    maxLength={PROFILE_LIMITS.name}
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder={tr("Masalan: ABDUQAHHAROV")}
                    className="bg-card border-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-middleName" className="text-xs font-semibold">{tr("Otasining ismi")}</Label>
                  <Input
                    id="edit-middleName"
                    aria-invalid={invalid("middleName")}
                    maxLength={PROFILE_LIMITS.name}
                    value={middleName}
                    onChange={(e) => setMiddleName(e.target.value)}
                    placeholder={tr("Masalan: ELMUROD O'G'LI")}
                    className="bg-card border-input"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 pt-2">
                <div className="space-y-1">
                  <Label htmlFor="edit-birthDate" className="text-xs font-semibold">{tr("Tug‘ilgan sana")}</Label>
                  <Input
                    id="edit-birthDate"
                    type="date"
                    aria-invalid={invalid("birthDate")}
                    max={new Date().toISOString().slice(0, 10)}
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="bg-card border-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-pinfl" className="text-xs font-semibold">{tr("PINFL / JShShIR (ixtiyoriy)")}</Label>
                  <Input
                    id="edit-pinfl"
                    aria-invalid={invalid("pinfl")}
                    value={pinfl}
                    onChange={(e) => setPinfl(e.target.value.replace(/\D/g, ""))}
                    placeholder={tr("14 raqamli JShShIR")}
                    inputMode="numeric"
                    maxLength={14}
                    className="bg-card border-input font-mono text-xs"
                  />
                </div>
              </div>
            </div>

            {/* 2-Bo'lim: Aloqa ma'lumotlari */}
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
              <p className="text-xs font-bold text-primary uppercase tracking-wider">{tr("2. Aloqa Ma’lumotlari")}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="edit-phone" className="text-xs font-semibold">{tr("Telefon raqam")}</Label>
                  <Input
                    id="edit-phone"
                    aria-invalid={invalid("phone")}
                    maxLength={PROFILE_LIMITS.phone}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+998 70 013 22 17"
                    className="bg-card border-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-email" className="text-xs font-semibold">{tr("Email pochta")}</Label>
                  <Input
                    id="edit-email"
                    aria-invalid={invalid("email")}
                    maxLength={PROFILE_LIMITS.email}
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={tr("example@gmail.com")}
                    className="bg-card border-input"
                  />
                </div>
              </div>
            </div>

            {/* 3-Bo'lim: Yashash manzili */}
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-3">
              <p className="text-xs font-bold text-primary uppercase tracking-wider">{tr("3. Hudud va Manzil")}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="edit-country" className="text-xs font-semibold">{tr("Davlat")}</Label>
                  <Input
                    id="edit-country"
                    aria-invalid={invalid("country")}
                    maxLength={PROFILE_LIMITS.place}
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder={tr("O‘zbekiston")}
                    className="bg-card border-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-region" className="text-xs font-semibold">{tr("Viloyat / Shahar")}</Label>
                  <Input
                    id="edit-region"
                    aria-invalid={invalid("region")}
                    maxLength={PROFILE_LIMITS.place}
                    value={region}
                    onChange={(e) => setRegion(e.target.value)}
                    placeholder={tr("Toshkent shahri")}
                    className="bg-card border-input"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="edit-district" className="text-xs font-semibold">{tr("Tuman")}</Label>
                  <Input
                    id="edit-district"
                    aria-invalid={invalid("district")}
                    maxLength={PROFILE_LIMITS.place}
                    value={district}
                    onChange={(e) => setDistrict(e.target.value)}
                    placeholder={tr("Yunusobod tumani")}
                    className="bg-card border-input"
                  />
                </div>
              </div>
              <div className="space-y-1 pt-1">
                <Label htmlFor="edit-address" className="text-xs font-semibold">{tr("To‘liq manzil")}</Label>
                <Input
                  id="edit-address"
                  aria-invalid={invalid("address")}
                  maxLength={PROFILE_LIMITS.address}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder={tr("Ko‘cha, uy, xonadon yoki o‘quv binosi")}
                  className="bg-card border-input"
                />
              </div>
            </div>

            {/* 4-Bo'lim: Lavozim (Staff/Admin) */}
            <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2">
                <p className="text-xs font-bold text-primary uppercase tracking-wider">{tr("4. Lavozim va Rol")}</p>
                <div className="space-y-1">
                  <Label htmlFor="edit-position" className="text-xs font-semibold">{tr("Lavozim")}</Label>
                  <Input
                    id="edit-position"
                    aria-invalid={invalid("position")}
                    maxLength={PROFILE_LIMITS.position}
                    value={position}
                    onChange={(e) => setPosition(e.target.value)}
                    placeholder={tr("Bosh Administrator")}
                    className="bg-card border-input"
                  />
                </div>
            </div>

            <DialogFooter className="pt-3 border-t border-border/70 flex items-center justify-between gap-2">
              <Button type="button" variant="outline" onClick={() => setEditProfileOpen(false)}>
                {t.common.cancel}
              </Button>
              <Button type="submit" disabled={savingProfile} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                {savingProfile ? t.common.saving : tr("Barcha ma’lumotlarni saqlash")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>}

      {/* Password Change Dialog */}
      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent className="sm:max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-primary">
              <KeyRound className="size-5" />{t.profile.changePasswordModalTitle}
            </DialogTitle>
            <DialogDescription>
              {t.profile.changePasswordModalDesc}
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={submitPassword}>
            <div className="space-y-2">
              <Label htmlFor="currentPassword">{t.profile.currentPassword}</Label>
              <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required className="bg-muted border-input" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="newPassword">{t.profile.newPassword}</Label>
              <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" required className="bg-muted border-input" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirmPassword">{t.profile.confirmNewPassword}</Label>
              <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required className="bg-muted border-input" />
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setPasswordOpen(false)}>{t.common.cancel}</Button>
              <Button type="submit" disabled={savingPassword} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                {savingPassword ? t.common.saving : t.common.save}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
