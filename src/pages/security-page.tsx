import { /* useState, — O‘CHIRILGAN (ikki bosqichli himoya kerak emas) */ type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { /* AlertTriangle, CheckCircle2, Copy, KeyRound, — O‘CHIRILGAN (ikki bosqichli himoya kerak emas) */ LogOut, Monitor, ShieldCheck, Smartphone } from "lucide-react"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { Button } from "@/components/ui/button"
// import { Input } from "@/components/ui/input" — O‘CHIRILGAN (ikki bosqichli himoya kerak emas)
import { Skeleton } from "@/components/ui/skeleton"
import { describeDevice } from "@/lib/device-name"
import { api, getErrorMessage } from "@/lib/api"
import { formatDateTimeValue } from "@/lib/format"

import { tr } from "../../shared/text"
type Session = { id: string; userAgent: string; ip: string; lastSeenAt: string; current: boolean }

function Card({ icon: Icon, title, description, badge, children }: { icon: typeof ShieldCheck; title: string; description: string; badge?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-lg border border-border/80 bg-card shadow-[var(--shadow-card)]">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-secondary text-primary ring-1 ring-primary/10"><Icon className="size-4" aria-hidden="true" /></span>
          <div className="min-w-0"><h2 className="font-bold tracking-tight">{title}</h2><p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p></div>
        </div>
        {badge}
      </header>
      <div className="p-5">{children}</div>
    </section>
  )
}

// O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
// function Step({ number, title, done, active, children }: { number: number; title: string; done: boolean; active: boolean; children?: ReactNode }) {
//   return (
//     <li className="relative flex gap-3 pb-5 last:pb-0">
//       <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ring-1 ${done ? "bg-emerald-500 text-white ring-emerald-500" : active ? "bg-primary text-primary-foreground ring-primary" : "bg-muted text-muted-foreground ring-border"}`}>
//         {done ? <CheckCircle2 className="size-4" aria-hidden="true" /> : number}
//       </span>
//       <div className="min-w-0 flex-1">
//         <p className={`text-sm font-semibold ${active || done ? "text-foreground" : "text-muted-foreground"}`}>{title}</p>
//         {active && children && <div className="mt-3 space-y-3">{children}</div>}
//       </div>
//     </li>
//   )
// }

// O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
// function copy(text: string) {
//   navigator.clipboard.writeText(text).then(() => toast.success(tr("Nusxalandi."))).catch(() => toast.error("Nusxalab bo‘lmadi."))
// }

export function SecurityPage() {
  const { logout /* , user, refresh — O‘CHIRILGAN (ikki bosqichli himoya kerak emas) */ } = useAuth()
  const cache = useQueryClient()
  // O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
  // const [password, setPassword] = useState("")
  // const [code, setCode] = useState("")
  // const [secret, setSecret] = useState("")
  // const [recovery, setRecovery] = useState<string[]>([])
  // O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
  // const admin = user?.role === "ADMIN"
  // O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
  // const mfa = useQuery({ queryKey: ["mfa"], queryFn: () => api<{ enabled: boolean; configured: boolean }>("/account/mfa"), enabled: admin })
  const sessions = useQuery({ queryKey: ["sessions"], queryFn: () => api<{ sessions: Session[] }>("/account/sessions") })
  // O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
  // const enrollment = useMutation({
    // mutationFn: (action: "begin" | "confirm") => api<{ secret?: string; recoveryCodes?: string[] }>("/account/mfa", { method: "POST", body: JSON.stringify({ action, currentPassword: password, code }) }),
    // onSuccess: async (data) => {
      // if (data.secret) setSecret(data.secret)
      // if (data.recoveryCodes) {
        // setRecovery(data.recoveryCodes); setSecret(""); setPassword(""); setCode("")
        // await refresh()
        // void cache.invalidateQueries({ queryKey: ["mfa"] })
      // }
    // },
    // onError: (error) => toast.error(getErrorMessage(error, tr("MFA sozlanmadi."))),
  // })
  const revoke = useMutation({
    mutationFn: (id: string) => api<{ current: boolean }>(`/account/sessions/${id}`, { method: "DELETE" }),
    onSuccess: async (data) => { if (data.current) await logout(); void cache.invalidateQueries({ queryKey: ["sessions"] }) },
    onError: (error) => toast.error(getErrorMessage(error, tr("Sessiya yopilmadi."))),
  })
  const revokeOthers = useMutation({
    mutationFn: () => api<{ closed: number }>("/account/sessions", { method: "DELETE" }),
    onSuccess: (data) => { toast.success(tr("{closed} ta boshqa qurilmadan chiqildi.", { closed: data.closed })); void cache.invalidateQueries({ queryKey: ["sessions"] }) },
    onError: (error) => toast.error(getErrorMessage(error, tr("Sessiyalar yopilmadi."))),
  })
  // O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
  // const enabled = Boolean(mfa.data?.enabled)
  const list = sessions.data?.sessions ?? []

  return (
    <>
      <PageHeader title={tr("Akkaunt xavfsizligi")} description={tr("Akkauntingizga kirilgan qurilmalar.")} />

      <div className={`mt-5 grid items-start gap-5 `}>
        {/* O‘CHIRILGAN (ikki bosqichli himoya kerak emas): qaytarish uchun izohni olib tashlang.
        {admin && (
          <Card
            icon={KeyRound}
            title={tr("Ikki bosqichli himoya")}
            description={tr("Kirishda paroldan tashqari authenticator ilovasidagi 6 xonali kod so‘raladi.")}
            badge={mfa.data && <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-semibold ${enabled ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300"}`}>{enabled ? tr("Yoqilgan") : tr("O‘chiq")}</span>}
          >
            {mfa.isError ? (
              <p role="alert" className="text-sm text-destructive">{getErrorMessage(mfa.error, tr("MFA holati yuklanmadi."))}</p>
            ) : mfa.isLoading ? (
              <div className="space-y-2" role="status" aria-label={tr("Yuklanmoqda")}><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-40" /></div>
            ) : recovery.length > 0 ? (
              <div className="space-y-3">
                <p className="flex items-start gap-2 text-sm leading-6"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" /><span><strong>{tr("Himoya yoqildi.")}</strong>{" "}{tr("Tiklash kodlarini hozir xavfsiz joyga saqlang — ular qayta ko‘rsatilmaydi va har biri bir marta ishlaydi.")}</span></p>
                <ul className="grid grid-cols-2 gap-2">
                  {recovery.map((item) => <li key={item}><code className="block rounded-lg border border-border bg-muted px-2 py-1.5 text-center text-xs tracking-wide">{item}</code></li>)}
                </ul>
                <Button variant="outline" className="w-full" onClick={() => copy(recovery.join("\n"))}><Copy />{tr("Hammasini nusxalash")}</Button>
              </div>
            ) : enabled ? (
              <p className="flex items-start gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3 text-sm leading-6 text-emerald-900 dark:text-emerald-100">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{tr("Akkauntingiz himoyalangan. Keyingi kirishda authenticator kodi so‘raladi.")}</p>
            ) : !mfa.data?.configured ? (
              <p className="flex items-start gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-sm leading-6 text-amber-900 dark:text-amber-100">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{tr("Serverda MFA shifrlash kaliti sozlanmagan. Tizim administratoriga murojaat qiling.")}</p>
            ) : (
              <ol>
                <Step number={1} title={tr("Amaldagi parolni tasdiqlang")} done={Boolean(secret)} active={!secret}>
                  <Input type="password" aria-label={tr("Amaldagi parol")} placeholder={tr("Amaldagi parol")} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} />
                  <Button disabled={!password || enrollment.isPending} onClick={() => enrollment.mutate("begin")}><KeyRound />{tr("Davom etish")}</Button>
                </Step>
                <Step number={2} title={tr("Kalitni authenticator ilovasiga qo‘shing")} done={false} active={Boolean(secret)}>
                  <p className="text-xs leading-5 text-muted-foreground">{tr("Google Authenticator, Microsoft Authenticator yoki shunga o‘xshash ilovada «Kalitni kiritish» bandini tanlang. Kalitni hech kimga bermang.")}</p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 rounded-lg border border-border bg-muted px-3 py-2 text-sm tracking-wider break-all">{secret}</code>
                    <Button size="icon" variant="outline" aria-label={tr("Kalitni nusxalash")} onClick={() => copy(secret)}><Copy /></Button>
                  </div>
                </Step>
                <Step number={3} title={tr("Ilovadagi 6 xonali kodni kiriting")} done={false} active={Boolean(secret)}>
                  <Input inputMode="numeric" aria-label={tr("6 xonali kod")} placeholder="000000" maxLength={6} autoComplete="one-time-code" value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} className="max-w-40 text-center font-mono text-lg tracking-[0.4em]" />
                  <Button disabled={code.length !== 6 || !password || enrollment.isPending} onClick={() => enrollment.mutate("confirm")}><ShieldCheck />{tr("Himoyani yoqish")}</Button>
                </Step>
              </ol>
            )}
          </Card>
        )}
        */}

        <Card icon={Monitor} title={tr("Ochiq sessiyalar")} description={tr("Tanimagan qurilmani ko‘rsangiz, sessiyani yoping va parolni almashtiring. 1 soat ishlatilmagan sessiya avtomatik yopiladi.")}>
          {list.filter((session) => !session.current).length > 0 && (
            <Button variant="destructive" size="sm" className="mb-3" disabled={revokeOthers.isPending} onClick={() => revokeOthers.mutate()}>
              <LogOut />{tr("Boshqa barcha qurilmalardan chiqish")}</Button>
          )}
          {sessions.isError && <p role="alert" className="text-sm text-destructive">{getErrorMessage(sessions.error, tr("Sessiyalar yuklanmadi."))}</p>}
          {sessions.isLoading && <div className="space-y-2" role="status" aria-label={tr("Yuklanmoqda")}><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>}
          {sessions.data && list.length === 0 && <p className="text-sm text-muted-foreground">{tr("Faol sessiya yo‘q.")}</p>}
          <ul className="divide-y divide-border/70">
            {list.map((session) => {
              const DeviceIcon = /iphone|android|mobile|ipad/i.test(session.userAgent) ? Smartphone : Monitor
              return (
                <li key={session.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${session.current ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}><DeviceIcon className="size-5" aria-hidden="true" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">
                      <span className="truncate" title={session.userAgent}>{describeDevice(session.userAgent)}</span>
                      {session.current && <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">{tr("Shu qurilma")}</span>}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-muted-foreground">{session.ip} · {formatDateTimeValue(session.lastSeenAt)}</p>
                  </div>
                  <Button size="sm" variant={session.current ? "outline" : "destructive"} disabled={revoke.isPending} onClick={() => revoke.mutate(session.id)}>
                    <LogOut />{session.current ? tr("Chiqish") : tr("Yopish")}
                  </Button>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>
    </>
  )
}
