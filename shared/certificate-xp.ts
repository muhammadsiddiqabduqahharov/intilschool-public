/**
 * How much XP a certificate earns, by its level. One module for the server
 * (which stores the suggestion) and the page (which shows it while entering).
 *
 * Every scaled certificate type has a default table here. An admin may change
 * the amounts — and, for scored exams, the score bands — on the "XP mezonlari"
 * tab; the changed table is stored in certificate_types.xp_scale and read back
 * through resolveXpScale(), which keeps the levels themselves fixed.
 * A type without a scale (OTHER, teachers' types) earns its type's default XP.
 *
 * Defaults (school decisions, 11.10.2026):
 *   * a weak result earns 0 XP, but still adds the certificate to the student's profile:
 *     IELTS up to 5.0, CEFR up to B1 (and the same rung of every other language ladder),
 *     SAT below 1200, TOEFL below 46, AP below 3, National Language B1;
 *   * values the school has already awarded stay (national C/B/A, IELTS 5.5–8.0,
 *     SAT 1220/1310), and the rest is placed by how hard the result is to reach:
 *     Russian a step lower (widely spoken here), German/French a step higher,
 *     Korean, Chinese and Japanese higher still at the top levels;
 *   * TOEFL iBT pays what the equivalent IELTS band pays (ETS concordance);
 *   * olympiad places follow the school's olympiad XP rules.
 */

export type ListScale = { kind: "LIST"; format?: "HALF_BAND"; items: { level: string; xp: number }[] }
export type NumberScale = { kind: "NUMBER"; min: number; max: number; step: number; bands: { from: number; xp: number }[] }
/** Milliy sertifikat: xp for every subject, nativeXp for Ona tili (when it differs). */
export type NationalScale = { kind: "NATIONAL"; items: { level: string; xp: number; nativeXp?: number }[] }
export type XpScale = ListScale | NumberScale | NationalScale

/** Largest XP one certificate may earn — the same cap the reviewer has. */
export const MAX_SCALE_XP = 500

const list = (xp: Record<string, number>, format?: "HALF_BAND"): ListScale =>
  ({ kind: "LIST", ...(format ? { format } : {}), items: Object.entries(xp).map(([level, amount]) => ({ level, xp: amount })) })

function places(stages: readonly (readonly [string, readonly number[]])[]): ListScale {
  const items = stages.flatMap(([stage, amounts]) => amounts.map((amount, index) => ({ level: `${stage} — ${index + 1}-o‘rin`, xp: amount })))
  return { kind: "LIST", items }
}

const NATIONAL_LETTERS = [
  { level: "C", xp: 30, nativeXp: 25 }, { level: "C+", xp: 30, nativeXp: 25 },
  { level: "B", xp: 50, nativeXp: 40 }, { level: "B+", xp: 50, nativeXp: 40 },
  { level: "A", xp: 75, nativeXp: 60 }, { level: "A+", xp: 75, nativeXp: 60 },
]

export const DEFAULT_XP_SCALES: Readonly<Record<string, XpScale>> = {
  NATIONAL_SUBJECT: { kind: "NATIONAL", items: NATIONAL_LETTERS },
  // A foreign-language national certificate is graded B1/B2/C1, like CEFR.
  NATIONAL_LANGUAGE: { kind: "NATIONAL", items: [...NATIONAL_LETTERS, { level: "B1", xp: 0 }, { level: "B2", xp: 45 }, { level: "C1", xp: 60 }] },
  IELTS: list({
    "1.0": 0, "1.5": 0, "2.0": 0, "2.5": 0, "3.0": 0, "3.5": 0, "4.0": 0, "4.5": 0, "5.0": 0,
    "5.5": 35, "6.0": 45, "6.5": 55, "7.0": 60, "7.5": 70, "8.0": 80, "8.5": 100, "9.0": 120,
  }, "HALF_BAND"),
  SAT: { kind: "NUMBER", min: 400, max: 1600, step: 10, bands: [
    { from: 1200, xp: 55 }, { from: 1250, xp: 60 }, { from: 1300, xp: 65 }, { from: 1350, xp: 70 },
    { from: 1400, xp: 75 }, { from: 1450, xp: 85 }, { from: 1500, xp: 100 }, { from: 1550, xp: 120 },
  ] },
  // ETS concordance: 46–59 ≈ IELTS 5.5, 60–78 ≈ 6.0, 79–93 ≈ 6.5, 94–101 ≈ 7.0, 102–109 ≈ 7.5, 110–114 ≈ 8.0, 115–117 ≈ 8.5, 118+ ≈ 9.0.
  TOEFL: { kind: "NUMBER", min: 0, max: 120, step: 1, bands: [
    { from: 46, xp: 35 }, { from: 60, xp: 45 }, { from: 79, xp: 55 }, { from: 94, xp: 60 },
    { from: 102, xp: 70 }, { from: 110, xp: 80 }, { from: 115, xp: 100 }, { from: 118, xp: 120 },
  ] },
  CEFR_ENGLISH: list({ A1: 0, A2: 0, B1: 0, B2: 45, C1: 60, C2: 75 }),
  TORFL: list({ A1: 0, A2: 0, B1: 0, B2: 40, C1: 55, C2: 70 }),
  GERMAN_FRENCH: list({ A1: 0, A2: 0, B1: 0, B2: 50, C1: 65, C2: 80 }),
  // TOPIK 1–2 ≈ A1–A2, 3 ≈ B1, 4 ≈ B2, 5–6 ≈ C1–C2.
  TOPIK: list({ "1": 0, "2": 0, "3": 0, "4": 50, "5": 65, "6": 80 }),
  // HSK 1–3 ≈ A1–B1, 4 ≈ B2, 5 ≈ C1, 6 ≈ C2; 7–9 is the advanced band.
  HSK: list({ "1": 0, "2": 0, "3": 0, "4": 50, "5": 65, "6": 80, "7": 100, "8": 100, "9": 100 }),
  // JLPT N3 ≈ B1, N2 ≈ B2, N1 ≈ C1.
  JLPT: list({ N5: 0, N4: 0, N3: 0, N2: 60, N1: 85 }),
  // AP 3 is the passing score.
  AP_EXAM: list({ "1": 0, "2": 0, "3": 35, "4": 50, "5": 70 }),
  OLYMPIAD_DIPLOMA: places([["Maktab", [30, 25, 20]], ["Tuman", [60, 50, 40]], ["Viloyat", [120, 105, 90]], ["Respublika", [180, 165, 150]], ["Xalqaro", [250, 225, 200]]]),
  ARTS_SPORTS: places([["Maktab", [15, 10, 5]], ["Tuman", [30, 25, 20]], ["Viloyat", [50, 40, 30]], ["Respublika", [80, 65, 50]], ["Xalqaro", [120, 100, 80]]]),
  IT_CERTIFICATE: list({
    "Boshlang‘ich (kurs sertifikati)": 15,
    "O‘rta (Google, Microsoft fundamentals)": 30,
    "Professional (Cisco CCNA, AWS, Oracle, Microsoft Associate)": 50,
  }),
}

const isXp = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_SCALE_XP

/**
 * Checks an admin's edited table against the type's default shape. Returns the
 * clean table, or a message saying what is wrong. Levels cannot be added,
 * removed or renamed; score bands can, within the exam's range.
 */
export function validateXpScale(typeCode: string, value: unknown): { scale: XpScale } | { error: string } {
  const base = DEFAULT_XP_SCALES[typeCode]
  if (!base) return { error: "Bu sertifikat turi uchun XP jadvali yo‘q." }
  const input = value as Partial<XpScale> | null
  if (!input || typeof input !== "object" || input.kind !== base.kind) return { error: "XP jadvali noto‘g‘ri." }
  if (base.kind === "NUMBER") {
    const bands = (input as NumberScale).bands
    if (!Array.isArray(bands) || bands.length === 0 || bands.length > 40) return { error: "Kamida bitta ball oralig‘i bo‘lsin (ko‘pi bilan 40 ta)." }
    const clean: { from: number; xp: number }[] = []
    for (const band of bands) {
      const from = Number(band?.from)
      if (!Number.isInteger(from) || from < base.min || from > base.max || (from - base.min) % base.step !== 0) {
        return { error: `Oraliq boshi ${base.min}–${base.max} ichida${base.step > 1 ? `, ${base.step} ga karrali` : ""} bo‘lsin.` }
      }
      if (!isXp(band?.xp)) return { error: `XP 0 dan ${MAX_SCALE_XP} gacha butun son bo‘lsin.` }
      if (clean.some((item) => item.from === from)) return { error: `${from} dan boshlanadigan oraliq ikki marta yozilgan.` }
      clean.push({ from, xp: band.xp })
    }
    return { scale: { ...base, bands: clean.sort((a, b) => a.from - b.from) } }
  }
  const items = (input as ListScale | NationalScale).items
  if (!Array.isArray(items)) return { error: "XP jadvali noto‘g‘ri." }
  const byLevel = new Map(items.map((item) => [String(item?.level), item]))
  const clean = []
  for (const item of base.items) {
    const edited = byLevel.get(item.level)
    if (!edited || !isXp(edited.xp)) return { error: `«${item.level}» uchun XP 0 dan ${MAX_SCALE_XP} gacha butun son bo‘lsin.` }
    if (base.kind === "NATIONAL" && "nativeXp" in item && item.nativeXp != null) {
      const native = (edited as { nativeXp?: unknown }).nativeXp
      if (!isXp(native)) return { error: `«${item.level}» (Ona tili) uchun XP 0 dan ${MAX_SCALE_XP} gacha butun son bo‘lsin.` }
      clean.push({ level: item.level, xp: edited.xp, nativeXp: native })
    } else clean.push({ level: item.level, xp: edited.xp })
  }
  return { scale: { ...base, items: clean } as XpScale }
}

export const IELTS_LEVELS = (DEFAULT_XP_SCALES.IELTS as ListScale).items.map((item) => item.level)
export const SAT_BANDS = (DEFAULT_XP_SCALES.SAT as NumberScale).bands
export const TOEFL_BANDS = (DEFAULT_XP_SCALES.TOEFL as NumberScale).bands

/** The table in force for a type: the admin's stored one when valid, else the default. Null for unscaled types. */
export function resolveXpScale(typeCode: string | null | undefined, stored?: unknown): XpScale | null {
  if (!typeCode || !DEFAULT_XP_SCALES[typeCode]) return null
  if (stored != null) {
    const checked = validateXpScale(typeCode, stored)
    if ("scale" in checked) return checked.scale
  }
  return DEFAULT_XP_SCALES[typeCode]
}

export const certificateScale = resolveXpScale

export function toScale(scaleOrCode: XpScale | string | null | undefined, stored?: unknown): XpScale | null {
  if (!scaleOrCode) return null
  if (typeof scaleOrCode === "string") return resolveXpScale(scaleOrCode, stored)
  return scaleOrCode
}

/** Choices for a dropdown, or null when the result is typed (scored exams). */
export function certificateLevels(scaleOrCode: XpScale | string | null | undefined): readonly string[] | null {
  const scale = toScale(scaleOrCode)
  return scale && scale.kind !== "NUMBER" ? scale.items.map((item) => item.level) : null
}

/** The typed range of a scored exam. */
export function certificateRange(scaleOrCode: XpScale | string | null | undefined) {
  const scale = toScale(scaleOrCode)
  return scale?.kind === "NUMBER" ? { min: scale.min, max: scale.max, step: scale.step } : null
}

// A Russian keyboard types А, В, С, Н that look like A, B, C, H.
const CYRILLIC_LOOKALIKES: Record<string, string> = { "А": "A", "В": "B", "С": "C", "Н": "H", "а": "A", "в": "B", "с": "C", "н": "H" }
const comparable = (value: string) => value.replace(/[АВСНавсн]/g, (letter) => CYRILLIC_LOOKALIKES[letter])
  .toUpperCase().replace(/[\s‘’'`ʻʼ\-—–()]/g, "").replace(/DARAJA$/, "")

/** "7" → "7.0", "b +" → "B+", "1 450" → "1450", "n2" → "N2": the result as the table writes it. */
export function normalizeCertificateResult(scaleOrCode: XpScale | string | null | undefined, result: string) {
  const scale = toScale(scaleOrCode)
  const value = result.trim()
  if (!scale) return value
  if (scale.kind === "NUMBER") return value.replace(/\s+/g, "").replace(new RegExp(`/${scale.max}$`), "")
  let key = value
  if (scale.kind === "LIST" && scale.format === "HALF_BAND") {
    const text = value.replace(",", ".").replace(/\s+/g, "")
    // Only whole and half bands exist; "6.45" must not round into 6.5.
    if (!/^\d(\.\d+)?$/.test(text) || !Number.isInteger(Number(text) * 2)) return value
    key = Number(text).toFixed(1)
  }
  const wanted = comparable(key)
  return scale.items.find((item) => comparable(item.level) === wanted)?.level ?? value
}

/** Whether a result fits the scale; any text fits a type without one. */
export function isValidCertificateResult(scaleOrCode: XpScale | string | null | undefined, result: string) {
  const scale = toScale(scaleOrCode)
  if (!scale) return true
  const value = normalizeCertificateResult(scale, result)
  if (scale.kind !== "NUMBER") return scale.items.some((item) => item.level === value)
  if (!/^\d{1,4}$/.test(value)) return false
  const score = Number(value)
  return score >= scale.min && score <= scale.max && (score - scale.min) % scale.step === 0
}

const isNativeLanguage = (subjectName: string | null | undefined) => (subjectName ?? "").trim().toLocaleLowerCase("uz") === "ona tili"

/**
 * The suggested XP for a certificate. Null when the type has no scale (then the
 * type's own default applies) or the result does not fit the scale (the form
 * and the server refuse such a result). A score below the lowest band earns 0.
 */
export function certificateXp(scaleOrCode: XpScale | string | null | undefined, result: string, subjectName?: string | null): number | null {
  const scale = toScale(scaleOrCode)
  if (!scale || !isValidCertificateResult(scale, result)) return null
  const value = normalizeCertificateResult(scale, result)
  if (scale.kind === "NUMBER") {
    const score = Number(value)
    return scale.bands.filter((band) => score >= band.from).sort((a, b) => b.from - a.from)[0]?.xp ?? 0
  }
  if (scale.kind === "NATIONAL") {
    const item = scale.items.find((entry) => entry.level === value)!
    return isNativeLanguage(subjectName) && item.nativeXp != null ? item.nativeXp : item.xp
  }
  return scale.items.find((item) => item.level === value)!.xp
}

/** National certificates are subject-specific: Ona tili and other subjects earn differently. */
export const certificateNeedsSubject = (scaleOrCode: XpScale | string | null | undefined) => toScale(scaleOrCode)?.kind === "NATIONAL"

/** Score bands as ranges people read: 1200–1240 → 55, …, below 1200 → 0. */
export function scoreRanges(scale: NumberScale) {
  const bands = [...scale.bands].sort((a, b) => a.from - b.from)
  const ranges = bands.map((band, index) => ({ from: band.from, to: index + 1 < bands.length ? bands[index + 1].from - scale.step : scale.max, xp: band.xp }))
  return bands.length && bands[0].from > scale.min ? [{ from: scale.min, to: bands[0].from - scale.step, xp: 0 }, ...ranges] : ranges
}

/** The whole table in one line, shown on the entry form. */
export function certificateScaleSummary(scaleOrCode: XpScale | string | null | undefined): string | null {
  const scale = toScale(scaleOrCode)
  if (!scale) return null
  if (scale.kind === "NUMBER") return `${scoreRanges(scale).map((range) => `${range.from}–${range.to}→${range.xp}`).join(" · ")} XP`
  if (scale.kind === "NATIONAL") {
    return `${scale.items.map((item) => `${item.level}→${item.xp}${item.nativeXp != null && item.nativeXp !== item.xp ? ` (Ona tili ${item.nativeXp})` : ""}`).join(" · ")} XP`
  }
  return `${scale.items.map((item) => `${item.level}→${item.xp}`).join(" · ")} XP`
}
