import { isStrongPassword, passwordRequirement } from "../../shared/password-policy"
import { useState, type FormEvent } from "react"
import { KeyRound } from "lucide-react"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { BrandMark } from "@/components/shared/brand-mark"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { GovUtilityBar } from "@/layout/gov-utility-bar"
import { api, ApiError } from "@/lib/api"

import { tr } from "../../shared/text"
export function ChangePasswordPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [submitting, setSubmitting] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const newPassword = String(form.get("newPassword"))
    if (newPassword !== String(form.get("confirmPassword"))) {
      toast.error("Yangi parollar bir xil emas.")
      return
    }
    if (!isStrongPassword(newPassword)) { toast.error(passwordRequirement); return }
    setSubmitting(true)
    try {
      await api("/auth/change-password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: form.get("currentPassword"), newPassword }),
      })
      await logout()
      toast.success(tr("Parol yangilandi. Yangi parol bilan qayta kiring."))
      navigate("/login", { replace: true })
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : tr("Parol yangilanmadi."))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <div className="gov-stripe" aria-hidden="true" />
      <GovUtilityBar />
      <main className="grid flex-1 place-items-center px-4 py-10">
        <div className="w-full max-w-md">
          <div className="mb-6 flex justify-center"><BrandMark /></div>
          <section className="overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-float)]">
            <div className="border-b border-border bg-muted px-6 py-5">
              <div className="flex items-center gap-3">
                <span className="grid size-10 place-items-center rounded-md bg-primary text-primary-foreground"><KeyRound className="size-5" aria-hidden="true" /></span>
                <div>
                  <h1 className="text-lg font-bold text-foreground">{tr("Vaqtinchalik parolni almashtiring")}</h1>
                  <p className="text-[0.8125rem] text-muted-foreground">{tr("{fullName}, xavfsizlik uchun shaxsiy yangi parol o‘rnating.", { fullName: user?.fullName })}</p>
                </div>
              </div>
            </div>
            <form className="space-y-4 p-6" onSubmit={submit}>
              <PasswordField id="currentPassword" label={tr("Amaldagi vaqtinchalik parol")} autoComplete="current-password" />
              <PasswordField id="newPassword" label={tr("Yangi shaxsiy parol")} autoComplete="new-password" describedBy="password-policy" />
              <PasswordField id="confirmPassword" label={tr("Yangi parolni takrorlang")} autoComplete="new-password" />
              <p id="password-policy" className="rounded-md border border-border bg-muted p-3 text-xs leading-5 text-muted-foreground">{passwordRequirement}</p>
              <Button size="lg" className="w-full" disabled={submitting}>
                {submitting ? tr("Saqlanmoqda…") : tr("Parolni saqlash")}
              </Button>
            </form>
          </section>
        </div>
      </main>
    </div>
  )
}

function PasswordField({ id, label, autoComplete, describedBy }: { id: string; label: string; autoComplete: string; describedBy?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[0.8125rem] font-semibold">{label}</Label>
      <Input id={id} name={id} type="password" autoComplete={autoComplete} maxLength={256} required className="h-11" aria-describedby={describedBy} />
    </div>
  )
}
