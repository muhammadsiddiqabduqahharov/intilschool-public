-- Additive only. Test on an isolated copy; verified recovery is required before live application.
CREATE TABLE school_requests (
 id UUID PRIMARY KEY, created_by UUID NOT NULL REFERENCES users(id), target_id UUID NOT NULL REFERENCES users(id),
 kind TEXT NOT NULL CHECK (kind IN ('CORRECTION','ACHIEVEMENT')), title TEXT NOT NULL, details TEXT NOT NULL,
 subject_id UUID REFERENCES subjects(id), achievement_date DATE, image_data TEXT NOT NULL DEFAULT '',
 status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED')),
 resolution TEXT NOT NULL DEFAULT '', reviewed_by UUID REFERENCES users(id), achievement_id UUID REFERENCES student_achievements(id),
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), reviewed_at TIMESTAMPTZ,
 CHECK (kind<>'ACHIEVEMENT' OR achievement_date IS NOT NULL)
);
CREATE INDEX school_requests_queue ON school_requests(status,created_at);
CREATE INDEX school_requests_owner ON school_requests(created_by,created_at);
CREATE TABLE lesson_substitutions (
 id UUID PRIMARY KEY, lesson_id UUID NOT NULL REFERENCES timetable_entries(id) ON DELETE RESTRICT,
 lesson_date DATE NOT NULL, absent_teacher_id UUID NOT NULL REFERENCES users(id), teacher_id UUID NOT NULL REFERENCES users(id),
 reason TEXT NOT NULL, created_by UUID NOT NULL REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 UNIQUE(lesson_id,lesson_date,absent_teacher_id), CHECK(teacher_id<>absent_teacher_id)
);
CREATE INDEX lesson_substitutions_date ON lesson_substitutions(lesson_date);
CREATE TABLE lesson_attendance (
 lesson_id UUID NOT NULL REFERENCES timetable_entries(id) ON DELETE RESTRICT, lesson_date DATE NOT NULL,
 student_id UUID NOT NULL REFERENCES users(id), class_id UUID NOT NULL REFERENCES classes(id),
 status TEXT NOT NULL CHECK(status IN ('PRESENT','LATE','ABSENT','EXCUSED')),
 note TEXT NOT NULL DEFAULT '', updated_by UUID NOT NULL REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY(lesson_id,lesson_date,student_id)
);
CREATE INDEX lesson_attendance_class_date ON lesson_attendance(class_id,lesson_date);
CREATE TABLE academic_rollovers (
 source_year TEXT PRIMARY KEY, target_year TEXT NOT NULL UNIQUE, actor_id UUID NOT NULL REFERENCES users(id),
 snapshot JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE class_enrollment_history (
 student_id UUID NOT NULL REFERENCES users(id), class_id UUID NOT NULL REFERENCES classes(id), academic_year TEXT NOT NULL,
 recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(student_id,class_id,academic_year)
);
CREATE TABLE admin_mfa (
 user_id UUID PRIMARY KEY REFERENCES users(id), encrypted_secret TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT FALSE,
 last_counter BIGINT NOT NULL DEFAULT -1, recovery_hashes JSONB NOT NULL DEFAULT '[]', created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
