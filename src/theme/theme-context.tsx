import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from "react"

import { tr } from "../../shared/text"
type Theme = "light" | "dark"
type ThemeContextValue = { theme: Theme; setTheme: (theme: Theme) => void; toggleTheme: () => void }

const storageKey = "intilschool-theme"
const ThemeContext = createContext<ThemeContextValue | null>(null)

function initialTheme(): Theme {
  if (typeof window === "undefined") return "light"
  try {
    const stored = window.localStorage.getItem(storageKey)
    if (stored === "light" || stored === "dark") return stored
  } catch {
    // Storage blocked: follow the system preference.
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
}

export function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark")
  document.documentElement.style.colorScheme = theme
  // Browser chrome (mobile address bar) matches the page instead of flashing navy.
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "dark" ? "#0b111a" : "#06244d")
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(initialTheme)

  useLayoutEffect(() => { applyTheme(theme) }, [theme])

  function setTheme(nextTheme: Theme) {
    try {
      window.localStorage.setItem(storageKey, nextTheme)
    } catch {
      // Private mode: the choice lasts for this page view.
    }
    applyTheme(nextTheme)
    setThemeState(nextTheme)
  }

  const value = useMemo<ThemeContextValue>(() => ({
    theme,
    setTheme,
    toggleTheme: () => setTheme(theme === "dark" ? "light" : "dark"),
  }), [theme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error(tr("useTheme ThemeProvider ichida ishlatilishi kerak."))
  return context
}
