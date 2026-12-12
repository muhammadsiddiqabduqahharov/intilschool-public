import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react"

import { tr } from "../../../shared/text"
export const FONT_SCALES = [100, 112, 125, 140] as const
export type FontScale = (typeof FONT_SCALES)[number]

export type AccessibilitySettings = {
  fontScale: FontScale
  contrast: boolean
  grayscale: boolean
  reduceMotion: boolean
  underlineLinks: boolean
  readableSpacing: boolean
}

export const DEFAULT_ACCESSIBILITY: AccessibilitySettings = {
  fontScale: 100,
  contrast: false,
  grayscale: false,
  reduceMotion: false,
  underlineLinks: false,
  readableSpacing: false,
}

const STORAGE_KEY = "intilschool-accessibility"

type AccessibilityContextValue = {
  settings: AccessibilitySettings
  update: (patch: Partial<AccessibilitySettings>) => void
  reset: () => void
}

const AccessibilityContext = createContext<AccessibilityContextValue | null>(null)

/** Validates stored preferences field by field; anything malformed falls back to the default. */
export function parseAccessibilitySettings(raw: string | null): AccessibilitySettings {
  if (!raw) return DEFAULT_ACCESSIBILITY
  try {
    const value = JSON.parse(raw) as Partial<Record<keyof AccessibilitySettings, unknown>>
    const bool = (candidate: unknown) => candidate === true
    return {
      fontScale: FONT_SCALES.includes(value.fontScale as FontScale) ? (value.fontScale as FontScale) : 100,
      contrast: bool(value.contrast),
      grayscale: bool(value.grayscale),
      reduceMotion: bool(value.reduceMotion),
      underlineLinks: bool(value.underlineLinks),
      readableSpacing: bool(value.readableSpacing),
    }
  } catch {
    return DEFAULT_ACCESSIBILITY
  }
}

function readStored() {
  try {
    return parseAccessibilitySettings(window.localStorage.getItem(STORAGE_KEY))
  } catch {
    return DEFAULT_ACCESSIBILITY
  }
}

function applySettings(settings: AccessibilitySettings) {
  const root = document.documentElement
  root.style.fontSize = settings.fontScale === 100 ? "" : `${settings.fontScale}%`
  root.classList.toggle("a11y-contrast", settings.contrast)
  root.classList.toggle("a11y-grayscale", settings.grayscale)
  root.classList.toggle("a11y-reduce-motion", settings.reduceMotion)
  root.classList.toggle("a11y-underline", settings.underlineLinks)
  root.classList.toggle("a11y-spacing", settings.readableSpacing)
}

export function AccessibilityProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AccessibilitySettings>(readStored)

  useLayoutEffect(() => {
    applySettings(settings)
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      // Private mode: the preference simply lasts for this page view.
    }
  }, [settings])

  const value = useMemo<AccessibilityContextValue>(() => ({
    settings,
    update: (patch) => setSettings((current) => ({ ...current, ...patch })),
    reset: () => setSettings(DEFAULT_ACCESSIBILITY),
  }), [settings])

  return <AccessibilityContext.Provider value={value}>{children}</AccessibilityContext.Provider>
}

export function useAccessibility() {
  const context = useContext(AccessibilityContext)
  if (!context) throw new Error(tr("useAccessibility AccessibilityProvider ichida ishlatilishi kerak."))
  return context
}
