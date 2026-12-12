import { Moon, Sun } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useTheme } from "@/theme/theme-context"

import { tr } from "../../../shared/text"
export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggleTheme } = useTheme()
  const dark = theme === "dark"
  return <Button variant="ghost" size="icon" className={className} onClick={toggleTheme} aria-label={dark ? tr("Yorug‘ rejimni yoqish") : tr("Qorong‘i rejimni yoqish")} title={dark ? tr("Yorug‘ rejim") : tr("Qorong‘i rejim")}>{dark ? <Sun /> : <Moon />}</Button>
}
