import { Check, Globe } from "lucide-react"

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useLanguage } from "@/i18n/language-context"

type Variant = "utility" | "header" | "footer" | "login"

const triggerClass: Record<Variant, string> = {
  utility: "gov-utility-button",
  header: "inline-flex h-9 items-center gap-1.5 rounded-md border border-input bg-card px-2.5 text-xs font-semibold text-foreground transition hover:bg-muted",
  footer: "inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground",
  login: "inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground",
}

export function LanguageSelector({ variant = "header" }: { variant?: Variant }) {
  const { language, setLanguage, currentOption, options } = useLanguage()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className={triggerClass[variant]} aria-label="Tilni tanlash / Выбрать язык / Select language">
          <Globe className="size-4" aria-hidden="true" />
          <span className={variant === "utility" || variant === "header" ? "hidden sm:inline" : ""}>{variant === "utility" || variant === "header" ? currentOption.shortLabel : currentOption.label}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={variant === "login" || variant === "footer" ? "center" : "end"} className="min-w-44">
        {options.map((option) => (
          <DropdownMenuItem
            key={option.code}
            lang={option.code === "kaa" ? "kaa" : option.code}
            className={`flex items-center justify-between gap-3 text-[0.8125rem] font-medium ${option.code === language ? "text-primary" : ""}`}
            onSelect={() => setLanguage(option.code)}
          >
            {option.label}
            {option.code === language && <Check className="size-4" aria-hidden="true" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
