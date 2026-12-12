import type { XpSource } from "../shared/skills"
import type { ClassSection } from "../shared/school-codes"
import type { Certificate } from "@/features/skills/api"
import { tr } from "../shared/text"
export type Role = "ADMIN" | "STAFF" | "COORDINATOR" | "TEACHER" | "STUDENT"
export type UserStatus = "ACTIVE" | "INACTIVE"

export type User = {
  id: string
  username: string
  fullName: string
  firstName?: string
  lastName?: string
  middleName?: string
  birthDate?: string
  pinfl?: string
  country?: string
  region?: string
  district?: string
  address?: string
  institutionName?: string
  bio?: string
  futureGoal?: string
  role: Role
  isSuperAdmin?: boolean
  isGlobalAdmin?: boolean
  schoolId?: string
  schoolName?: string
  schoolShortName?: string
  status: UserStatus
  mustChangePassword: boolean
  classId: string | null
  className: string | null
  studentCode: string | null
  position: string | null
  phone: string
  email: string
  subjectIds?: string[]
  createdAt?: string
  lastLoginAt?: string | null
}

export type ClassGroup = {
  id: string
  grade: number
  section: ClassSection
  name: string
  track: "EXACT" | "NATURAL"
  academicYear: string
  room: string
  isActive: boolean
  studentCount: number
  /** Sinf rahbari: enters the class's certificates. */
  homeroomTeacherId: string | null
  homeroomTeacherName: string | null
}

export type Subject = {
  id: string
  name: string
  shortName: string
  color: string
  isActive: boolean
}

export type TeacherReference = { id: string; fullName: string; subjectIds: string[] }
export type TimeSlot = { id: string; periodNumber: number; startTime: string; endTime: string }

export type References = {
  classes: ClassGroup[]
  subjects: Subject[]
  teachers: TeacherReference[]
  historicalTeachers: { id: string; fullName: string }[]
  timeSlots: TimeSlot[]
  saturdayLessonsEnabled: boolean
}

export type TimetableEntry = {
  id: string
  classId: string
  className: string
  track: "EXACT" | "NATURAL"
  subjectId: string
  subjectName: string
  subjectColor: string
  teacherId: string
  teacherName: string
  coTeacherId: string | null
  coTeacherName: string | null
  weekday: number
  timeSlotId: string
  periodNumber: number
  startTime: string
  endTime: string
  room: string
}

export type ClubScheduleEntry = {
  id: string
  name: string
  category: string
  classId: string | null
  className: string | null
  teacherId: string
  teacherName: string
  weekday: number
  startTime: string
  endTime: string
  room: string
  description: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export type XpRule = {
  id: string
  category: "CERTIFICATE" | "OLYMPIAD" | "CHARACTER" | "ZAKOVAT" | "TEACHER_CHOICE" | "MANUAL"
  code: string
  label: string
  xp: number
  priority: number
}

export type LeagueRow = {
  rank: number
  studentId: string
  fullName: string
  className: string
  totalXp: number
  teacherChoices: number
  /* Management-only working fields; the server omits them for teachers and students. */
  studentCode?: string
  highestPriority?: number
  presentDays?: number
  unexcusedAbsences?: number
  booksRead?: number
  attendanceManual?: boolean
  achievementCount: number
}

export type SubjectMonth = {
  monthKey: string
  subjectId: string
  subjectName: string
  subjectColor: string
  nominationName: string
  notes: string
  winnerStudentId: string | null
  winnerName: string | null
  winnerClassName: string | null
}

export type LeagueData = { month: string; year: string; leaderboard: LeagueRow[]; previousLeaderboard: LeagueRow[]; yearlyLeaderboard: LeagueRow[]; subjectMonth: SubjectMonth | null; previousSubjectMonth: SubjectMonth | null; rules: XpRule[] }

export type AchievementCenterData = {
  year: string
  user: {
    id: string
    fullName: string
    role: Role
    detail: string
    studentCode: string | null
    yearlyXp: number
    lifetimeXp: number
    achievementCount: number
    certificateCount: number
  }
  yearlyXp: Array<{ year: string; xp: number; achievementCount: number }>
  monthlyXp: Array<{ monthKey: string; xp: number; achievementCount: number }>
  achievements: XpLedgerEntry[]
  rules: Array<{ id: string; category: XpRule["category"]; label: string; xp: number }>
}

/** One XP row with its full explanation. */
export type XpLedgerEntry = {
  id: string
  title: string
  details: string
  monthKey: string
  achievementDate: string
  xp: number
  status: "PENDING" | "APPROVED" | "REJECTED" | "REVOKED"
  category: XpRule["category"]
  source: XpSource
  certificateId: string | null
  ruleId?: string
  subjectId?: string | null
  rewardKind?: string | null
  ruleLabel: string
  subjectName: string | null
  awardedByName: string
  approvedByName: string | null
  recordedAt: string
  revokedByName: string | null
  revokedAt: string | null
  revokeReason: string
  evidenceReference: string | null
  imageUrl: string
}

export type TeacherAward = {
  id: string
  teacherId: string
  teacherName: string
  teacherSubjects: string
  awardType: "MONTHLY" | "YEARLY"
  periodKey: string
  title: string
  notes: string
  awardedAt: string
  awardedByName: string
  createdAt: string
  updatedAt: string
}

export type TeacherAwardsData = {
  year: string
  canAward: boolean
  currentUserId: string
  awards: TeacherAward[]
  teachers: Array<{ id: string; fullName: string; subjects: string }>
}

export type ConductNominee = {
  id: string
  place: number
  studentId: string
  fullName: string
  className: string | null
  reason: string
  nominatedByName: string | null
  updatedAt: string
}

export type ConductData = {
  periodKey: string
  permissions: { canManage: boolean; canNominateSchool: boolean; editableClassIds: string[] }
  school: ConductNominee[]
  classes: Array<{ id: string; name: string; grade: number; homeroomName: string | null; nominees: ConductNominee[] }>
  students: Array<{ id: string; fullName: string; classId: string }>
  nominators: Array<{ id: string; userId: string; fullName: string; role: Role; classId: string | null; className: string | null; createdAt: string }>
  candidates: Array<{ id: string; fullName: string; role: Role; position: string | null; homeroomClassIds: string[] }>
}

export type Podcast = {
  id: string
  monthKey: string
  title: string
  summary: string
  guestName: string
  durationMinutes: number | null
  status: "PLANNED" | "RECORDED" | "PUBLISHED"
  publishedUrl: string
  coverImage?: string | null
  recordedAt: string | null
  createdByName: string
  createdAt: string
  updatedAt: string
}

export type NewsPost = {
  id: string
  title: string
  excerpt: string
  content: string
  category: "NEWS" | "ANNOUNCEMENT" | "EVENT" | "ACHIEVEMENT"
  audience: "ALL" | "STUDENTS" | "TEACHERS" | "STAFF"
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED"
  coverImageUrl: string
  isPinned: boolean
  isPublic?: boolean
  publishedAt: string | null
  authorName: string
  createdAt: string
  updatedAt: string
}

export type TeamMember = {
  id: string
  fullName: string
  roleTitle: string
  bio: string
  bioEn?: string
  bioRu?: string
  bioKaa?: string
  futureGoals: string
  futureGoalsEn?: string
  futureGoalsRu?: string
  futureGoalsKaa?: string
  photo: string
  displayOrder: number
  isVisible: boolean
  createdAt: string
  updatedAt: string
}

export type PortfolioData = {
  student: { id: string; fullName: string; studentCode: string; className: string; track: "EXACT" | "NATURAL"; bio: string; futureGoal: string; publicProfileEnabled: boolean; totalXp: number; achievementCount: number }
  stats: { firstPlaceCount: number; secondPlaceCount: number; thirdPlaceCount: number; subjectWinnerCount: number; certificateCount: number }
  subjectWins: Array<{ monthKey: string; subjectId: string; subjectName: string; subjectColor: string; nominationName: string; notes: string; chosenByName: string | null; awardedAt: string }>
  achievements: Array<{ id: string; title: string; details: string; monthKey: string; achievementDate: string; xp: number; category: XpRule["category"]; ruleCode?: string; ruleLabel: string; rank?: number | null; stage?: string | null; subjectName: string | null; source: XpSource; awardedByName: string; approvedByName: string | null; evidenceReference: string | null; imageUrl: string }>
  certificates: Certificate[]
}

export const roleLabels: Record<Role, string> = {
  ADMIN: tr("Administrator"),
  STAFF: tr("Maktab ma’muriyati"),
  COORDINATOR: tr("Yutuqlar koordinatori"),
  TEACHER: tr("O‘qituvchi"),
  STUDENT: tr("O‘quvchi"),
}

// i18n-data-keys: subject names from the database and national curriculum
export const standardSubjectOptions = [
  "Algebra",
  "Adabiyot",
  "Astronomiya",
  "Biologiya",
  "Boshlang‘ich ta’lim",
  "CHQBT",
  "Chizmachilik",
  "Davlat va huquq asoslari",
  "Fizika",
  "Fransuz tili",
  "Futbol",
  "Geografiya",
  "Geometriya",
  "Huquq",
  "Informatika",
  "Ingliz tili",
  "Iqtisodiyot",
  "Jahon tarixi",
  "Jismoniy tarbiya",
  "Kelajak soati",
  "Kimyo",
  "Koreys tili",
  "Koreys tili / Rus tili",
  "Matematika",
  "Musiqa",
  "Nemis tili",
  "O'zbekiston tarixi",
  "O‘zbekiston tarixi",
  "Ona tili",
  "Ona tili va adabiyot",
  "Ona-tili",
  "Robotatexnika",
  "Robototexnika",
  "Rus tili",
  "San'at ART",
  "San‘at ART",
  "Shaxmat",
  "Stol tennis",
  "Stol tennisi",
  "Tabiiy fan",
  "Tabiiy fan(Science)",
  "Tarbiya",
  "Tarix",
  "Tarixdan hikoyalar",
  "Tasviriy san'at",
  "Tasviriy san‘at",
  "Texnologiya",
  "Voleybol",
] as const

// i18n-data-keys: team member roles and platform responsibilities
export const teamRoleOptions = [
  "AI developer",
  "Backend developer",
  "Bosh dasturchi",
  "Data Collector & Platform Coordinator",
  "Dasturchi",
  "Dizayner",
  "Front end developer",
  "Frontend developer",
  "Fullstack developer & Algo Expert",
  "Koordinator",
  "Loyiha Rahbari",
  "Loyiha rahbari",
  "Mentor",
  "Project Manager",
  "sayt back developer",
] as const

// i18n-data-keys: public site defaults
export const publicSiteDefaultTexts = [
  "Bilim. Izlanish. Imkoniyat.",
  "INTILSCHOOL maktab jamoasini birlashtiradi. Bu yerda maktab hayoti, yangiliklar va ustozlar bilan tanishishingiz mumkin.",
  "O‘rganishga qiziqish, mustaqil fikrlash va birgalikda rivojlanish uchun bir makon. Maktabimiz hayoti bilan tanishing.",
  "Bilim, intizom va yuksak maqsadlar sari.",
  "Marhamat tumani ixtisoslashtirilgan maktabining rasmiy ochiq portali — dars jadvali, fan to‘garaklari, ustozlar jamoasi, yangiliklar va o‘quvchilar reytingini kuzatib boring.",
  "Marhamat tumani ixtisoslashtirilgan maktabida chuqurlashtirilgan fan darslari, to‘garaklar, fan oyliklari va o‘quvchilarning akademik hamda ijodiy yutuqlarini rag‘batlantiruvchi reyting tizimi yo‘lga qo‘yilgan.",
  "Ikki smenali tizimli ta’lim va faol maktab hayoti.",
  "47-sonli umumiy o‘rta ta’lim maktabining ochiq portali — 8–11-sinflar dars jadvali, ikki smenali qo‘ng‘iroq tartibi, ustozlar jamoasi va maktab rahbariyati bilan tanishing.",
  "Maktabda 8, 9 va 11-sinflar 1-smenada (08:00–13:05), 10-sinflar esa abetdan keyingi 2-smenada (13:15–17:20) tahsil oladi. Ochiq portal orqali dars jadvallari, o‘qitiladigan fanlar, ustozlar jamoasi va reytingni kuzatishingiz mumkin.",
  "Dushanba – Shanba · 08:00 – 17:20",
  "Andijon viloyati",
  "Matematika fani faoli",
  "Ona tili fani faoli",
  "Matematika Fan oyligi g‘olibi",
  "Geografiya / Iqtisodiy bilim asoslari",
  "Iqtisodiy bilim asoslari / Geografiya",
  "Tadbirkorlik asoslari",
] as const

// i18n-data-keys: positions are stored values; they are translated only where shown (tr(position)).
export const staffPositionOptions = [
  "Maktab direktori",
  "Direktor",
  "Direktor o‘rinbosari",
  "MMIBDO' (tarbiya fani)",
  "Maktab Maslaxatchisi (tarbiya fani)",
  "O‘quv ishlari bo‘yicha direktor o‘rinbosari (zavuch)",
  "Ma’naviy-ma’rifiy ishlar bo‘yicha direktor o‘rinbosari",
  "Xo‘jalik ishlari bo‘yicha direktor o‘rinbosari",
  "Psixolog",
  "Ijtimoiy pedagog",
  "Yoshlar yetakchisi",
  "Kutubxonachi",
  "Kadrlar bo‘yicha inspektor",
  "Kotib / ish yurituvchi",
  "Bosh hisobchi",
  "Hisobchi",
  "Hamshira",
] as const

export const weekdayLabels: Record<number, string> = {
  1: tr("Dushanba"),
  2: tr("Seshanba"),
  3: tr("Chorshanba"),
  4: tr("Payshanba"),
  5: tr("Juma"),
  6: tr("Shanba"),
}
