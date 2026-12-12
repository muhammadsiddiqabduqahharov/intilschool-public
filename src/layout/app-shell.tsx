import { lazy, Suspense, useEffect, useLayoutEffect, useState } from "react"
import { PanelLeftClose, PanelLeftOpen } from "lucide-react"
import { Outlet, useLocation } from "react-router-dom"

import { LoadingBlock } from "@/components/shared/states"

import { findNavEntry } from "@/app/navigation"
import { useAuth } from "@/auth/auth-context"
import { IdleSessionGuard } from "@/features/session/idle-session-guard"
import { useTranslation } from "@/i18n/language-context"
import { useShellTranslation } from "@/i18n/shell-translations"
import { Breadcrumbs } from "@/layout/breadcrumbs"
import { TooltipProvider } from "@/components/ui/tooltip"

const CommandMenu = lazy(() => import("@/layout/command-menu").then((module) => ({ default: module.CommandMenu })))
import { GovUtilityBar } from "@/layout/gov-utility-bar"
import { SidebarNav } from "@/layout/sidebar-nav"
import { SiteFooter } from "@/layout/site-footer"
import { SiteHeader } from "@/layout/site-header"

const COLLAPSE_KEY = "intilschool-sidebar-collapsed"

function readCollapsed() {
  try { return window.localStorage.getItem(COLLAPSE_KEY) === "1" } catch { return false }
}

/**
 * Portal frame: flag stripe → official utility bar → sticky header →
 * sidebar + content → footer. Pages render inside <main id="main-content">.
 */
export function AppShell() {
  const { user } = useAuth()
  const { t } = useTranslation()
  const s = useShellTranslation()
  const location = useLocation()
  const [searchOpen, setSearchOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const entry = findNavEntry(location.pathname)
  const pageTitle = entry ? t.nav.links[entry.item.labelKey] : s.portalName

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "auto" })
  }, [location.pathname])

  useEffect(() => {
    document.title = `${pageTitle} — INTILSCHOOL`
  }, [pageTitle])

  function toggleCollapsed() {
    setCollapsed((current) => {
      const next = !current
      try { window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0") } catch { /* private mode */ }
      return next
    })
  }

  if (!user) return null

  return (
    <TooltipProvider>
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <a href="#main-content" className="skip-link">{s.skipToContent}</a>
      <div className="gov-stripe" aria-hidden="true" />
      <GovUtilityBar />
      <SiteHeader onOpenSearch={() => setSearchOpen(true)} />

      <div className="mx-auto flex w-full max-w-[1680px] flex-1">
        <aside className={`sidebar-shell hidden shrink-0 border-r border-sidebar-border bg-sidebar lg:block ${collapsed ? "w-[4.25rem]" : "w-[17.5rem]"}`}>
          <div className="sticky top-[var(--header-height)] flex h-[calc(100svh-var(--header-height))] flex-col">
            <div className="flex-1 overflow-y-auto overflow-x-hidden px-3 pb-4 pt-2">
              <SidebarNav collapsed={collapsed} />
            </div>
            <div className="border-t border-sidebar-border p-2">
              <button
                type="button"
                onClick={toggleCollapsed}
                aria-expanded={!collapsed}
                aria-label={collapsed ? s.expandSidebar : s.collapseSidebar}
                title={collapsed ? s.expandSidebar : s.collapseSidebar}
                className={`nav-item text-muted-foreground ${collapsed ? "justify-center px-0" : ""}`}
              >
                {collapsed ? <PanelLeftOpen className="size-[1.125rem]" aria-hidden="true" /> : <PanelLeftClose className="size-[1.125rem]" aria-hidden="true" />}
                {!collapsed && <span>{s.collapseSidebar}</span>}
              </button>
            </div>
          </div>
        </aside>

        <main id="main-content" tabIndex={-1} className="app-main min-w-0 flex-1 px-4 py-5 outline-none sm:px-6 lg:px-8 lg:py-7">
          <div className="mx-auto w-full max-w-[1440px]">
            <Breadcrumbs />
            <Suspense fallback={<LoadingBlock />}><Outlet /></Suspense>
          </div>
        </main>
      </div>

      <SiteFooter />
      {searchOpen && <Suspense fallback={null}><CommandMenu open={searchOpen} onOpenChange={setSearchOpen} /></Suspense>}
      <IdleSessionGuard />
    </div>
    </TooltipProvider>
  )
}
