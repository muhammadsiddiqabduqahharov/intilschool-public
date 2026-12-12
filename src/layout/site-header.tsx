import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Building2, Check, ChevronsUpDown, LogOut, Menu, Plus, Search, ShieldCheck, UserRound } from "lucide-react"
import { Link, useLocation, useNavigate } from "react-router-dom"
import { toast } from "sonner"

import { HOME_PATH } from "@/app/navigation"
import { useAuth } from "@/auth/auth-context"
import { PRIMARY_SCHOOL, switchActiveSchool } from "@/components/school-selector"
import { BrandMark } from "@/components/shared/brand-mark"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { NotificationBell } from "@/features/notifications/notification-bell"
import { useTranslation } from "@/i18n/language-context"
import { useShellTranslation } from "@/i18n/shell-translations"
import { SidebarNav } from "@/layout/sidebar-nav"
import { api } from "@/lib/api"

import { tr } from "../../shared/text"
export function SiteHeader({ onOpenSearch }: { onOpenSearch: () => void }) {
  const { user, logout } = useAuth()
  const { t } = useTranslation()
  const s = useShellTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const schoolDirectory = useQuery({
    queryKey: ["school-directory"],
    queryFn: () => api<{ schools: Array<{ id: string; name: string }> }>("/schools/available"),
    enabled: Boolean(user?.isGlobalAdmin),
    staleTime: 60_000,
  })
  if (!user) return null

  const initials = user.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()
  const roleLabel = user.isSuperAdmin ? tr("Super admin") : t.roles[user.role] || user.role
  const activeSchoolId = user.schoolId || PRIMARY_SCHOOL
  const activeSchoolLabel = user.schoolShortName
    || user.schoolName
    || schoolDirectory.data?.schools.find((item) => item.id === activeSchoolId)?.name
    || tr("Maktab")

  return (
    <header className="site-header sticky top-0 z-30 border-b border-border">
      <div className="mx-auto flex h-full max-w-[1680px] items-center gap-2 px-4 sm:gap-3 sm:px-6 lg:px-8">
        <Sheet open={mobileNavOpen} onOpenChange={setMobileNavOpen}>
          <SheetTrigger asChild>
            <Button variant="ghost" size="icon" className="-ml-2 lg:hidden" aria-label={s.openMenu}>
              <Menu className="size-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-[18.5rem] gap-0 overflow-y-auto bg-sidebar p-0">
            <SheetHeader className="border-b border-border p-4 pr-12 text-left">
              <SheetTitle><BrandMark /></SheetTitle>
              <SheetDescription className="sr-only">{s.mainMenu}</SheetDescription>
            </SheetHeader>
            <div className="px-3 py-2"><SidebarNav onNavigate={() => setMobileNavOpen(false)} /></div>
          </SheetContent>
        </Sheet>

        <Link to={HOME_PATH} className="min-w-0 rounded-md" aria-label={`INTILSCHOOL — ${s.home}`}>
          <span className="hidden sm:block"><BrandMark /></span>
          <span className="flex items-center gap-2 sm:hidden"><BrandMark compact /><span className="text-sm font-extrabold tracking-[0.04em] text-primary">INTILSCHOOL</span></span>
        </Link>

        {user.isGlobalAdmin ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={tr("Maktabni almashtirish")}
                className="flex h-9 max-w-44 items-center gap-1.5 rounded-md border border-primary/25 bg-primary/5 px-2.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/10 sm:max-w-56"
              >
                <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{activeSchoolLabel}</span>
                <ChevronsUpDown className="size-3.5 shrink-0 opacity-70" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              <DropdownMenuLabel className="text-xs font-semibold text-muted-foreground">
                {tr("Maktablar ({count})", { count: schoolDirectory.data?.schools.length ?? 1 })}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {(schoolDirectory.data?.schools ?? []).map((school) => {
                const active = school.id === activeSchoolId
                return (
                  <DropdownMenuItem
                    key={school.id}
                    onSelect={() => {
                      if (!active) switchActiveSchool(school.id, location.pathname === "/school" ? "/school" : "/dashboard")
                    }}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="truncate">{school.name}</span>
                    {active && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                  </DropdownMenuItem>
                )
              })}
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => navigate("/school")}>
                <Plus className="size-4" />
                {tr("Maktablar boshqaruvi")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <div className="hidden h-9 max-w-52 items-center gap-1.5 rounded-md border border-border bg-muted/60 px-2.5 text-xs font-semibold text-foreground sm:flex">
            <Building2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span className="truncate">{activeSchoolLabel}</span>
          </div>
        )}

        <div className="flex-1" />

        <button
          type="button"
          onClick={onOpenSearch}
          className="header-search hidden h-10 w-72 items-center gap-2 rounded-md border border-input bg-card px-3 text-sm text-muted-foreground md:flex xl:w-96"
        >
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1 truncate text-left">{s.searchPlaceholder}</span>
          <kbd className="rounded-sm border border-border bg-muted px-1.5 py-0.5 font-sans text-[0.6875rem] font-semibold">{tr("Ctrl K")}</kbd>
        </button>
        <Button variant="ghost" size="icon" className="md:hidden" onClick={onOpenSearch} aria-label={s.search}>
          <Search className="size-5" />
        </Button>

        <NotificationBell />

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="flex items-center gap-2.5 rounded-md p-1 text-left transition-colors hover:bg-muted sm:pr-2.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-primary text-xs font-bold text-primary-foreground" aria-hidden="true">{initials}</span>
              <span className="hidden leading-tight sm:block">
                <span className="block max-w-44 truncate text-[0.8125rem] font-semibold text-foreground">{user.fullName}</span>
                <span className="block text-xs text-muted-foreground">{roleLabel}</span>
              </span>
              <span className="sr-only">{user.fullName}, {roleLabel}</span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel className="font-normal">
              <span className="block truncate text-sm font-semibold text-foreground">{user.fullName}</span>
              <span className="block truncate font-mono text-xs text-muted-foreground">@{user.username} · {roleLabel}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => navigate("/profile")}><UserRound />{t.header.myProfile}</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => navigate("/security")}><ShieldCheck />{t.nav.links.security}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void logout().catch((error: Error) => toast.error(error.message))}>
              <LogOut />{t.header.logout}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  )
}
