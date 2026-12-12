import { describe, expect, it } from "vitest"

import { IELTS_LEVELS, SAT_BANDS, TOEFL_BANDS, certificateLevels, certificateXp, isValidCertificateResult, normalizeCertificateResult } from "../shared/certificate-xp"

const xps = (code: string, results: readonly (string | number)[]) => results.map((result) => certificateXp(code, String(result)))

describe("certificate XP scale", () => {
  it("pays a national certificate by level, Ona tili on its own scale", () => {
    const national = (result: string, subject: string) => certificateXp("NATIONAL_SUBJECT", result, subject)
    expect(["C", "C+", "B", "B+", "A", "A+"].map((level) => national(level, "Ona tili"))).toEqual([25, 25, 40, 40, 60, 60])
    expect(["C", "C+", "B", "B+", "A", "A+"].map((level) => national(level, "Matematika"))).toEqual([30, 30, 50, 50, 75, 75])
    expect(certificateXp("NATIONAL_LANGUAGE", "b+", "Ingliz tili")).toBe(50)
    expect(certificateXp("NATIONAL_LANGUAGE", "В+", "Ona tili")).toBe(40) // Cyrillic В
    expect(certificateXp("NATIONAL_LANGUAGE", "B2", "Ingliz tili")).toBe(45)
    expect(certificateXp("NATIONAL_LANGUAGE", "C1", "Ingliz tili")).toBe(60)
    expect(certificateXp("NATIONAL_LANGUAGE", "B1", "Ingliz tili")).toBe(0)
    expect(certificateXp("NATIONAL_SUBJECT", "D", "Fizika")).toBeNull()
  })

  it("pays every IELTS band, earning 0 XP up to 5.0 and scaled XP from 5.5", () => {
    expect(xps("IELTS", IELTS_LEVELS)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 35, 45, 55, 60, 70, 80, 100, 120])
    expect(certificateXp("IELTS", "7")).toBe(60)
    expect(certificateXp("IELTS", "6,5")).toBe(55)
    expect(certificateXp("IELTS", "5.0")).toBe(0)
    expect(normalizeCertificateResult("IELTS", "8")).toBe("8.0")
    expect(isValidCertificateResult("IELTS", "5.0")).toBe(true)
  })

  it("refuses IELTS results that are not a half band", () => {
    for (const bad of ["6.25", "6.45", "9.5", "0", "10", "abc", ""]) {
      expect(isValidCertificateResult("IELTS", bad)).toBe(false)
      expect(certificateXp("IELTS", bad)).toBeNull()
    }
  })

  it("awards 0 XP for SAT below 1200 and allows adding it, then pays by 50-point band", () => {
    for (const low of [400, 800, 1000, 1190]) {
      expect(isValidCertificateResult("SAT", String(low))).toBe(true)
      expect(certificateXp("SAT", String(low))).toBe(0)
    }
    expect(xps("SAT", [400, 800, 1000, 1190])).toEqual([0, 0, 0, 0])
    expect(xps("SAT", [1200, 1220, 1240, 1250, 1290, 1300, 1310, 1340, 1350, 1390, 1400, 1440, 1450, 1490, 1500, 1540, 1550, 1600]))
      .toEqual([55, 55, 55, 60, 60, 65, 65, 65, 70, 70, 75, 75, 85, 85, 100, 100, 120, 120])
  })

  it("reads SAT scores as people write them and refuses impossible ones", () => {
    expect(certificateXp("SAT", "1 450")).toBe(85)
    expect(certificateXp("SAT", "1450/1600")).toBe(85)
    expect(certificateXp("SAT", "1000")).toBe(0)
    for (const bad of ["1455", "1700", "390", "abc", ""]) expect(isValidCertificateResult("SAT", bad)).toBe(false)
  })

  it("pays TOEFL iBT as the equivalent IELTS band, awarding 0 XP below 46", () => {
    for (const low of [0, 31, 35, 45]) {
      expect(isValidCertificateResult("TOEFL", String(low))).toBe(true)
      expect(certificateXp("TOEFL", String(low))).toBe(0)
    }
    expect(xps("TOEFL", [0, 31, 32, 35, 46, 60, 79, 94, 101, 102, 110, 115, 118, 120])).toEqual(
      xps("IELTS", ["3.5", "3.5", "4.5", "5.0", "5.5", "6.0", "6.5", "7.0", "7.0", "7.5", "8.0", "8.5", "9.0", "9.0"]))
    expect(isValidCertificateResult("TOEFL", "121")).toBe(false)
  })

  it("never pays a higher numeric score less", () => {
    for (const [code, min, max, step, bands] of [["SAT", 400, 1600, 10, SAT_BANDS], ["TOEFL", 0, 120, 1, TOEFL_BANDS]] as const) {
      let previous = -1
      for (let score = min; score <= max; score += step) {
        const xp = certificateXp(code, String(score))!
        expect(xp).toBeGreaterThanOrEqual(previous)
        previous = xp
      }
      const floors = bands.map((band) => band.from)
      expect(floors).toEqual(floors.toSorted((a, b) => a - b))
    }
  })

  it("never pays a higher level less on any list scale", () => {
    for (const code of ["CEFR_ENGLISH", "TORFL", "GERMAN_FRENCH", "TOPIK", "HSK", "JLPT", "AP_EXAM", "IT_CERTIFICATE"]) {
      const amounts = xps(code, certificateLevels(code)!)
      expect(amounts, code).toEqual(amounts.toSorted((a, b) => a! - b!))
    }
  })

  it("pays the languages by CEFR level and difficulty, awarding 0 XP for beginner levels", () => {
    const levels = ["A1", "A2", "B1", "B2", "C1", "C2"]
    expect(xps("CEFR_ENGLISH", levels)).toEqual([0, 0, 0, 45, 60, 75])
    expect(xps("TORFL", levels)).toEqual([0, 0, 0, 40, 55, 70])
    expect(xps("GERMAN_FRENCH", levels)).toEqual([0, 0, 0, 50, 65, 80])
    expect(xps("TOPIK", [1, 2, 3, 4, 5, 6])).toEqual([0, 0, 0, 50, 65, 80])
    expect(xps("HSK", [1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([0, 0, 0, 50, 65, 80, 100, 100, 100])
    expect(xps("JLPT", ["N5", "N4", "N3", "N2", "N1"])).toEqual([0, 0, 0, 60, 85])
    expect(certificateXp("JLPT", "n2")).toBe(60)
    expect(certificateXp("CEFR_ENGLISH", "c1")).toBe(60)
    expect(certificateXp("CEFR_ENGLISH", "b1")).toBe(0)
  })

  it("pays AP from a passing 3 and awards 0 XP for 1 and 2", () => {
    expect(xps("AP_EXAM", [1, 2, 3, 4, 5])).toEqual([0, 0, 35, 50, 70])
    for (const low of [1, 2]) {
      expect(isValidCertificateResult("AP_EXAM", String(low))).toBe(true)
      expect(certificateXp("AP_EXAM", String(low))).toBe(0)
    }
  })

  it("pays olympiads like the school's olympiad rules, and arts/sports below them", () => {
    expect(certificateXp("OLYMPIAD_DIPLOMA", "Respublika — 1-o‘rin")).toBe(180)
    expect(certificateXp("OLYMPIAD_DIPLOMA", "respublika 1-o'rin")).toBe(180)
    expect(certificateXp("OLYMPIAD_DIPLOMA", "Xalqaro — 3-o‘rin")).toBe(200)
    expect(certificateXp("OLYMPIAD_DIPLOMA", "Maktab — 3-o‘rin")).toBe(20)
    expect(certificateXp("ARTS_SPORTS", "Viloyat — 1-o‘rin")).toBe(50)
    expect(certificateXp("OLYMPIAD_DIPLOMA", "4-o‘rin")).toBeNull()
  })

  it("leaves types without a scale to their own default", () => {
    expect(certificateXp("OTHER", "anything")).toBeNull()
    expect(certificateXp("TEACHER_CATEGORY", "Oliy")).toBeNull()
    expect(isValidCertificateResult("OTHER", "anything")).toBe(true)
  })
})
