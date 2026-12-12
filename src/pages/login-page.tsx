import { isStrongPassword, passwordRequirement } from "../../shared/password-policy"
import { useEffect, useState, type FormEvent, type KeyboardEvent } from "react"
import { AlertTriangle, Eye, EyeOff, Info, LockKeyhole } from "lucide-react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { safeReturnPath } from "@/auth/navigation"
import { BrandMark } from "@/components/shared/brand-mark"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useTranslation } from "@/i18n/language-context"
import { useShellTranslation } from "@/i18n/shell-translations"
import { GovUtilityBar } from "@/layout/gov-utility-bar"
import { api, ApiError } from "@/lib/api"

import { tr } from "../../shared/text"
type SetupStatus = { initialized: boolean; setupReady?: boolean }

type SetupForm = {
  setupKey: string
  schoolName: string
  fullName: string
  username: string
  password: string
  confirmPassword: string
}

const initialSetupForm: SetupForm = {
  setupKey: "",
  schoolName: "INTILSCHOOL",
  fullName: "",
  username: "admin",
  password: "",
  confirmPassword: "",
}

export function LoginPage() {
  const { login } = useAuth()
  const { t } = useTranslation()
  const s = useShellTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [showPassword, setShowPassword] = useState(false)
  const [capsLock, setCapsLock] = useState(false)
  const [status, setStatus] = useState<SetupStatus | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  // Tasdiqlash kodi maydoni — O‘CHIRILGAN (ikki bosqichli himoya kerak emas); kod yuborilmaydi.
  const [otp] = useState("")
  const [submitted, setSubmitted] = useState(false)
  const [formError, setFormError] = useState("")
  const [ambiguousSchools, setAmbiguousSchools] = useState<Array<{ id: string; name: string }> | null>(null)
  const [selectedSchoolId, setSelectedSchoolId] = useState("")
  const [setupForm, setSetupForm] = useState<SetupForm>(initialSetupForm)

  useEffect(() => {
    document.title = `${s.login.heading} — INTILSCHOOL`
  }, [s.login.heading])

  useEffect(() => {
    api<SetupStatus>("/setup/status")
      .then(setStatus)
      .catch(() => setStatus({ initialized: true }))
  }, [])

  // A revealed password must not stay on screen if the viewer walks away.
  useEffect(() => {
    if (!showPassword) return
    const timer = window.setTimeout(() => setShowPassword(false), 10_000)
    return () => window.clearTimeout(timer)
  }, [showPassword])

  function trackCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    setCapsLock(event.getModifierState("CapsLock"))
  }

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitted(true)
    setFormError("")
    if (!username.trim() || !password.trim()) return

    setSubmitting(true)
    try {
      const user = await login(username.trim(), password, otp, selectedSchoolId || undefined)
      const from = safeReturnPath((location.state as { from?: unknown } | null)?.from)
      navigate(user.mustChangePassword ? "/change-password" : from, { replace: true })
    } catch (error) {
      const message = error instanceof ApiError ? error.message : t.common.errorOccurred
      if (error instanceof ApiError && error.code === "AMBIGUOUS_SCHOOL") {
        if (Array.isArray(error.details) && error.details.length) {
          setAmbiguousSchools(error.details as Array<{ id: string; name: string }>)
        }
      }
      setFormError(message)
      // The password is cleared for safety; the "required" hint must not then
      // claim the person never typed one — the real reason is shown above.
      setPassword("")
      setSubmitted(false)
      document.getElementById("login-password")?.focus()
      toast.error(message)
    } finally {
      setSubmitting(false)
    }
  }

  function updateSetupField(field: keyof SetupForm, value: string) {
    setSetupForm((current) => ({ ...current, [field]: value }))
  }

  async function submitSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (setupForm.password !== setupForm.confirmPassword) {
      toast.error(t.login.passwordMismatch)
      return
    }

    if (!isStrongPassword(setupForm.password)) { toast.error(passwordRequirement); return }
    setSubmitting(true)
    try {
      await api("/setup/initialize", {
        method: "POST",
        body: JSON.stringify({
          setupKey: setupForm.setupKey,
          schoolName: setupForm.schoolName,
          fullName: setupForm.fullName,
          username: setupForm.username,
          password: setupForm.password,
        }),
      })
      setUsername(setupForm.username.trim())
      setStatus({ initialized: true })
      setSetupForm(initialSetupForm)
      toast.success(tr("Birinchi administrator yaratildi. Endi login va parolingiz bilan kiring."))
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t.common.errorOccurred)
    } finally {
      setSubmitting(false)
    }
  }

  const setupMode = status?.initialized === false
  const usernameMissing = submitted && !username.trim()
  const passwordMissing = submitted && !password.trim()

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <a href="#login-form" className="skip-link">{s.skipToContent}</a>
      <div className="gov-stripe" aria-hidden="true" />
      <GovUtilityBar />
      <div className="mx-auto w-full max-w-7xl px-6 pt-5">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-semibold text-muted-foreground transition-colors hover:text-primary">
          ← {tr('Maktab bosh sahifasiga qaytish')}
        </Link>
      </div>

      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:py-12">
        <div className="w-full max-w-md">
          <section className="min-w-0 border-y border-border bg-card px-5 py-7 sm:px-8 sm:py-9">
            <div className="mb-6"><BrandMark /></div>
            <h1 className="school-section-title text-foreground">
              {setupMode ? t.login.createFirstAdmin : s.login.heading}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {setupMode ? t.login.oneTimeSetup : s.login.subheading}
            </p>

            {setupMode ? (
              <form id="login-form" className="mt-7 min-w-0 space-y-4" onSubmit={submitSetup}>
                {status.setupReady === false && (
                  <div role="alert" className="flex gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-[0.8125rem] leading-5 text-destructive">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    <p><strong>{tr("SETUP_KEY sozlanmagan.")}</strong>{" "}{tr("Linux serverda uni /etc/intilschool/env fayliga yozib, xizmatni qayta ishga tushiring (Netlify’da — Environment Variables ichiga kiritib, qayta deploy qiling).")}</p>
                  </div>
                )}
                <SetupInput id="setup-key" label={t.login.setupKey} type="password" value={setupForm.setupKey} onChange={(value) => updateSetupField("setupKey", value)} autoComplete="off" minLength={16} />
                <SetupInput id="setup-school" label={t.login.schoolName} value={setupForm.schoolName} onChange={(value) => updateSetupField("schoolName", value)} minLength={3} maxLength={160} />
                <SetupInput id="setup-full-name" label={t.login.adminFullName} value={setupForm.fullName} onChange={(value) => updateSetupField("fullName", value)} autoComplete="name" minLength={3} maxLength={120} />
                <SetupInput id="setup-username" readOnly label={t.login.adminUsername} value={setupForm.username} onChange={(value) => updateSetupField("username", value)} autoComplete="username" minLength={3} maxLength={50} pattern="[a-zA-Z0-9._-]+" />
                <div className="space-y-1.5">
                  <Label htmlFor="setup-password" className="text-[0.8125rem] font-semibold">{t.login.strongPassword}</Label>
                  <PasswordInput id="setup-password" value={setupForm.password} onChange={(value) => updateSetupField("password", value)} autoComplete="new-password" shown={showPassword} onToggle={() => setShowPassword(!showPassword)} onKey={trackCapsLock} labels={t.login} minLength={12} maxLength={72} describedBy="setup-password-hint" />
                  <p id="setup-password-hint" className="text-xs leading-5 text-muted-foreground">{passwordRequirement}</p>
                </div>
                <SetupInput id="setup-confirm-password" label={t.login.confirmPassword} type="password" value={setupForm.confirmPassword} onChange={(value) => updateSetupField("confirmPassword", value)} autoComplete="new-password" minLength={12} maxLength={72} />
                {capsLock && <CapsLockNotice text={s.login.capsLock} />}
                <Button type="submit" size="lg" disabled={submitting || status.setupReady === false} className="w-full">
                  {submitting ? t.login.submitting : t.login.launchPlatform}
                </Button>
              </form>
            ) : (
              <>
              <form id="login-form" className="mt-7 min-w-0 space-y-5" onSubmit={submitLogin} noValidate aria-describedby={formError ? "login-error" : undefined}>
                {formError && (
                  <div id="login-error" role="alert" className="flex gap-3 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-[0.8125rem] font-medium leading-5 text-destructive">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{formError}
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="login-username" className="text-[0.8125rem] font-semibold">{t.login.loginLabel}</Label>
                  <Input
                    id="login-username"
                    type="text"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={50}
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    onKeyUp={trackCapsLock}
                    placeholder={t.login.loginPlaceholder}
                    className="h-11 rounded-md border-input focus-visible:ring-2 focus-visible:ring-primary/20"
                    aria-invalid={usernameMissing || undefined}
                    aria-describedby={usernameMissing ? "login-username-error" : undefined}
                    required
                  />
                  {usernameMissing && <p id="login-username-error" className="text-xs font-semibold text-destructive">{t.login.loginRequired}</p>}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="login-password" className="text-[0.8125rem] font-semibold">{t.login.passwordLabel}</Label>
                  <PasswordInput
                    id="login-password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                    placeholder={t.login.passwordPlaceholder}
                    shown={showPassword}
                    onToggle={() => setShowPassword(!showPassword)}
                    onKey={trackCapsLock}
                    labels={t.login}
                    maxLength={256}
                    invalid={passwordMissing}
                    describedBy={passwordMissing ? "login-password-error" : undefined}
                  />
                  {passwordMissing && <p id="login-password-error" className="text-xs font-semibold text-destructive">{t.login.passwordRequired}</p>}
                  {capsLock && <CapsLockNotice text={s.login.capsLock} />}
                </div>

                {ambiguousSchools && ambiguousSchools.length > 0 && (
                  <div className="space-y-1.5">
                    <Label htmlFor="login-school" className="text-[0.8125rem] font-semibold">{tr("Maktabni tanlang")}</Label>
                    <select
                      id="login-school"
                      value={selectedSchoolId}
                      onChange={(event) => setSelectedSchoolId(event.target.value)}
                      required
                      className="flex h-11 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20"
                    >
                      <option value="">{tr("Tanlang")}</option>
                      {ambiguousSchools.map((school) => (
                        <option key={school.id} value={school.id}>{school.name}</option>
                      ))}
                    </select>
                  </div>
                )}

                <Button type="submit" size="lg" disabled={submitting} className="h-11 w-full rounded-md text-sm font-semibold">
                  <LockKeyhole aria-hidden="true" />{submitting ? t.login.submitting : t.login.submitButton}
                </Button>

                <div className="flex gap-3 rounded-xl border border-border/80 bg-muted/60 p-3.5 text-xs leading-relaxed text-muted-foreground">
                  <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <p><span className="font-semibold text-foreground">{s.login.authorizedOnly}</span> {s.login.help}</p>
                </div>
              </form>
              </>
            )}
          </section>
        </div>
      </main>

      <footer className="border-t border-border bg-card px-4 py-4 text-center text-xs text-muted-foreground">© {new Date().getFullYear()} INTILSCHOOL · {s.portalName}</footer>
    </div>
  )
}

function CapsLockNotice({ text }: { text: string }) {
  return (
    <p role="status" className="inline-flex items-center gap-1.5 text-xs font-semibold text-warning">
      <AlertTriangle className="size-3.5" aria-hidden="true" />{text}
    </p>
  )
}

type PasswordInputProps = {
  id: string
  value: string
  onChange: (value: string) => void
  autoComplete: string
  placeholder?: string
  shown: boolean
  onToggle: () => void
  onKey: (event: KeyboardEvent<HTMLInputElement>) => void
  labels: { showPassword: string; hidePassword: string }
  minLength?: number
  maxLength?: number
  invalid?: boolean
  describedBy?: string
}

function PasswordInput({ id, value, onChange, autoComplete, placeholder, shown, onToggle, onKey, labels, minLength, maxLength, invalid, describedBy }: PasswordInputProps) {
  return (
    <div className="relative">
      <Input
        id={id}
        type={shown ? "text" : "password"}
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyUp={onKey}
        onKeyDown={onKey}
        placeholder={placeholder}
        className="h-11 pr-11"
        minLength={minLength}
        maxLength={maxLength}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        required
      />
      <button
        type="button"
        onClick={onToggle}
        className="absolute right-1.5 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
        aria-label={shown ? labels.hidePassword : labels.showPassword}
        aria-pressed={shown}
        aria-controls={id}
      >
        {shown ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
      </button>
    </div>
  )
}

type SetupInputProps = {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  type?: "text" | "password"
  autoComplete?: string
  minLength?: number
  maxLength?: number
  readOnly?: boolean
  pattern?: string
}

function SetupInput({ id, label, value, onChange, type = "text", ...inputProps }: SetupInputProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[0.8125rem] font-semibold">{label}</Label>
      <Input id={id} type={type} value={value} onChange={(event) => onChange(event.target.value)} className="h-11" required {...inputProps} />
    </div>
  )
}
