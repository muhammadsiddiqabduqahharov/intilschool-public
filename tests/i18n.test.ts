import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import en from "../src/i18n/catalog/en"
import kaa from "../src/i18n/catalog/kaa"
import ru from "../src/i18n/catalog/ru"
import { compilePatterns, translateWith } from "../src/i18n/runtime"
import { interpolate, setTranslator, tr } from "../shared/text"

const keys: string[] = JSON.parse(readFileSync("src/i18n/catalog/keys.json", "utf8")).map((item: { text: string }) => item.text)
const catalogs = { ru, en, kaa }
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()

describe("translations", () => {
  it("cover every text in Russian, English and Karakalpak", () => {
    for (const [language, catalog] of Object.entries(catalogs)) {
      const missing = keys.filter((key) => !catalog[key]?.trim())
      expect(missing, `${language}: ${missing.slice(0, 5).join(" | ")}`).toEqual([])
    }
  })

  it("keep every placeholder of the Uzbek source", () => {
    for (const [language, catalog] of Object.entries(catalogs)) {
      for (const key of keys) expect(placeholders(catalog[key]), `${language}: ${key}`).toEqual(placeholders(key))
    }
  })

  it("write English and Karakalpak in Latin letters", () => {
    for (const [language, catalog] of Object.entries({ en, kaa })) {
      const cyrillic = keys.filter((key) => /[Ѐ-ӿ]/.test(catalog[key]))
      expect(cyrillic, language).toEqual([])
    }
  })

  it("leave no Uzbek interface text outside tr(), and keep the key list current", () => {
    expect(() => execFileSync("node", ["scripts/i18n/codemod.mjs", "--check"], { stdio: "pipe" })).not.toThrow()
    expect(() => execFileSync("node", ["scripts/i18n/extract.mjs", "--check"], { stdio: "pipe" })).not.toThrow()
  }, 60_000)
})

describe("server messages", () => {
  const patterns = compilePatterns(en)

  it("translate exact messages and messages carrying values", () => {
    expect(translateWith(en, patterns, "Kuzatuv saqlandi.")).toBe("Observation saved.")
    expect(translateWith(en, patterns, "Sertifikat tasdiqlandi va 65 XP qo‘shildi.")).toBe("Certificate approved and 65 XP added.")
    expect(translateWith(en, patterns, "3 ta sessiya yopildi.")).toBe("3 sessions closed.")
  })

  it("leave unknown text (names, school-entered data) unchanged", () => {
    expect(translateWith(en, patterns, "Behruz Nazarov")).toBe("Behruz Nazarov")
  })

  it("give every audit action a translated label in the admin panel", () => {
    let server = ""
    try {
      server = execFileSync("grep", ["-rhoE", "action: ?[\"'][A-Z_]+[\"']", "netlify/functions"], { encoding: "utf8" })
    } catch {
      const walk = (dir: string): string[] =>
        readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`])
      for (const f of walk("netlify/functions").filter((f) => f.endsWith(".ts"))) {
        const matches = readFileSync(f, "utf8").match(/action: ?["'][A-Z_]+["']/g) ?? []
        server += matches.join("\n") + "\n"
      }
    }
    const actions = new Set(server.match(/[A-Z][A-Z_]+/g))
    const panel = readFileSync("src/pages/admin-panel-page.tsx", "utf8")
    const missing = [...actions].filter((action) => !new RegExp(`^\\s+${action}: tr\\(`, "m").test(panel))
    expect(missing).toEqual([])
  })

  it("keep the spacing of a padded source around its translation", () => {
    setTranslator((source) => (en as Record<string, string>)[source] ?? source)
    try {
      expect(tr("Tasdiqlagan: ")).toBe(`${(en as Record<string, string>)["Tasdiqlagan:"]} `)
    } finally {
      setTranslator(undefined)
    }
  })

  it("fill placeholders by name", () => {
    expect(interpolate("{count} ta o‘quvchi", { count: 12 })).toBe("12 ta o‘quvchi")
  })
})
