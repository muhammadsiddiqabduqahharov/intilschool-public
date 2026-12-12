-- Apply first to an isolated restored copy. Existing data is never reset.
ALTER TABLE school_requests ADD COLUMN payload_hash TEXT NOT NULL DEFAULT '';
CREATE TABLE lesson_occurrences (
 lesson_id UUID NOT NULL REFERENCES timetable_entries(id) ON DELETE RESTRICT,
 lesson_date DATE NOT NULL, class_id UUID NOT NULL REFERENCES classes(id),
 teacher_ids UUID[] NOT NULL, student_ids UUID[] NOT NULL, snapshot JSONB NOT NULL,
 PRIMARY KEY(lesson_id,lesson_date)
);
-- Preserve the best available legacy context; prior unrecorded timetable edits cannot be reconstructed.
INSERT INTO lesson_occurrences
 SELECT a.lesson_id,a.lesson_date,t.class_id,
 ARRAY(SELECT COALESCE(sub.teacher_id,x.id) FROM unnest(ARRAY[t.teacher_id,t.co_teacher_id]) x(id)
 LEFT JOIN lesson_substitutions sub ON sub.lesson_id=t.id AND sub.lesson_date=a.lesson_date AND sub.absent_teacher_id=x.id WHERE x.id IS NOT NULL),
 ARRAY(SELECT u.id FROM users u WHERE u.class_id=t.class_id AND u.role='STUDENT'),
 to_jsonb(t) || jsonb_build_object('grade',c.grade,'section',c.section,'subject_name',s.name,'starts',COALESCE(t.custom_start_time,slot.start_time),'ends',COALESCE(t.custom_end_time,slot.end_time))
 FROM (SELECT DISTINCT lesson_id,lesson_date FROM lesson_attendance) a JOIN timetable_entries t ON t.id=a.lesson_id
 JOIN classes c ON c.id=t.class_id JOIN subjects s ON s.id=t.subject_id JOIN time_slots slot ON slot.id=t.time_slot_id;
CREATE TABLE security_attempts (key TEXT PRIMARY KEY, failures INT NOT NULL DEFAULT 0, window_start TIMESTAMPTZ NOT NULL DEFAULT NOW());
CREATE TABLE backup_verifications (checksum TEXT PRIMARY KEY, verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), verified_by UUID NOT NULL REFERENCES users(id), source_year TEXT NOT NULL);
UPDATE schools SET academic_year=replace(academic_year,'-','–');
UPDATE classes SET academic_year=replace(academic_year,'-','–');

-- Every schedule writer sees future substitutions, including writes from other API routes.
CREATE FUNCTION validate_future_substitutions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS (
  SELECT 1 FROM lesson_substitutions sub JOIN timetable_entries source ON source.id=sub.lesson_id
  JOIN time_slots ss ON ss.id=source.time_slot_id
  WHERE sub.lesson_date >= (NOW() AT TIME ZONE 'Asia/Tashkent')::date AND (
   source.weekday <> EXTRACT(ISODOW FROM sub.lesson_date)
   OR sub.absent_teacher_id NOT IN (source.teacher_id, COALESCE(source.co_teacher_id,source.teacher_id))
   OR NOT EXISTS (SELECT 1 FROM users u JOIN teacher_subjects ts ON ts.teacher_id=u.id WHERE u.id=sub.teacher_id AND u.role='TEACHER' AND u.status='ACTIVE' AND u.archived_at IS NULL AND ts.subject_id=source.subject_id)
   OR EXISTS (SELECT 1 FROM timetable_entries other JOIN time_slots os ON os.id=other.time_slot_id
      JOIN LATERAL (VALUES(other.teacher_id),(other.co_teacher_id)) a(id) ON a.id IS NOT NULL
      LEFT JOIN lesson_substitutions replacement ON replacement.lesson_id=other.id AND replacement.lesson_date=sub.lesson_date AND replacement.absent_teacher_id=a.id
      WHERE other.weekday=source.weekday AND NOT(other.id=source.id AND a.id=sub.absent_teacher_id)
      AND COALESCE(replacement.teacher_id,a.id)=sub.teacher_id
      AND COALESCE(other.custom_start_time,os.start_time)<COALESCE(source.custom_end_time,ss.end_time)
      AND COALESCE(other.custom_end_time,os.end_time)>COALESCE(source.custom_start_time,ss.start_time))
   OR EXISTS (SELECT 1 FROM club_schedule_entries club WHERE club.is_active AND club.weekday=source.weekday AND club.teacher_id=sub.teacher_id
      AND club.start_time<COALESCE(source.custom_end_time,ss.end_time) AND club.end_time>COALESCE(source.custom_start_time,ss.start_time))
  )
 ) THEN RAISE EXCEPTION 'FUTURE_SUBSTITUTION_CONFLICT' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER check_lesson_substitutions AFTER INSERT OR UPDATE ON timetable_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_future_substitutions();
CREATE CONSTRAINT TRIGGER check_club_substitutions AFTER INSERT OR UPDATE ON club_schedule_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_future_substitutions();
CREATE CONSTRAINT TRIGGER check_user_substitutions AFTER UPDATE ON users DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_future_substitutions();
CREATE CONSTRAINT TRIGGER check_subject_substitutions AFTER DELETE OR UPDATE ON teacher_subjects DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION validate_future_substitutions();
CREATE TABLE media_leases (owner UUID NOT NULL, media_key TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, PRIMARY KEY(owner,media_key));
