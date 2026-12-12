import { academicPeriod, schoolDate, schoolMonth } from '../../shared/school-date'
import { hasBigBreak, hasTwoShifts, shiftSummaryForGrade, type BellSchedule } from '../../shared/bell-schedule'
import { CLASS_SECTIONS } from '../../shared/school-codes'
import type { PublicBellSchedule, PublicClassRank, PublicLeagueData, PublicPupil, PublicShiftSummary, PublicSubjectMonth } from '../../shared/public-site'
import { loadBellSchedule } from './bell-schedule-handlers'
import { computeLeague } from './league-handlers'
import { cached, cachedJsonResponse } from './response-cache'
import { db } from './server'

/*
 * Read-only data for visitors who are not signed in: the league, the class
 * timetable and the club schedule. Requests without a session already hide
 * grades 5–7 (migration 0044). Pupils appear as "Given S." with their class —
 * never a full name, code, attendance, phone, email or UUID — because these
 * pages are public and must offer zero information disclosure / hack vectors.
 */

/** "Familiya Ism Otasining ismi" → "Ism F." */
export function publicPupilName(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return ''
  if (parts.length === 1) return parts[0]
  const [surname, given] = parts
  return `${given} ${surname.charAt(0)}.`
}

type LeagueRow = {
  rank: number
  fullName: string
  className: string
  totalXp: number
  teacherChoices?: number
  achievementCount?: number
}

function topPupils(rows: LeagueRow[], limit = 100): PublicPupil[] {
  return rows.filter((row) => row.rank > 0 && row.totalXp > 0).slice(0, limit)
    .map((row) => ({
      rank: row.rank,
      name: publicPupilName(row.fullName),
      className: row.className,
      grade: parseInt(row.className, 10) || 0,
      xp: row.totalXp,
      achievementsCount: Number(row.achievementCount ?? 0),
      teacherChoices: Number(row.teacherChoices ?? 0),
    }))
}

/** Classes compared by average XP per pupil, so a small class competes fairly. */
function computeClasses(rows: LeagueRow[]): PublicClassRank[] {
  const classes = new Map<string, { xp: number; pupils: number; grade: number }>()
  for (const row of rows) {
    if (!row.className) continue
    const grade = parseInt(row.className, 10) || 0
    const entry = classes.get(row.className) ?? { xp: 0, pupils: 0, grade }
    entry.xp += row.totalXp
    entry.pupils += 1
    classes.set(row.className, entry)
  }
  return [...classes.entries()]
    .map(([name, value]) => ({
      name,
      grade: value.grade,
      xp: value.xp,
      pupils: value.pupils,
      average: Math.round((value.xp / value.pupils) * 10) / 10,
    }))
    .filter((item) => item.xp > 0)
    .sort((a, b) => b.average - a.average || b.xp - a.xp)
    .map((item, index) => ({
      rank: index + 1,
      ...item,
    }))
}

async function activeAcademicMonths(yearStartMonth: string, yearEndMonth: string): Promise<string[]> {
  const sql = db()
  const rows = await sql`
    SELECT a.month_key
    FROM student_achievements a
    WHERE a.status = 'APPROVED'
      AND a.month_key BETWEEN ${yearStartMonth} AND ${yearEndMonth}
    GROUP BY a.month_key
    HAVING COALESCE(SUM(a.xp), 0) > 0
    ORDER BY a.month_key ASC
  `
  return rows.map((r) => String(r.month_key))
}

export async function publicLeague(request: Request) {
  const current = schoolMonth()
  const period = academicPeriod(current)

  // Query only months that have approved XP > 0
  const activeMonths = await cached<string[]>(`public-active-months:${period.year}`, 30_000, async () => {
    return activeAcademicMonths(period.start, period.end)
  })

  // The main (default) month is the latest month that has XP > 0
  const latestActiveMonth = activeMonths.length > 0 ? activeMonths[activeMonths.length - 1] : current

  // Only allow valid months that have XP > 0; otherwise fallback to the latest active month
  const requested = new URL(request.url).searchParams.get('month') ?? ''
  const month = activeMonths.includes(requested) ? requested : latestActiveMonth

  return cachedJsonResponse<PublicLeagueData>(request, `public-league:${month}`, 60_000, async () => {
    const league = await computeLeague(month, false, { includePrevious: false, includeRules: false })
    const monthlyPupils = topPupils(league.leaderboard as LeagueRow[], 1000)
    const yearlyPupils = topPupils(league.yearlyLeaderboard as LeagueRow[], 1000)
    const classes = computeClasses(league.leaderboard as LeagueRow[])
    const yearlyClasses = computeClasses(league.yearlyLeaderboard as LeagueRow[])
    const subjectMonth: PublicSubjectMonth | null = league.subjectMonth ? {
      monthKey: league.subjectMonth.monthKey,
      subjectName: league.subjectMonth.subjectName,
      subjectColor: league.subjectMonth.subjectColor,
      nominationName: league.subjectMonth.nominationName,
      notes: league.subjectMonth.notes,
      winnerName: league.subjectMonth.winnerName ? publicPupilName(league.subjectMonth.winnerName) : null,
      winnerClassName: league.subjectMonth.winnerClassName,
    } : null

    const monthlyTotalXp = monthlyPupils.reduce((sum, p) => sum + p.xp, 0)
    const yearlyTotalXp = yearlyPupils.reduce((sum, p) => sum + p.xp, 0)

    return {
      month,
      mainMonth: latestActiveMonth,
      academicYear: `${academicPeriod(month).year}–${Number(academicPeriod(month).year) + 1}`,
      availableMonths: activeMonths,
      monthly: monthlyPupils,
      yearly: yearlyPupils,
      classes,
      yearlyClasses,
      subjectMonth,
      stats: {
        monthlyTotalXp,
        yearlyTotalXp,
        monthlyActivePupils: monthlyPupils.length,
        yearlyActivePupils: yearlyPupils.length,
        activeClassesCount: classes.length,
        topMonthlyXp: monthlyPupils[0]?.xp ?? 0,
        topYearlyXp: yearlyPupils[0]?.xp ?? 0,
        leadingClassMonthly: classes[0] ? `${classes[0].name} (${classes[0].average} XP)` : null,
        leadingClassYearly: yearlyClasses[0] ? `${yearlyClasses[0].name} (${yearlyClasses[0].average} XP)` : null,
      },
    }
  })
}

export async function buildPublicBellSummary(
  sql: ReturnType<typeof db>,
  saturdayLessonsEnabled: boolean,
  knownGrades?: number[],
): Promise<PublicBellSchedule | null> {
  const bell: BellSchedule | null = await loadBellSchedule(sql).catch(() => null)
  if (!bell) return null
  const activeGrades = knownGrades ?? (await sql`SELECT DISTINCT grade FROM classes WHERE is_active ORDER BY grade`.catch(() => []))
    .map((row) => Number(row.grade))
  const twoShift = hasTwoShifts(bell) && (bell.secondShiftGrades?.length ?? 0) > 0
  const shifts: PublicShiftSummary[] = []
  const primarySlots = bell.profiles[0]?.slots ?? []
  const splitFrom = twoShift ? Number(bell.secondShiftPeriodFrom) : null
  if (twoShift && splitFrom) {
    const secondGrades = (bell.secondShiftGrades ?? []).filter((g) => !activeGrades.length || activeGrades.includes(g))
    const firstGrades = activeGrades.filter((g) => !(bell.secondShiftGrades ?? []).includes(g))
    const firstSummary = shiftSummaryForGrade(bell, firstGrades[0] ?? 8)
    const secondSummary = shiftSummaryForGrade(bell, secondGrades[0] ?? (bell.secondShiftGrades?.[0] ?? 10))
    if (firstSummary) {
      shifts.push({
        shiftNumber: 1,
        grades: firstGrades,
        startTime: firstSummary.startTime,
        endTime: firstSummary.endTime,
        lessonCount: firstSummary.lessonCount,
      })
    }
    if (secondSummary) {
      shifts.push({
        shiftNumber: 2,
        grades: secondGrades.length ? secondGrades : [...(bell.secondShiftGrades ?? [])],
        startTime: secondSummary.startTime,
        endTime: secondSummary.endTime,
        lessonCount: secondSummary.lessonCount,
      })
    }
  } else if (primarySlots.length) {
    shifts.push({
      shiftNumber: 1,
      grades: activeGrades,
      startTime: primarySlots[0].startTime,
      endTime: primarySlots[primarySlots.length - 1].endTime,
      lessonCount: primarySlots.length,
    })
  }
  const firstProfile = bell.profiles[0]
  const bigBreakEnabled = hasBigBreak(bell)
  return {
    lessonDurationMinutes: bell.lessonDurationMinutes,
    bigBreakEnabled,
    bigBreakMinutes: bigBreakEnabled ? (firstProfile?.bigBreakMinutes ?? 15) : 0,
    bigBreakAfter: firstProfile?.bigBreakAfter ?? 3,
    saturdayLessonsEnabled,
    shifts,
    secondShiftPeriodFrom: splitFrom,
    secondShiftGrades: bell.secondShiftGrades ?? [],
  }
}

export async function publicTimetable(request?: Request) {
  return cachedJsonResponse(request, 'public-timetable', 60_000, async () => {
    const sql = db()
    const today = schoolDate()
    const [classes, entries, [vacationRow], [schoolRow]] = await Promise.all([
      sql`SELECT id, grade, section FROM classes WHERE is_active ORDER BY grade, ARRAY_POSITION(${[...CLASS_SECTIONS]}::text[], section), section`,
      sql`SELECT te.class_id, te.weekday, te.room, ts.period_number,
          COALESCE(te.custom_start_time, ts.start_time) AS start_time, COALESCE(te.custom_end_time, ts.end_time) AS end_time,
          s.name AS subject_name, u.full_name AS teacher_name, co.full_name AS co_teacher_name
        FROM timetable_entries te
        JOIN classes c ON c.id = te.class_id AND c.is_active
        JOIN subjects s ON s.id = te.subject_id
        JOIN users u ON u.id = te.teacher_id
        LEFT JOIN users co ON co.id = te.co_teacher_id
        JOIN time_slots ts ON ts.id = te.time_slot_id
        ORDER BY te.weekday, ts.period_number LIMIT 5000`,
      sql`SELECT title, start_date::text AS "startDate", end_date::text AS "endDate"
        FROM school_vacations
        WHERE is_active AND start_date <= ${today}::date AND end_date >= ${today}::date ORDER BY start_date ASC LIMIT 1`.catch(() => []),
      sql`SELECT saturday_lessons_enabled FROM schools LIMIT 1`.catch(() => []),
    ])
    const activeGrades = [...new Set(classes.map((row) => Number(row.grade)))].sort((a, b) => a - b)
    const bellSchedule = await buildPublicBellSummary(sql, Boolean(schoolRow?.saturday_lessons_enabled), activeGrades)
    const vacation = vacationRow ? {
      title: String(vacationRow.title),
      startDate: String(vacationRow.startDate),
      endDate: String(vacationRow.endDate),
    } : null
    return {
      classes: classes.map((row) => ({ id: String(row.id), grade: Number(row.grade), name: `${row.grade}-${row.section}` })),
      entries: entries.map((row) => ({
        classId: String(row.class_id), weekday: Number(row.weekday), period: Number(row.period_number),
        start: String(row.start_time).slice(0, 5), end: String(row.end_time).slice(0, 5),
        subject: String(row.subject_name), teacher: [row.teacher_name, row.co_teacher_name].filter(Boolean).join(', '), room: String(row.room ?? ''),
      })),
      vacation,
      bellSchedule,
    }
  })
}

export async function publicClubs(request?: Request) {
  return cachedJsonResponse(request, 'public-clubs', 60_000, async () => {
    const rows = await db()`SELECT club.name, club.category, club.weekday, club.start_time, club.end_time, club.room, club.target_classes,
        teacher.full_name AS teacher_name, class_group.grade, class_group.section
      FROM club_schedule_entries club
      JOIN users teacher ON teacher.id = club.teacher_id
      LEFT JOIN classes class_group ON class_group.id = club.class_id
      WHERE club.is_active
      ORDER BY club.weekday, club.start_time, club.name LIMIT 2000`
    // The description is left out: it holds staff notes such as source file names.
    return {
      clubs: rows.map((row) => ({
        name: String(row.name), category: String(row.category ?? ''), weekday: Number(row.weekday),
        start: String(row.start_time).slice(0, 5), end: String(row.end_time).slice(0, 5), room: String(row.room ?? ''),
        teacher: String(row.teacher_name), classes: row.grade ? `${row.grade}-${row.section}` : String(row.target_classes ?? ''),
      })),
    }
  })
}
