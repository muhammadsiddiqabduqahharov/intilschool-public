import { describe, expect, it } from "vitest"

import { classLeaderboards, schoolTopStudents, topClasses } from "../shared/league-rankings"

const student = (studentId: string, className: string, totalXp: number) => ({ studentId, fullName: `O‘quvchi ${studentId}`, className, totalXp })

describe("league rankings", () => {
  const rows = [
    student("a1", "9-A", 120), student("a2", "9-A", 0), student("a3", "9-A", 60), student("a4", "9-A", 20),
    student("b1", "9-B", 90), student("b2", "9-B", 90),
    student("v1", "10-V", 300), student("v2", "10-V", 0), student("v3", "10-V", 0), student("v4", "10-V", 0), student("v5", "10-V", 0), student("v6", "10-V", 0),
    student("g1", "5-G", 0), student("g2", "5-G", 0),
    student("c1", "11-A", 30),
  ]

  it("builds the school podium from students with XP only, keeping server order on ties", () => {
    expect(schoolTopStudents(rows).map((row) => [row.studentId, row.place])).toEqual([["v1", 1], ["a1", 2], ["b1", 3]])
    expect(schoolTopStudents([student("x", "9-A", 0)])).toEqual([])
  })

  it("keeps every class, in grade and section order, with its own top students", () => {
    const boards = classLeaderboards(rows, 2)
    expect(boards.map((board) => board.className)).toEqual(["5-G", "9-A", "9-B", "10-V", "11-A"])
    const nineA = boards.find((board) => board.className === "9-A")!
    expect(nineA.top.map((row) => [row.studentId, row.place])).toEqual([["a1", 1], ["a3", 2]])
    expect(nineA).toMatchObject({ studentCount: 4, activeCount: 3, totalXp: 200, averageXp: 50 })
    expect(boards.find((board) => board.className === "5-G")!.top).toEqual([])
  })

  it("ranks classes by average XP so a big class cannot win by size alone", () => {
    // 10-V has the most XP (300) but six students: 50 per student, behind 9-B (90).
    // 9-A also averages 50; the tie goes to the larger total, so 10-V stays ahead of 9-A.
    const classes = topClasses(classLeaderboards(rows))
    expect(classes.map((board) => board.className)).toEqual(["9-B", "10-V", "9-A"])
    expect(classes.every((board) => board.totalXp > 0)).toBe(true)
  })

  it("breaks equal averages by total XP and ignores classes without XP", () => {
    const tied = classLeaderboards([student("p", "7-A", 50), student("q1", "7-B", 50), student("q2", "7-B", 50), student("z", "7-V", 0)])
    expect(topClasses(tied).map((board) => board.className)).toEqual(["7-B", "7-A"])
  })
})
