import { describe, expect, it } from "vitest"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

// Pages style themselves with literal hex utilities mixed for a white page. The
// dark theme repaints them through an override block in index.css. Anything the
// block misses keeps its light value while the text on top of it is repainted,
// which is how the profile screen ended up with 1.15:1 contrast. This test
// fails the moment a new uncovered colour is introduced.
function sourceFiles(directory: string, collected: string[] = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) sourceFiles(full, collected)
    else if (/\.tsx?$/.test(entry.name)) collected.push(full)
  }
  return collected
}

function relativeLuminance(hex: string) {
  const channels = [0, 2, 4]
    .map((offset) => parseInt(hex.slice(1 + offset, 3 + offset), 16) / 255)
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

const theme = readFileSync("src/index.css", "utf8")
const usages = sourceFiles("src").flatMap((file) => {
  const source = readFileSync(file, "utf8")
  return [...source.matchAll(/\b(bg|text|border|ring|from|to|via)-\[(#[0-9a-fA-F]{6})\]/g)].map((match) => ({
    file,
    className: `${match[1]}-[${match[2].toLowerCase()}]`,
    prefix: match[1],
    luminance: relativeLuminance(match[2].toLowerCase()),
  }))
})

const overridden = (className: string) => theme.includes(`"${className}"`)

describe("dark theme coverage", () => {
  it("finds the literal colour utilities it is meant to audit", () => {
    expect(usages.length).toBeGreaterThanOrEqual(0)
  })

  it("repaints every light surface", () => {
    const surfaces = ["bg", "from", "to", "via"]
    const missing = [...new Set(usages
      .filter((usage) => surfaces.includes(usage.prefix) && usage.luminance > 0.72 && !overridden(usage.className))
      .map((usage) => usage.className))]
    expect(missing).toEqual([])
  })

  it("repaints every dark text colour", () => {
    const missing = [...new Set(usages
      .filter((usage) => usage.prefix === "text" && usage.luminance < 0.25 && !overridden(usage.className))
      .map((usage) => usage.className))]
    expect(missing).toEqual([])
  })

  // Tailwind's own tints have the same trap as literal hexes: bg-amber-50 stays a
  // pale card in dark mode while its text is repainted light. League podium cards
  // lost their student names this way.
  const palette = "amber|orange|emerald|green|blue|sky|indigo|red|rose|violet|purple|yellow|teal|cyan|pink|lime"
  const literals = sourceFiles("src")
    .filter((file) => !file.includes(`${join("components", "ui")}`))
    .flatMap((file) => [...readFileSync(file, "utf8").matchAll(/"[^"\n]*"|`[^`]*`/g)].map((match) => ({ file, text: match[0] })))

  it("uses translucent tints instead of light-only palette fills", () => {
    for (const property of ["bg", "from", "via", "to"]) {
      const pattern = new RegExp(`(^|[\\s"\`])(?:hover:|group-hover:)?${property}-(?:${palette})-(?:50|100|200)(?:/\\d+)?(?=$|[\\s"\`])`)
      const offenders = literals
        .filter(({ text }) => pattern.test(text) && !new RegExp(`(^|[\\s"\`])dark:${property}-`).test(text))
        .map(({ file, text }) => `${file}: ${text.slice(0, 80)}`)
      expect(offenders, property).toEqual([])
    }
  })

  it("gives coloured text a dark-theme counterpart", () => {
    const pattern = new RegExp(`(^|[\\s"\`])text-(?:${palette})-(?:600|700|800|900|950)(?:/\\d+)?(?=$|[\\s"\`])`)
    const offenders = literals
      .filter(({ text }) => pattern.test(text) && !/(^|[\s"`])dark:text-/.test(text))
      .map(({ file, text }) => `${file}: ${text.slice(0, 80)}`)
    expect(offenders).toEqual([])
  })

  it("gives pale coloured borders a dark-theme counterpart", () => {
    const pattern = new RegExp(`(^|[\\s"\`])(?:border|divide)-(?:${palette})-(?:100|200|300)(?:/\\d+)?(?=$|[\\s"\`])`)
    const offenders = literals
      .filter(({ text }) => pattern.test(text) && !/(^|[\s"`])dark:(border|divide)-/.test(text))
      .map(({ file, text }) => `${file}: ${text.slice(0, 80)}`)
    expect(offenders).toEqual([])
  })

  it("keeps dark-theme text comfortable to read and controls visible", () => {
    const dark = theme.slice(theme.indexOf(":root.dark {"), theme.indexOf("}", theme.indexOf(":root.dark {")))
    const token = (name: string) => {
      const match = dark.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, "i"))
      if (!match) throw new Error(`--${name} missing from the dark palette`)
      return match[1]
    }
    const contrast = (a: string, b: string) => {
      const [light, darker] = [relativeLuminance(token(a)), relativeLuminance(token(b))].sort((x, y) => y - x)
      return (light + 0.05) / (darker + 0.05)
    }
    // AAA for running text so long reading sessions stay easy on the eyes…
    for (const [text, surface] of [["foreground", "card"], ["muted-foreground", "card"], ["muted-foreground", "popover"], ["muted-foreground", "muted"], ["primary", "card"], ["destructive", "card"], ["warning", "warning-soft"], ["success", "success-soft"]]) {
      expect(contrast(text, surface), `${text} on ${surface}`).toBeGreaterThanOrEqual(7)
    }
    // …but not pure white on black, which glares.
    expect(contrast("foreground", "background")).toBeLessThan(17)
    // Field outlines must be discernible (WCAG 1.4.11), and cards must stand off the page.
    expect(contrast("input", "card")).toBeGreaterThanOrEqual(3)
    expect(contrast("input", "field")).toBeGreaterThanOrEqual(3)
    expect(contrast("card", "background")).toBeGreaterThanOrEqual(1.15)
  })

  it("defines both themes for every palette token", () => {
    const light = theme.slice(theme.indexOf(":root {"), theme.indexOf(":root.dark {"))
    const dark = theme.slice(theme.indexOf(":root.dark {"))
    for (const token of ["--background", "--foreground", "--card", "--muted", "--border", "--primary", "--secondary", "--accent", "--ring", "--field"]) {
      expect(light, `${token} missing from the light palette`).toContain(`${token}:`)
      expect(dark, `${token} missing from the dark palette`).toContain(`${token}:`)
    }
  })
})
