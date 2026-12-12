import { useState } from "react"
import { AlertTriangle, ArrowRight, Bell, Check, CheckCheck, ShieldCheck } from "lucide-react"
import { Link } from "react-router-dom"

import { useAuth } from "@/auth/auth-context"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useDashboardInsights } from "@/features/dashboard/use-dashboard-insights"
import { useNotificationReadState } from "@/features/notifications/read-state"
import { useShellTranslation } from "@/i18n/shell-translations"

export function NotificationBell() {
  const { user } = useAuth()
  const s = useShellTranslation()
  const [open, setOpen] = useState(false)
  const management = user?.role === "ADMIN" || user?.role === "STAFF" || user?.role === "COORDINATOR"
  const insights = useDashboardInsights(management)
  const items = insights.data?.attention ?? []
  const read = useNotificationReadState(user?.id, items)
  if (!management) return null

  const unreadCount = read.unread.length

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={unreadCount > 0 ? `${s.notifications.title}: ${s.notifications.unread(unreadCount)}` : s.notifications.title}>
          <Bell className="size-5" />
          {unreadCount > 0 && (
            <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-destructive px-1 text-[0.625rem] font-bold leading-none text-card" aria-hidden="true">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[23rem] gap-0 p-0">
        <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <p className="text-sm font-bold text-foreground">{s.notifications.title}</p>
            <p className="text-xs text-muted-foreground" aria-live="polite">
              {items.length === 0 ? s.attention.title : unreadCount > 0 ? s.notifications.unread(unreadCount) : s.notifications.allRead}
            </p>
          </div>
          {items.length > 0 && (
            <Button variant="ghost" size="sm" className="h-8 shrink-0 px-2 text-xs text-primary" disabled={unreadCount === 0} onClick={read.markAllRead}>
              <CheckCheck aria-hidden="true" />{s.notifications.markAllRead}
            </Button>
          )}
        </div>

        {items.length === 0 ? (
          <p className="flex items-center gap-2.5 px-4 py-5 text-[0.8125rem] text-muted-foreground">
            <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden="true" />{s.notifications.empty}
          </p>
        ) : (
          <ul className="max-h-[min(24rem,60svh)] divide-y divide-border overflow-y-auto">
            {items.map((item) => {
              const unread = read.isUnread(item)
              return (
                <li key={item.code} className={`list-row flex items-stretch ${unread ? "bg-accent/40" : ""}`}>
                  <Link
                    to={item.href}
                    onClick={() => { read.markRead([item]); setOpen(false) }}
                    className="flex min-w-0 flex-1 items-start gap-3 py-3 pl-4 pr-2"
                  >
                    <span className={`mt-1.5 size-2 shrink-0 rounded-full ${unread ? "bg-primary" : "bg-transparent"}`} aria-hidden="true" />
                    <AlertTriangle className={`mt-0.5 size-4 shrink-0 ${unread ? "text-warning" : "text-muted-foreground"}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[0.8125rem] leading-5 ${unread ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                        {s.attention[item.code](item.count)}
                        {!unread && <span className="sr-only"> ({s.notifications.allRead})</span>}
                      </span>
                      <span className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-primary">
                        {s.notifications.actions[item.code]}<ArrowRight className="size-3.5" aria-hidden="true" />
                      </span>
                    </span>
                  </Link>
                  {unread && (
                    <button
                      type="button"
                      onClick={() => read.markRead([item])}
                      className="my-2 mr-2 grid size-8 shrink-0 place-items-center self-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                      aria-label={`${s.notifications.markRead}: ${s.attention[item.code](item.count)}`}
                      title={s.notifications.markRead}
                    >
                      <Check className="size-4" aria-hidden="true" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}
