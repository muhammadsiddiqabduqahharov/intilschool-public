import { Eye, RotateCcw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { FONT_SCALES, useAccessibility, type AccessibilitySettings } from "@/features/accessibility/accessibility-context"
import { useShellTranslation } from "@/i18n/shell-translations"

type ToggleKey = Exclude<keyof AccessibilitySettings, "fontScale">

export function AccessibilityMenu({ className = "gov-utility-button" }: { className?: string }) {
  const { settings, update, reset } = useAccessibility()
  const s = useShellTranslation()
  const toggles: Array<[ToggleKey, string]> = [
    ["contrast", s.accessibility.contrast],
    ["grayscale", s.accessibility.grayscale],
    ["underlineLinks", s.accessibility.underlineLinks],
    ["readableSpacing", s.accessibility.readableSpacing],
    ["reduceMotion", s.accessibility.reduceMotion],
  ]

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className={className} aria-label={s.accessibility.button}>
          <Eye className="size-4" aria-hidden="true" />
          <span className="hidden md:inline">{s.accessibility.button}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="border-b border-border px-4 py-3">
          <p className="text-sm font-bold text-foreground">{s.accessibility.title}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">{s.accessibility.description}</p>
        </div>
        <div className="space-y-4 p-4">
          <fieldset>
            <legend className="mb-2 text-xs font-semibold text-foreground">{s.accessibility.fontSize}</legend>
            <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label={s.accessibility.fontSize}>
              {FONT_SCALES.map((scale, index) => (
                <button
                  key={scale}
                  type="button"
                  role="radio"
                  aria-checked={settings.fontScale === scale}
                  onClick={() => update({ fontScale: scale })}
                  className={`h-9 rounded-md border font-bold transition ${settings.fontScale === scale ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"}`}
                  style={{ fontSize: `${12 + index * 2}px` }}
                >
                  A<span className="sr-only"> {scale}%</span>
                </button>
              ))}
            </div>
          </fieldset>
          <div className="space-y-1">
            {toggles.map(([key, label]) => (
              <label key={key} className="flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-md px-1 text-sm text-foreground hover:bg-muted">
                <span>{label}</span>
                <Switch checked={settings[key]} onCheckedChange={(checked) => update({ [key]: checked })} />
              </label>
            ))}
          </div>
          <Button variant="outline" size="sm" className="w-full" onClick={reset}>
            <RotateCcw aria-hidden="true" />{s.accessibility.reset}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
