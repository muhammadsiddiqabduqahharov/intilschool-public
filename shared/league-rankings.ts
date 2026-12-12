/**
 * Class and school rankings derived from one league leaderboard (month or year).
 *
 * Rows arrive already ordered by the server's tie-breakers (priority, absences,
 * books, name); sorting here is stable, so equal XP keeps that order.
 * Classes are compared by average XP per student: a large class must not win
 * only because it has more students.
 */
export type RankableStudent = { studentId: string; fullName: string; className: string; totalXp: number }

export type PlacedStudent<T extends RankableStudent> = T & { place: number }

export type ClassLeaderboard<T extends RankableStudent> = {
  className: string
  grade: number
  section: string
  studentCount: number
  activeCount: number
  totalXp: number
  averageXp: number
  top: PlacedStudent<T>[]
}

import { CLASS_SECTIONS } from "./school-codes"

function parseClassName(className: string) {
  const match = /^(\d+)-(.+)$/.exec(className)
  return match ? { grade: Number(match[1]), section: match[2] } : { grade: 0, section: className }
}

function compareClasses(left: { grade: number; section: string; className: string }, right: { grade: number; section: string; className: string }) {
  const sectionRank = (section: string) => {
    const index = (CLASS_SECTIONS as readonly string[]).indexOf(section)
    return index < 0 ? CLASS_SECTIONS.length : index
  }
  return left.grade - right.grade || sectionRank(left.section) - sectionRank(right.section) || left.className.localeCompare(right.className)
}

function byXp<T extends RankableStudent>(rows: T[]) {
  return rows
    .map((row, index) => ({ row, index }))
    .sort((left, right) => right.row.totalXp - left.row.totalXp || left.index - right.index)
    .map(({ row }) => row)
}

function placed<T extends RankableStudent>(rows: T[], limit: number): PlacedStudent<T>[] {
  return rows.filter((row) => row.totalXp > 0).slice(0, limit).map((row, index) => ({ ...row, place: index + 1 }))
}

/** School-wide podium: students without XP never take a place. */
export function schoolTopStudents<T extends RankableStudent>(rows: T[], limit = 3): PlacedStudent<T>[] {
  return placed(byXp(rows), limit)
}

/** One board per class, in grade/section order, each with its strongest students. */
export function classLeaderboards<T extends RankableStudent>(rows: T[], limit = 5): ClassLeaderboard<T>[] {
  const groups = new Map<string, T[]>()
  for (const row of rows) groups.set(row.className, [...(groups.get(row.className) ?? []), row])
  return [...groups.entries()]
    .map(([className, students]) => {
      const sorted = byXp(students)
      const totalXp = sorted.reduce((sum, row) => sum + Math.max(0, row.totalXp), 0)
      return {
        className,
        ...parseClassName(className),
        studentCount: sorted.length,
        activeCount: sorted.filter((row) => row.totalXp > 0).length,
        totalXp,
        averageXp: sorted.length ? Math.round((totalXp / sorted.length) * 10) / 10 : 0,
        top: placed(sorted, limit),
      }
    })
    .sort(compareClasses)
}

/** Strongest classes by average XP; ties go to total XP, then the best student's XP. */
export function topClasses<T extends RankableStudent>(boards: ClassLeaderboard<T>[], limit = 3): ClassLeaderboard<T>[] {
  const exactAverage = (board: ClassLeaderboard<T>) => (board.studentCount ? board.totalXp / board.studentCount : 0)
  return boards
    .filter((board) => board.totalXp > 0)
    .sort((left, right) =>
      exactAverage(right) - exactAverage(left)
      || right.totalXp - left.totalXp
      || (right.top[0]?.totalXp ?? 0) - (left.top[0]?.totalXp ?? 0)
      || compareClasses(left, right))
    .slice(0, limit)
}
