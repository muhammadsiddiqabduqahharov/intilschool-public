import { db, json, requireSession } from "./server"

/**
 * The teachers directory, open to everyone signed in: who teaches, which
 * subjects, in which classes (from the timetable) and which class each one
 * leads. Contact details are for staff only and account details for admins;
 * changes go through the existing user and class endpoints.
 */
export async function listTeachers(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const viewer = auth.session.user
  const staff = viewer.role !== "STUDENT"
  const admin = viewer.role === "ADMIN"
  const sql = db()
  const [teachers, subjects, lessons, classes] = await Promise.all([
    sql`SELECT id, full_name, username, phone, email, must_change_password, last_login_at
      FROM users u
      WHERE u.status = 'ACTIVE' AND u.archived_at IS NULL
        AND (u.role = 'TEACHER' OR (u.role = 'STAFF' AND EXISTS (SELECT 1 FROM teacher_subjects ts WHERE ts.teacher_id = u.id)))
      ORDER BY full_name`,
    sql`SELECT ts.teacher_id, s.id, s.name FROM teacher_subjects ts JOIN subjects s ON s.id = ts.subject_id ORDER BY s.name`,
    // A co-teacher teaches the lesson too.
    sql`SELECT t.teacher_id, t.class_id, c.grade, c.section, s.name AS subject_name, count(*)::int AS weekly
      FROM (SELECT teacher_id, class_id, subject_id FROM timetable_entries
            UNION ALL SELECT co_teacher_id, class_id, subject_id FROM timetable_entries WHERE co_teacher_id IS NOT NULL) t
      JOIN classes c ON c.id = t.class_id AND c.is_active
      LEFT JOIN subjects s ON s.id = t.subject_id
      GROUP BY 1, 2, 3, 4, 5 ORDER BY c.grade, c.section, s.name`,
    sql`SELECT c.id, c.grade, c.section, c.is_active, c.homeroom_teacher_id, h.full_name AS homeroom_teacher_name,
        (SELECT count(*)::int FROM users u WHERE u.class_id = c.id AND u.role = 'STUDENT' AND u.status = 'ACTIVE' AND u.archived_at IS NULL) AS student_count
      FROM classes c LEFT JOIN users h ON h.id = c.homeroom_teacher_id
      WHERE c.is_active ORDER BY c.grade, c.section`,
  ])
  const className = (row: Record<string, unknown>) => `${row.grade}-${row.section}`
  return json({
    teachers: teachers.map((teacher) => {
      const id = String(teacher.id)
      const taught = lessons.filter((row) => String(row.teacher_id) === id)
      return {
        id,
        fullName: String(teacher.full_name),
        subjects: subjects.filter((row) => String(row.teacher_id) === id).map((row) => ({ id: String(row.id), name: String(row.name) })),
        lessons: taught.map((row) => ({ classId: String(row.class_id), className: className(row), subjectName: row.subject_name ? String(row.subject_name) : "", weekly: Number(row.weekly) })),
        weeklyLessons: taught.reduce((sum, row) => sum + Number(row.weekly), 0),
        homeroomClasses: classes.filter((row) => String(row.homeroom_teacher_id ?? "") === id).map((row) => ({ id: String(row.id), name: className(row) })),
        phone: staff ? String(teacher.phone ?? "") : "",
        email: staff ? String(teacher.email ?? "") : "",
        username: admin ? String(teacher.username) : "",
        mustChangePassword: admin ? Boolean(teacher.must_change_password) : false,
        lastLoginAt: admin ? teacher.last_login_at ?? null : null,
      }
    }),
    classes: classes.map((row) => ({
      id: String(row.id),
      name: className(row),
      grade: Number(row.grade),
      homeroomTeacherId: row.homeroom_teacher_id ? String(row.homeroom_teacher_id) : null,
      homeroomTeacherName: row.homeroom_teacher_name ? String(row.homeroom_teacher_name) : null,
      studentCount: Number(row.student_count),
    })),
  })
}
