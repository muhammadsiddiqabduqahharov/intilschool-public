export type PublicSiteSettings = {
  name: string; tagline: string; introduction: string; about: string;
  address: string; phone: string; email: string; officeHours: string; heroImage: string
}
export type PublicSchoolOption = { id: string; name: string; shortName: string; region: string }
export type PublicSchoolStats = {
  classesCount: number; studentsCount: number; teachersCount: number;
  subjectsCount: number; weeklyLessonsCount: number; clubsCount: number
}
export type PublicLeader = { name: string; position: string }
export type PublicSubjectInfo = { name: string; color: string }
export type PublicShiftSummary = {
  shiftNumber: 1 | 2
  grades: number[]
  startTime: string
  endTime: string
  lessonCount: number
}
export type PublicBellSchedule = {
  lessonDurationMinutes: number
  bigBreakEnabled: boolean
  bigBreakMinutes: number
  bigBreakAfter: number
  saturdayLessonsEnabled: boolean
  shifts: PublicShiftSummary[]
  secondShiftPeriodFrom: number | null
  secondShiftGrades: number[]
}
export type PublicNews = { id: string; title: string; excerpt: string; category: string; publishedAt: string; image: string; content?: string }
export type PublicTeacher = { id: string; name: string; subjects: string[]; biography: string; photo: string }
export type PublicSiteData = {
  school: Omit<PublicSiteSettings, 'heroImage'> & {
    heroImage: string
    id?: string
    shortName?: string
    region?: string
    directorName?: string
    academicYear?: string
    saturdayLessonsEnabled?: boolean
  }
  schools?: PublicSchoolOption[]
  stats?: PublicSchoolStats
  leadership?: PublicLeader[]
  subjects?: PublicSubjectInfo[]
  bellSchedule?: PublicBellSchedule | null
  news: PublicNews[]
  teachers: PublicTeacher[]
}

export type PublicPupil = {
  rank: number
  name: string
  className: string
  grade: number
  xp: number
  achievementsCount: number
  teacherChoices: number
}

export type PublicClassRank = {
  rank: number
  name: string
  grade: number
  xp: number
  pupils: number
  average: number
}

export type PublicSubjectMonth = {
  monthKey: string
  subjectName: string
  subjectColor: string
  nominationName: string
  notes: string
  winnerName: string | null
  winnerClassName: string | null
}

export type PublicLeagueStats = {
  monthlyTotalXp: number
  yearlyTotalXp: number
  monthlyActivePupils: number
  yearlyActivePupils: number
  activeClassesCount: number
  topMonthlyXp: number
  topYearlyXp: number
  leadingClassMonthly: string | null
  leadingClassYearly: string | null
}

export type PublicLeagueData = {
  month: string
  mainMonth: string
  academicYear: string
  availableMonths: string[]
  monthly: PublicPupil[]
  yearly: PublicPupil[]
  classes: PublicClassRank[]
  yearlyClasses: PublicClassRank[]
  subjectMonth: PublicSubjectMonth | null
  stats: PublicLeagueStats
}

export const PUBLIC_SITE_DEFAULTS: PublicSiteSettings = {
  name: 'INTILSCHOOL', tagline: 'Bilim. Izlanish. Imkoniyat.',
  introduction: 'O‘rganishga qiziqish, mustaqil fikrlash va birgalikda rivojlanish uchun bir makon. Maktabimiz hayoti bilan tanishing.',
  about: 'INTILSCHOOL maktab jamoasini birlashtiradi. Bu yerda maktab hayoti, yangiliklar va ustozlar bilan tanishishingiz mumkin.',
  address: '', phone: '', email: '', officeHours: '', heroImage: '',
}
