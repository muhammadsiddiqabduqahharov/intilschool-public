import { LockKeyhole, Moon, Sun } from "lucide-react"

import { LanguageSelector } from "@/components/shared/language-selector"
import { TashkentClock } from "@/components/shared/tashkent-clock"
import { AccessibilityMenu } from "@/features/accessibility/accessibility-menu"
import { useShellTranslation } from "@/i18n/shell-translations"
import { useTheme } from "@/theme/theme-context"

/** Thin top bar above every screen: portal identity, connection state and viewer controls. */
export function GovUtilityBar() {
  const s = useShellTranslation()
  const { theme, toggleTheme } = useTheme()
  const secure = typeof window !== "undefined" && window.isSecureContext

  return (
    <div className="gov-utility no-print">
      <div className="mx-auto flex min-h-10 max-w-[1680px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-3 text-xs">
          <img src="/brand/intilschool-agency-emblem.svg" alt="" aria-hidden="true" className="size-5 shrink-0 rounded-full bg-white p-0.5" />
          <span className="hidden truncate font-medium sm:inline">{s.portalName}</span>
          {secure && (
            <span className="hidden items-center gap-1 whitespace-nowrap border-l border-white/15 pl-3 font-medium text-emerald-400 lg:inline-flex">
              <LockKeyhole className="size-3.5" aria-hidden="true" />{s.secureConnection}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <TashkentClock label={s.tashkentTime} className="mr-2 hidden text-xs font-medium md:inline-flex" />
          <AccessibilityMenu />
          <LanguageSelector variant="utility" />
          <button type="button" className="gov-utility-button" onClick={toggleTheme} aria-label={theme === "dark" ? s.theme.light : s.theme.dark} title={theme === "dark" ? s.theme.light : s.theme.dark}>
            {theme === "dark" ? <Sun className="size-4" aria-hidden="true" /> : <Moon className="size-4" aria-hidden="true" />}
          </button>
        </div>
      </div>
    </div>
  )
}
