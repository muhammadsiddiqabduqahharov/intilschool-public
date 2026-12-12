import type { TransactionSql } from 'postgres'

// One pupil contributes at most one day. Any unexcused missed lesson makes
// that day absent; otherwise a present/late mark makes it present.
export async function recountAttendance(sql: TransactionSql, studentId: string, month: string, actorId: string) {
  const rows = await sql`INSERT INTO attendance_summaries(student_id,month_key,present_days,unexcused_absences,updated_by)
    SELECT ${studentId},${month},COUNT(*) FILTER(WHERE present AND NOT absent),COUNT(*) FILTER(WHERE absent),${actorId}
    FROM (SELECT lesson_date,BOOL_OR(status='ABSENT') absent,BOOL_OR(status IN('PRESENT','LATE')) present
      FROM lesson_attendance WHERE student_id=${studentId} AND to_char(lesson_date,'YYYY-MM')=${month} GROUP BY lesson_date) daily
    ON CONFLICT(student_id,month_key) DO UPDATE SET present_days=EXCLUDED.present_days,
      unexcused_absences=EXCLUDED.unexcused_absences,updated_by=EXCLUDED.updated_by,updated_at=NOW()
    WHERE NOT attendance_summaries.manual_override RETURNING student_id`
  return rows.length > 0
}
