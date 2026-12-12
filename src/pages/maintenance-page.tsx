import { useState } from "react"
import { Construction, RefreshCw, ShieldCheck } from "lucide-react"

import { useAuth } from "@/auth/auth-context"
import { BrandMark } from "@/components/shared/brand-mark"
import { Button } from "@/components/ui/button"
import { GovUtilityBar } from "@/layout/gov-utility-bar"

import { tr } from "../../shared/text"
export function MaintenancePage() {
  const { maintenance, retryMaintenance, openAdminLogin } = useAuth()
  const [checking, setChecking] = useState(false)

  async function retry() {
    setChecking(true)
    try {
      await retryMaintenance()
    } finally {
      setChecking(false)
    }
  }

  return (
    <div className="flex min-h-svh flex-col bg-background">
      <div className="gov-stripe" aria-hidden="true" />
      <GovUtilityBar />
      <main className="grid flex-1 place-items-center px-4 py-10">
        <section className="w-full max-w-xl overflow-hidden rounded-lg border border-border bg-card shadow-[var(--shadow-float)]">
          <div className="border-l-4 border-warning p-6 sm:p-9">
            <BrandMark />
            <div className="mt-8 flex items-center gap-3">
              <span className="grid size-11 place-items-center rounded-md bg-warning-soft text-warning"><Construction className="size-6" aria-hidden="true" /></span>
              <p className="text-xs font-bold uppercase tracking-[0.08em] text-warning">{tr("Texnik xizmat rejimi")}</p>
            </div>
            <h1 className="mt-4 text-2xl font-bold tracking-[-0.02em] text-foreground sm:text-3xl">{tr("Platforma vaqtincha to‘xtatilgan")}</h1>
            <p role="status" className="mt-3 text-sm leading-6 text-muted-foreground">
              {maintenance?.message ?? tr("Platformada texnik ishlar olib borilmoqda. Iltimos, birozdan keyin qayta urinib ko‘ring.")}
            </p>

            <div className="mt-6 flex items-start gap-3 rounded-md border border-border bg-muted p-4 text-[0.8125rem] leading-5 text-foreground">
              <ShieldCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
              <p>{tr("Ma’lumotlaringiz xavfsiz. Texnik ishlar tugagach mavjud login va parolingiz bilan davom etasiz.")}</p>
            </div>

            <div className="mt-7 flex flex-col gap-2 sm:flex-row">
              <Button size="lg" onClick={() => void retry()} disabled={checking} className="flex-1">
                <RefreshCw className={checking ? "animate-spin" : ""} aria-hidden="true" />{checking ? tr("Tekshirilmoqda...") : tr("Qayta tekshirish")}
              </Button>
              <Button size="lg" variant="outline" onClick={openAdminLogin} className="flex-1">{tr("Administrator kirishi")}</Button>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
