-- O‘quvchi fan yutug‘idan avtomatik yaratilgan ustoz XP yozuvlarini
-- manba yutuq bo‘yicha tez va xavfsiz topish uchun qisman indeks.
CREATE INDEX IF NOT EXISTS idx_achievements_teacher_reward_source
  ON student_achievements ((metadata->>'sourceAchievementId'))
  WHERE metadata->>'awardMode' = 'TEACHER_FROM_STUDENT';

