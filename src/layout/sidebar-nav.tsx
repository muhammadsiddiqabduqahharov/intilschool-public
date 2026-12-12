import { Star } from "lucide-react"
import { NavLink } from "react-router-dom"

import { visibleNavigation, type NavItem } from "@/app/navigation"
import { preloadPage } from "@/app/page-loaders"
import { useAuth } from "@/auth/auth-context"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { useFavorites } from "@/features/favorites/use-favorites"
import { useTranslation } from "@/i18n/language-context"
import { useShellTranslation } from "@/i18n/shell-translations"

type Section = { id: string; title: string; items: NavItem[] }

export function SidebarNav({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const { user } = useAuth()
  const { t } = useTranslation()
  const s = useShellTranslation()
  const favorites = useFavorites(user?.id, user?.role)

  const sections: Section[] = [
    { id: "favorites", title: s.favorites, items: favorites.items },
    ...visibleNavigation(user?.role).map((group) => ({ id: group.titleKey, title: t.nav.groups[group.titleKey], items: [...group.items] })),
  ].filter((section) => section.items.length > 0)

  return (
    <nav aria-label={s.mainMenu} className="space-y-1">
      {sections.map((section, index) => (
        <section key={section.id} aria-labelledby={`nav-group-${section.id}`}>
          {collapsed ? (
            <>
              <h2 id={`nav-group-${section.id}`} className="sr-only">{section.title}</h2>
              {index > 0 && <div className="mx-2 my-2 h-px bg-sidebar-border" aria-hidden="true" />}
            </>
          ) : (
            <h2 id={`nav-group-${section.id}`} className="nav-category">{section.title}</h2>
          )}
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const label = t.nav.links[item.labelKey]
              const favorite = favorites.isFavorite(item.path)
              const link = (
                <NavLink
                  to={item.path}
                  onClick={onNavigate}
                  onPointerEnter={() => preloadPage(item.labelKey)}
                  onFocus={() => preloadPage(item.labelKey)}
                  aria-label={collapsed ? label : undefined}
                  className={({ isActive }) => `nav-item ${collapsed ? "justify-center px-0" : "pr-10"} ${isActive ? "nav-item-active" : ""}`}
                >
                  <item.icon className="size-[1.125rem] shrink-0" aria-hidden="true" />
                  {!collapsed && <span className="truncate">{label}</span>}
                </NavLink>
              )
              return (
                <li key={`${section.id}-${item.path}`} className="nav-row relative">
                  {collapsed ? (
                    <Tooltip>
                      <TooltipTrigger asChild>{link}</TooltipTrigger>
                      <TooltipContent side="right">{label}</TooltipContent>
                    </Tooltip>
                  ) : link}
                  {!collapsed && (
                    <button
                      type="button"
                      className="nav-star"
                      aria-pressed={favorite}
                      aria-label={`${favorite ? s.removeFavorite : s.addFavorite}: ${label}`}
                      title={favorite ? s.removeFavorite : s.addFavorite}
                      disabled={!favorite && favorites.full}
                      onClick={() => favorites.toggle(item.path)}
                    >
                      <Star className={`size-3.5 ${favorite ? "fill-current" : ""}`} aria-hidden="true" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </nav>
  )
}
