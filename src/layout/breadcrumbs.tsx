import { ChevronRight, Home } from "lucide-react"
import { Link, useLocation } from "react-router-dom"

import { HOME_PATH, findNavEntry } from "@/app/navigation"
import { useTranslation } from "@/i18n/language-context"
import { useShellTranslation } from "@/i18n/shell-translations"

import { tr } from "../../shared/text"
export function Breadcrumbs() {
  const { pathname } = useLocation()
  const { t } = useTranslation()
  const s = useShellTranslation()
  const entry = findNavEntry(pathname)
  if (!entry) return null
  const atHome = entry.item.path === HOME_PATH

  return (
    <nav aria-label={tr("Breadcrumb")} className="breadcrumbs no-print mb-4 text-[0.8125rem]">
      <ol className="flex flex-wrap items-center gap-1.5 text-muted-foreground">
        <li className="inline-flex items-center gap-1.5">
          {atHome ? (
            <span className="inline-flex items-center gap-1.5"><Home className="size-3.5" aria-hidden="true" />{s.home}</span>
          ) : (
            <Link to={HOME_PATH} className="inline-flex items-center gap-1.5"><Home className="size-3.5" aria-hidden="true" />{s.home}</Link>
          )}
        </li>
        {!atHome && (
          <>
            <li aria-hidden="true"><ChevronRight className="size-3.5" /></li>
            <li>{t.nav.groups[entry.group.titleKey]}</li>
            <li aria-hidden="true"><ChevronRight className="size-3.5" /></li>
            <li aria-current="page" className="font-semibold text-foreground">{t.nav.links[entry.item.labelKey]}</li>
          </>
        )}
      </ol>
    </nav>
  )
}
