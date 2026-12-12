-- Grades 5–7 are visible only to super administrators.
--
-- The API opens its connections for everyone else with intil.hide_junior=on
-- (netlify/functions/server.ts). Those connections see no 5–7 class, none of
-- its pupils and none of their records; a hidden pupil cannot sign in. Every
-- other connection — super administrators, migrations, backups, academic
-- rollover — leaves the setting unset and sees every row.
--
-- FORCE applies the policies to the owning role the application connects as.
-- pg_dump therefore runs with --enable-row-security (scripts/backup.mjs).

CREATE OR REPLACE FUNCTION junior_grades_hidden() RETURNS boolean LANGUAGE sql STABLE
  AS $$ SELECT coalesce(current_setting('intil.hide_junior', true), '') = 'on' $$;

ALTER TABLE classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE classes FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON classes
  USING (NOT junior_grades_hidden() OR grade IS NULL OR grade NOT BETWEEN 5 AND 7);

-- A pupil is hidden with their class; staff have no class and stay visible.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON users
  USING (NOT junior_grades_hidden() OR users.class_id IS NULL
    OR EXISTS (SELECT 1 FROM classes c WHERE c.id = users.class_id));

-- Records of a hidden class or pupil disappear with them. The subqueries read
-- classes and users through the policies above.
ALTER TABLE attendance_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance_summaries FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON attendance_summaries
  USING (NOT junior_grades_hidden() OR EXISTS (SELECT 1 FROM users u WHERE u.id = attendance_summaries.student_id));

ALTER TABLE library_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_summaries FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON library_summaries
  USING (NOT junior_grades_hidden() OR EXISTS (SELECT 1 FROM users u WHERE u.id = library_summaries.student_id));

ALTER TABLE certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE certificates FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON certificates
  USING (NOT junior_grades_hidden() OR EXISTS (SELECT 1 FROM users u WHERE u.id = certificates.holder_id));

ALTER TABLE skill_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE skill_assessments FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON skill_assessments
  USING (NOT junior_grades_hidden() OR EXISTS (SELECT 1 FROM users u WHERE u.id = skill_assessments.student_id));

ALTER TABLE student_achievements ENABLE ROW LEVEL SECURITY;
ALTER TABLE student_achievements FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON student_achievements
  USING (NOT junior_grades_hidden() OR EXISTS (SELECT 1 FROM users u WHERE u.id = student_achievements.student_id));

ALTER TABLE school_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_requests FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON school_requests
  USING (NOT junior_grades_hidden() OR (
    EXISTS (SELECT 1 FROM users u WHERE u.id = school_requests.created_by)
    AND (school_requests.target_id IS NULL OR EXISTS (SELECT 1 FROM users u WHERE u.id = school_requests.target_id))));

ALTER TABLE timetable_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE timetable_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON timetable_entries
  USING (NOT junior_grades_hidden() OR EXISTS (SELECT 1 FROM classes c WHERE c.id = timetable_entries.class_id));

ALTER TABLE club_schedule_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE club_schedule_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON club_schedule_entries
  USING (NOT junior_grades_hidden() OR club_schedule_entries.class_id IS NULL
    OR EXISTS (SELECT 1 FROM classes c WHERE c.id = club_schedule_entries.class_id));

ALTER TABLE lesson_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_occurrences FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON lesson_occurrences
  USING (NOT junior_grades_hidden() OR EXISTS (SELECT 1 FROM classes c WHERE c.id = lesson_occurrences.class_id));

ALTER TABLE lesson_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_attendance FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON lesson_attendance
  USING (NOT junior_grades_hidden() OR (
    EXISTS (SELECT 1 FROM classes c WHERE c.id = lesson_attendance.class_id)
    AND EXISTS (SELECT 1 FROM users u WHERE u.id = lesson_attendance.student_id)));

ALTER TABLE class_enrollment_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_enrollment_history FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON class_enrollment_history
  USING (NOT junior_grades_hidden() OR (
    EXISTS (SELECT 1 FROM classes c WHERE c.id = class_enrollment_history.class_id)
    AND EXISTS (SELECT 1 FROM users u WHERE u.id = class_enrollment_history.student_id)));

ALTER TABLE teacher_choices ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_choices FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON teacher_choices
  USING (NOT junior_grades_hidden() OR (
    (teacher_choices.class_id IS NULL OR EXISTS (SELECT 1 FROM classes c WHERE c.id = teacher_choices.class_id))
    AND EXISTS (SELECT 1 FROM users u WHERE u.id = teacher_choices.student_id)));

ALTER TABLE conduct_nominations ENABLE ROW LEVEL SECURITY;
ALTER TABLE conduct_nominations FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON conduct_nominations
  USING (NOT junior_grades_hidden() OR (
    (conduct_nominations.class_id IS NULL OR EXISTS (SELECT 1 FROM classes c WHERE c.id = conduct_nominations.class_id))
    AND EXISTS (SELECT 1 FROM users u WHERE u.id = conduct_nominations.student_id)));

ALTER TABLE conduct_nominators ENABLE ROW LEVEL SECURITY;
ALTER TABLE conduct_nominators FORCE ROW LEVEL SECURITY;
CREATE POLICY junior_grades ON conduct_nominators
  USING (NOT junior_grades_hidden() OR conduct_nominators.class_id IS NULL
    OR EXISTS (SELECT 1 FROM classes c WHERE c.id = conduct_nominators.class_id));
