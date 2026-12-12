import { interpolate, setTranslator } from "../../shared/text"
import uzShell from "./shell/uz"
import type { Language, Translations } from "./types"

/*
 * Loads the chosen language's catalog before the app renders. Uzbek is the
 * source language and needs no catalog. Changing the language reloads the page,
 * so every label — including ones computed once when a module loads — is in
 * the new language.
 */
export const LANGUAGE_STORAGE_KEY = "intilschool_language"
const LANGUAGES: readonly Language[] = ["uz", "ru", "en", "kaa"]

export function storedLanguage(): Language {
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (saved && (LANGUAGES as readonly string[]).includes(saved)) return saved as Language
  } catch {
    // Storage blocked: fall back to Uzbek.
  }
  return "uz"
}

let activeLanguage: Language = "uz"
let catalog: Record<string, string> = {}
let shellCatalog: Translations = uzShell
/** Server messages may carry values ("65 XP qo‘shildi"): catalog keys with {placeholders} become patterns compiled lazily on first server-message lookup. */
let patterns: Array<{ regex: RegExp; names: string[]; target: string }> | null = null

export function currentShellTranslations(): Translations {
  return shellCatalog
}

export function currentLanguage() {
  return activeLanguage
}

export function compilePatterns(entries: Record<string, string>) {
  return Object.entries(entries)
    .filter(([source]) => /\{\w+\}/.test(source))
    .map(([source, target]) => {
      const names: string[] = []
      const escaped = source.split(/(\{\w+\})/).map((part) => {
        const name = /^\{(\w+)\}$/.exec(part)?.[1]
        if (name) { names.push(name); return "(.+?)" }
        return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      }).join("")
      return { regex: new RegExp(`^${escaped}$`, "s"), names, target }
    })
}

function translate(source: string) {
  return catalog[source] ?? source
}

/** Pure translator for server text; exported so it can be tested without a browser. */
export function translateWith(entries: Record<string, string>, compiled: ReturnType<typeof compilePatterns> | null, text: string) {
  const direct = entries[text]
  if (direct) return direct
  const list = compiled ?? (compiled = compilePatterns(entries))
  for (const pattern of list) {
    const match = pattern.regex.exec(text)
    if (!match) continue
    const vars = Object.fromEntries(pattern.names.map((name, index) => [name, match[index + 1]]))
    return interpolate(pattern.target, vars)
  }
  return text
}

/** Translates text that arrived from the server (errors, confirmations), including ones with values in them. */
function activePatterns() {
  return (patterns ??= compilePatterns(catalog))
}

export function translateServerText(text: string) {
  if (!text || activeLanguage === "uz") return text
  return translateWith(catalog, activePatterns(), text)
}

/** Text the server saved in the database (XP titles and details), sometimes several facts joined with " · ". */
export function translateStored(text: string | null | undefined) {
  if (!text) return ""
  if (activeLanguage === "uz") return text
  const compiled = activePatterns()
  const whole = translateWith(catalog, compiled, text)
  if (whole !== text || !text.includes(" · ")) return whole
  return text.split(" · ").map((part) => translateWith(catalog, compiled, part)).join(" · ")
}

const loaders: Record<Exclude<Language, "uz">, () => Promise<{ default: Record<string, string> }>> = {
  ru: () => import("./catalog/ru"),
  en: () => import("./catalog/en"),
  kaa: () => import("./catalog/kaa"),
}

const shellLoaders: Record<Exclude<Language, "uz">, () => Promise<{ default: Translations }>> = {
  ru: () => import("./shell/ru"),
  en: () => import("./shell/en"),
  kaa: () => import("./shell/kaa"),
}

export async function loadLanguage(language: Language = storedLanguage()) {
  activeLanguage = language
  document.documentElement.lang = language
  if (language === "uz") {
    catalog = {}
    shellCatalog = uzShell
    patterns = null
    setTranslator(undefined)
    return
  }
  const [loadedCatalog, loadedShell] = await Promise.all([
    loaders[language]().then((mod) => mod.default).catch(() => ({})),
    shellLoaders[language]().then((mod) => mod.default).catch(() => uzShell),
  ])
  catalog = loadedCatalog
  shellCatalog = loadedShell
  patterns = null
  setTranslator(translate)
}

export function switchLanguage(language: Language) {
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, language)
  } catch {
    // Private mode: the reload below still applies the choice for this visit.
  }
  window.location.reload()
}
