-- Update default time_slots bell schedule
UPDATE time_slots SET start_time = '08:30', end_time = '09:15' WHERE period_number = 1;
UPDATE time_slots SET start_time = '09:25', end_time = '10:10' WHERE period_number = 2;
UPDATE time_slots SET start_time = '10:20', end_time = '11:05' WHERE period_number = 3;
UPDATE time_slots SET start_time = '11:15', end_time = '12:00' WHERE period_number = 4;
UPDATE time_slots SET start_time = '12:45', end_time = '13:30' WHERE period_number = 5;
UPDATE time_slots SET start_time = '13:40', end_time = '14:25' WHERE period_number = 6;
UPDATE time_slots SET start_time = '14:35', end_time = '15:20' WHERE period_number = 7;
UPDATE time_slots SET start_time = '15:30', end_time = '16:15' WHERE period_number = 8;
UPDATE time_slots SET start_time = '16:25', end_time = '17:10' WHERE period_number = 9;

-- For grades 5, 6, 7, 8: 4th period starts at 11:50 and ends at 12:35 after the 45-min big break (11:05 - 11:50)
UPDATE timetable_entries te
SET custom_start_time = '11:50', custom_end_time = '12:35'
FROM classes c, time_slots ts
WHERE te.class_id = c.id
  AND te.time_slot_id = ts.id
  AND c.grade BETWEEN 5 AND 8
  AND ts.period_number = 4;
