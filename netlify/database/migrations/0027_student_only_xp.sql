-- Existing non-student ledger rows remain as history, but can never award XP.
UPDATE student_achievements a SET status='REVOKED', revoked_at=COALESCE(revoked_at,NOW()),
  revoke_reason='XP faqat o‘quvchilar uchun.'
FROM users u WHERE u.id=a.student_id AND u.role <> 'STUDENT' AND a.status='APPROVED';

CREATE OR REPLACE FUNCTION require_student_xp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='APPROVED' AND NOT EXISTS (SELECT 1 FROM users WHERE id=NEW.student_id AND role='STUDENT') THEN
    RAISE EXCEPTION 'XP_STUDENT_REQUIRED' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER student_only_xp BEFORE INSERT OR UPDATE ON student_achievements
FOR EACH ROW EXECUTE FUNCTION require_student_xp();

CREATE OR REPLACE FUNCTION revoke_nonstudent_xp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.role <> 'STUDENT' AND OLD.role = 'STUDENT' THEN
    UPDATE student_achievements SET status='REVOKED', revoked_at=NOW(), revoke_reason='XP faqat o‘quvchilar uchun.'
      WHERE student_id=NEW.id AND status='APPROVED';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER revoke_xp_on_role_change AFTER UPDATE OF role ON users
FOR EACH ROW EXECUTE FUNCTION revoke_nonstudent_xp();
