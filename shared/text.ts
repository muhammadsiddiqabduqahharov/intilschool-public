/**
 * Every piece of interface text is written in Uzbek and passed through tr().
 * In the browser tr() returns the text in the chosen language (Russian, English,
 * Karakalpak) from src/i18n/catalog; on the server, and for Uzbek, it returns
 * the Uzbek source unchanged.
 *
 *   tr("Sertifikat saqlandi.")
 *   tr("{count} ta o‘quvchi", { count: 12 })   // each language orders the words itself
 */
export type TextVars = Record<string, string | number | null | undefined>

type Translator = (source: string) => string

const holder = globalThis as typeof globalThis & { __intilTranslate?: Translator }

export function setTranslator(translate: Translator | undefined) {
  holder.__intilTranslate = translate
}

export function tr(source: string | null | undefined, vars?: TextVars): string {
  // Values from the database may be missing; show nothing rather than "null".
  if (source == null) return ""
  const translate = holder.__intilTranslate
  const text = translate ? translateTrimmed(translate, source) : source
  return vars ? interpolate(text, vars) : text
}

export function interpolate(text: string, vars: TextVars) {
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name] ?? "") : whole))
}

// Catalog keys are stored trimmed; "Tasdiqlagan: " keeps its spacing around the translation.
function translateTrimmed(translate: Translator, source: string) {
  const core = source.trim()
  if (core === source) return translate(source)
  return source.slice(0, source.indexOf(core)) + translate(core) + source.slice(source.indexOf(core) + core.length)
}
