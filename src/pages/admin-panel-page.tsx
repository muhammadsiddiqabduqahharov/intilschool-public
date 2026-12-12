import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  // Award, — O‘CHIRILGAN (ustozlar ligasi kerak emas)
  BookOpenText,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  CircleDot,
  DatabaseBackup,
  FileWarning,
  Handshake,
  LayoutGrid,
  LockKeyhole,
  Mic2,
  Newspaper,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  School,
  Settings2,
  ShieldCheck,
  Sparkles,
  UserCog,
  UsersRound,
} from "lucide-react"
import { Link } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { StaffCredentialsCard } from "@/features/admin/staff-credentials"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError, backgroundApi } from "@/lib/api"
import { formatDateTimeValue } from "@/lib/format"
import type { Role } from "@/types"

import { tr } from "../../shared/text"
type Overview = {
  generatedAt: string
  automaticBackups: boolean
  maintenance: {
    enabled: boolean
    message: string
    startedAt: string | null
    updatedAt: string
  }
  summary: {
    totalUsers: number
    activeUsers: number
    inactiveUsers: number
    activeClasses: number
    activeSubjects: number
    timetableLessons: number
    activeClubs: number
    publishedNews: number
    draftNews: number
    publishedPodcasts: number
    approvedAchievements: number
    awardedXp: number
  }
  roles: Array<{ role: Role; total: number; active: number }>
  security: {
    activeSessions: number
    failedLogins24h: number
    failedActions24h: number
    pendingPasswordChanges: number
    activeAdmins: number
  }
  dataQuality: {
    teachersWithoutSubjects: number
    emptyClasses: number
    classesWithoutTimetable: number
  }
  lastBackup: null | {
    id: string
    status: "REQUESTED" | "COMPLETED" | "FAILED" | "NEEDS_CONFIGURATION"
    message: string
    requestedBy: string
    createdAt: string
    completedAt: string | null
  }
  recentActivity: Array<{
    id: string
    action: string
    targetType: string
    targetId: string | null
    result: "SUCCESS" | "FAILURE"
    actorName: string
    actorRole: Role | null
    createdAt: string
  }>
}

const roleLabels: Record<Role, string> = {
  ADMIN: tr("Adminlar"),
  STAFF: tr("Ma’muriyat"),
  COORDINATOR: tr("Koordinatorlar"),
  TEACHER: tr("O‘qituvchilar"),
  STUDENT: tr("O‘quvchilar"),
}

const roleStyles: Record<Role, string> = {
  ADMIN: "bg-secondary0/10 text-primary dark:text-primary border-primary/30",
  STAFF: "bg-secondary0/10 text-primary dark:text-primary border-primary/30",
  COORDINATOR: "bg-secondary0/10 text-primary dark:text-primary border-primary/30",
  TEACHER: "bg-secondary0/10 text-primary dark:text-primary border-primary/30",
  STUDENT: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
}

const actionLabels: Record<string, string> = {
  LOGIN: tr("Tizimga kirish"),
  ACADEMIC_YEAR_CLOSED: tr("O‘quv yili yopildi"),
  ATTENDANCE_CHANGED: tr("Davomat o‘zgartirildi"),
  CERTIFICATE_REVIEWED: tr("Sertifikat ko‘rib chiqildi"),
  CERTIFICATE_REVOKED: tr("Sertifikat bekor qilindi"),
  CERTIFICATE_SUBMITTED: tr("Sertifikat yuborildi"),
  CERTIFICATE_UPDATED: tr("Sertifikat tahrirlandi"),
  CERTIFICATE_DELETED: tr("Sertifikat o‘chirildi"),
  CERTIFICATES_EXPORTED: tr("Sertifikatlar eksport qilindi"),
  CERTIFICATE_XP_SCALE_UPDATED: tr("Sertifikat XP mezonlari o‘zgartirildi"),
  CERTIFICATE_DATE_CHANGED: tr("Sertifikat berilgan sanasi o‘zgartirildi"),
  STAFF_CREDENTIALS_ISSUED: tr("O‘qituvchi va ma’muriyatga yangi parollar berildi"),
  CLASS_CREDENTIALS_ISSUED: tr("Sinf uchun login va parollar berildi"),
  BELL_SCHEDULE_UPDATED: tr("Qo‘ng‘iroqlar jadvali yangilandi"),
  CLASS_TEACHER_ASSIGNED: tr("Sinf rahbari biriktirildi"),
  CONDUCT_NOMINATIONS_SAVED: tr("Odob nominatsiyalari saqlandi"),
  CONDUCT_NOMINATOR_GRANTED: tr("Nominatsiya huquqi berildi"),
  CONDUCT_NOMINATOR_REVOKED: tr("Nominatsiya huquqi olib qo‘yildi"),
  DATA_EXPORTED: tr("Ma’lumotlar eksport qilindi"),
  LEAGUE_SUMMARY_UPDATED: tr("Liga yakuni yangilandi"),
  LESSON_SUBSTITUTED: tr("Dars almashtirildi"),
  MFA_ENABLED: tr("Ikki bosqichli himoya yoqildi"),
  NEWS_DELETED: tr("Yangilik o‘chirildi"),
  PASSWORD_RESET: tr("Parol yangilandi"),
  PODCAST_DELETED: tr("Podkast o‘chirildi"),
  PORTFOLIO_UPDATED: tr("Portfolio yangilandi"),
  REQUEST_REVIEWED: tr("Ariza ko‘rib chiqildi"),
  REQUEST_SUBMITTED: tr("Ariza yuborildi"),
  SESSIONS_FORCE_LOGOUT: tr("Barcha qurilmalardan chiqarildi"),
  SESSIONS_REVOKED_OTHERS: tr("Boshqa qurilmalardan chiqildi"),
  SESSION_REVOKED: tr("Sessiya yopildi"),
  SKILL_ASSESSED: tr("Ko‘nikma kuzatuvi saqlandi"),
  SUBJECT_MONTH_UPDATED: tr("Oy fani yangilandi"),
  TEACHER_CHOICE_CREATED: tr("Teacher’s Choice tanlandi"),
  USER_DELETED: tr("Foydalanuvchi o‘chirildi"),
  USER_PROFILE_CHANGED: tr("Foydalanuvchi profili o‘zgartirildi"),
  LOGIN_SUCCESS: tr("Tizimga kirildi"),
  LOGIN_FAILURE: tr("Kirish urinishi rad etildi"),
  LOGOUT: tr("Tizimdan chiqildi"),
  USER_CREATED: tr("Foydalanuvchi yaratildi"),
  USER_UPDATED: tr("Foydalanuvchi yangilandi"),
  USER_PASSWORD_RESET: tr("Foydalanuvchi paroli yangilandi"),
  PASSWORD_CHANGED: tr("Parol almashtirildi"),
  PROFILE_UPDATED: tr("Profil yangilandi"),
  CLASS_CREATED: tr("Sinf yaratildi"),
  CLASS_UPDATED: tr("Sinf yangilandi"),
  SUBJECT_CREATED: tr("Fan yaratildi"),
  SUBJECT_QUICK_CREATED: tr("Fan tezkor yaratildi"),
  SUBJECT_UPDATED: tr("Fan yangilandi"),
  SUBJECT_ASSIGNED_TO_TEACHER: tr("Fan o‘qituvchiga biriktirildi"),
  TIMETABLE_CREATED: tr("Dars qo‘shildi"),
  TIMETABLE_UPDATED: tr("Dars yangilandi"),
  TIMETABLE_DELETED: tr("Dars o‘chirildi"),
  CLUB_SCHEDULE_CREATED: tr("To‘garak qo‘shildi"),
  CLUB_SCHEDULE_UPDATED: tr("To‘garak yangilandi"),
  CLUB_SCHEDULE_DELETED: tr("To‘garak o‘chirildi"),
  ACHIEVEMENT_CREATED: tr("Yutuq va XP berildi"),
  ACHIEVEMENT_UPDATED: tr("Yutuq tahrirlandi"),
  ACHIEVEMENT_DELETED: tr("Yutuq o‘chirildi"),
  ACHIEVEMENT_REVOKED: tr("Yutuq bekor qilindi"),
  ACHIEVEMENTS_EXPORTED: tr("Yutuqlar eksport qilindi"),
  LEAGUE_EXPORTED: tr("Liga reytingi eksport qilindi"),
  PORTFOLIO_EXPORTED: tr("Portfolio eksport qilindi"),
  VACATION_CREATED: tr("Ta’til yaratildi"),
  VACATION_UPDATED: tr("Ta’til yangilandi"),
  VACATION_DELETED: tr("Ta’til o‘chirildi"),
  ADMIN_CREATED: tr("Administrator yaratildi"),
  XP_AWARDED: tr("XP berildi"),
  XP_REVOKED: tr("XP bekor qilindi"),
  TEACHER_AWARD_CREATED: tr("Ustoz taqdirlandi"),
  TEACHER_AWARD_UPDATED: tr("Ustoz e’tirofi yangilandi"),
  NEWS_CREATED: tr("Yangilik yaratildi"),
  NEWS_UPDATED: tr("Yangilik yangilandi"),
  PODCAST_CREATED: tr("Podcast yaratildi"),
  PODCAST_UPDATED: tr("Podcast yangilandi"),
  TEAM_MEMBER_CREATED: tr("Jamoa a’zosi qo‘shildi"),
  TEAM_MEMBER_UPDATED: tr("Jamoa a’zosi yangilandi"),
  TEAM_MEMBER_DELETED: tr("Jamoa a’zosi o‘chirildi"),
  SCHOOL_CREATED: tr("Maktab yaratildi"),
  SCHOOL_UPDATED: tr("Maktab ma’lumotlari yangilandi"),
  BACKUP_CREATED: tr("Backup yaratildi"),
  BACKUP_REQUESTED: tr("Backup so‘raldi"),
  RECOVERY_BACKUP_EXPORTED: tr("Tiklash backupi yuklandi"),
  RECOVERY_BACKUP_RESTORED: tr("Backup tiklandi"),
  MAINTENANCE_ENABLED: tr("Texnik ishlar rejimi yoqildi"),
  MAINTENANCE_DISABLED: tr("Platforma qayta ishga tushirildi"),
  LOGIN_BLOCKED_BY_MAINTENANCE: tr("Texnik rejim sabab kirish bloklandi"),
}

const modules = [
  { to: "/users", title: tr("Foydalanuvchilar"), description: tr("Akkaunt, rol, profil va parollar"), icon: UserCog, tone: "text-primary dark:text-primary bg-secondary0/10" },
  { to: "/classes", title: tr("Sinflar"), description: tr("Sinf tarkibi va xonalar"), icon: School, tone: "text-primary dark:text-primary bg-secondary0/10" },
  { to: "/subjects", title: tr("Fanlar"), description: tr("Fanlar va o‘qituvchi biriktiruvi"), icon: BookOpenText, tone: "text-primary dark:text-primary bg-secondary0/10" },
  { to: "/timetable", title: tr("Dars jadvali"), description: tr("9 soat va to‘qnashuv nazorati"), icon: CalendarDays, tone: "text-blue-700 dark:text-blue-300 bg-blue-500/10" },
  { to: "/club-schedule", title: tr("To‘garak jadvali"), description: tr("Mashg‘ulot va ustozlar jadvali"), icon: CalendarClock, tone: "text-primary dark:text-primary bg-secondary0/10" },
  { to: "/achievements", title: tr("Yutuqlar va XP"), description: tr("Ball, sabab va yutuqlar tarixi"), icon: Sparkles, tone: "text-amber-700 dark:text-amber-300 bg-amber-500/10" },
  // O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
  // { to: "/teacher-awards", title: tr("Ustozlar e’tirofi"), description: tr("Oy va yilning eng yaxshi ustozlari"), icon: Award, tone: "text-orange-700 dark:text-orange-300 bg-orange-500/10" },
  { to: "/news", title: tr("Yangiliklar"), description: tr("E’lonlar va rasmli postlar"), icon: Newspaper, tone: "text-primary dark:text-primary bg-secondary0/10" },
  { to: "/podcasts", title: tr("Podcastlar"), description: tr("Media kontent boshqaruvi"), icon: Mic2, tone: "text-primary dark:text-primary bg-secondary dark:bg-secondary0/15" },
  { to: "/team", title: tr("Bizning jamoa"), description: tr("Jamoa, bio va maqsadlar"), icon: Handshake, tone: "text-emerald-700 dark:text-emerald-300 bg-emerald-500/10" },
  { to: "/school", title: tr("Maktab ma’lumotlari"), description: tr("Yagona maktab sozlamalari"), icon: Settings2, tone: "text-foreground bg-muted" },
  { to: "/backups", title: tr("Backup va tiklash"), description: tr("Eksport, nusxa va tiklash"), icon: DatabaseBackup, tone: "text-primary dark:text-primary bg-secondary0/10" },
] as const

function number(value: number) {
  return new Intl.NumberFormat("uz-UZ").format(value)
}

function friendlyAction(action: string) {
  return actionLabels[action] ?? action.toLocaleLowerCase("uz-UZ").replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase())
}

function backupLabel(status: Overview["lastBackup"] extends infer T ? T extends { status: infer S } ? S : never : never) {
  if (status === "COMPLETED") return tr("Muvaffaqiyatli")
  if (status === "REQUESTED") return tr("Jarayonda")
  if (status === "NEEDS_CONFIGURATION") return tr("Sozlash kerak")
  return tr("Xatolik")
}

export function AdminPanelPage() {
  const { user } = useAuth()
  const isAdmin = user?.role === "ADMIN"
  const { language } = useTranslation()
  const queryClient = useQueryClient()
  const [maintenanceDialogOpen, setMaintenanceDialogOpen] = useState(false)
  const [maintenanceMessage, setMaintenanceMessage] = useState(tr("Platformada rejalashtirilgan texnik ishlar olib borilmoqda. Iltimos, birozdan keyin qayta urinib ko‘ring."))
  const query = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () => backgroundApi<Overview>("/admin/overview"),
    refetchInterval: 60_000,
  })
  const maintenanceMutation = useMutation({
    mutationFn: (input: { enabled: boolean; message: string }) => api<{ message: string }>("/admin/maintenance", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
    onSuccess: async (result) => {
      setMaintenanceDialogOpen(false)
      await queryClient.invalidateQueries({ queryKey: ["admin-overview"] })
      toast.success(result.message)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : tr("Texnik rejimni o‘zgartirib bo‘lmadi.")),
  })

  const alerts = useMemo(() => {
    if (!query.data) return []
    const data = query.data
    const result: Array<{ title: string; description: string; to: string; severity: "warning" | "danger" }> = []
    if (user?.isSuperAdmin && data.security.activeAdmins < 2) result.push({ title: tr("Zaxira admin tavsiya etiladi"), description: tr("Tizimda faqat bitta faol admin bor. Favqulodda holat uchun yana bir admin yarating."), to: "/users?role=ADMIN", severity: "warning" })
    if (data.security.pendingPasswordChanges > 0) result.push({ title: tr("{value} ta vaqtinchalik parol", { value: number(data.security.pendingPasswordChanges) }), description: tr("Bu foydalanuvchilar ilk kirishda parolini almashtirishi kerak."), to: "/users", severity: "warning" })
    if (data.security.failedLogins24h > 0) result.push({ title: tr("{value} ta muvaffaqiyatsiz kirish", { value: number(data.security.failedLogins24h) }), description: tr("Oxirgi 24 soatdagi login urinishlarini kuzatib boring."), to: "/admin", severity: data.security.failedLogins24h >= 10 ? "danger" : "warning" })
    if (data.dataQuality.teachersWithoutSubjects > 0) result.push({ title: tr("{value} o‘qituvchiga fan biriktirilmagan", { value: number(data.dataQuality.teachersWithoutSubjects) }), description: tr("Jadvalda faqat o‘qituvchi faniga mos dars tanlanishi uchun fanlarni biriktiring."), to: "/users?role=TEACHER", severity: "warning" })
    if (data.dataQuality.classesWithoutTimetable > 0) result.push({ title: tr("{value} sinfning jadvali bo‘sh", { value: number(data.dataQuality.classesWithoutTimetable) }), description: tr("Faol sinflar uchun dars jadvalini to‘ldiring."), to: "/timetable", severity: "warning" })
    if (!data.lastBackup) result.push({ title: tr("Tiklash backupi hali yaratilmagan"), description: tr("Ma’lumot yo‘qolishidan himoyalanish uchun ilk backupni yuklab oling."), to: "/backups", severity: "danger" })
    else if (Date.now() - new Date(data.lastBackup.createdAt).getTime() > 7 * 86_400_000) result.push({ title: tr("Backup eskirgan"), description: tr("So‘nggi qo‘lda backup olinganiga 7 kundan oshgan."), to: "/backups", severity: "warning" })
    return result
  }, [query.data])

  if (query.isLoading) return <LoadingBlock />
  if (query.isError || !query.data) {
    return <EmptyState icon={ShieldCheck} title={tr("Admin panel yuklanmadi")} description={query.error instanceof ApiError ? query.error.message : tr("Sahifani yangilab qayta urinib ko‘ring.")} />
  }

  const data = query.data
  const systemDanger = data.security.activeAdmins === 0 || data.security.failedLogins24h >= 10 || data.security.failedActions24h >= 5
  const systemWarning = !systemDanger && alerts.length > 0

  return (
    <>
      <PageHeader
        title={tr("Admin panel")}
        description={tr("INTILSCHOOL boshqaruvi, tizim xavfsizligi va ma’lumotlar sifati uchun yagona operatsion markaz.")}
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => void query.refetch()} disabled={query.isFetching} className="border-input bg-card text-primary">
              <RefreshCw className={query.isFetching ? "animate-spin" : ""} />{tr("Yangilash")}</Button>
            <Button asChild className="bg-primary text-primary-foreground hover:bg-primary/90"><Link to="/users"><UsersRound />{tr("Foydalanuvchilar")}</Link></Button>
          </div>
        }
      />

      <section className={`mt-6 overflow-hidden rounded-lg border shadow-sm ${data.maintenance.enabled ? "border-amber-500/25 bg-amber-500/10 dark:border-amber-300/20 dark:bg-amber-400/5" : "border-emerald-500/25 bg-emerald-500/10 dark:border-emerald-300/15 dark:bg-emerald-400/5"}`}>
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3.5">
            <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${data.maintenance.enabled ? "bg-amber-500/15 text-amber-700 dark:bg-amber-300/10 dark:text-amber-300" : "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-300/10 dark:text-emerald-300"}`}>
              {data.maintenance.enabled ? <PauseCircle className="size-5" /> : <PlayCircle className="size-5" />}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-foreground dark:text-white">{data.maintenance.enabled ? tr("Platforma vaqtincha to‘xtatilgan") : tr("Platforma foydalanuvchilar uchun ochiq")}</h2>
                <Badge className={data.maintenance.enabled ? "bg-amber-700 text-white" : "bg-emerald-700 text-white"}>{data.maintenance.enabled ? tr("Texnik rejim") : tr("Ishlamoqda")}</Badge>
              </div>
              <p className="mt-1 max-w-3xl text-xs leading-5 text-muted-foreground dark:text-slate-300">
                {data.maintenance.enabled
                  ? data.maintenance.message
                  : tr("O‘quvchi, o‘qituvchi va maktab ma’muriyati o‘z akkaunti orqali platformadan foydalana oladi.")}
              </p>
              {data.maintenance.enabled && data.maintenance.startedAt && (
                <p className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">{tr("Boshlangan: {date}", { date: formatDateTimeValue(data.maintenance.startedAt, language) })}</p>
              )}
            </div>
          </div>
          {isAdmin && (data.maintenance.enabled ? (
            <Button
              onClick={() => maintenanceMutation.mutate({ enabled: false, message: data.maintenance.message })}
              disabled={maintenanceMutation.isPending}
              className="shrink-0 bg-emerald-700 text-white hover:bg-emerald-800"
            >
              <PlayCircle />{maintenanceMutation.isPending ? tr("Ishga tushirilmoqda...") : tr("Saytni ishga tushirish")}
            </Button>
          ) : (
            <Button
              variant="outline"
              onClick={() => {
                setMaintenanceMessage(data.maintenance.message)
                setMaintenanceDialogOpen(true)
              }}
              className="shrink-0 border-amber-300 dark:border-amber-400/35 bg-card text-amber-800 hover:bg-amber-500/15 dark:bg-transparent dark:text-amber-200"
            >
              <PauseCircle />{tr("Vaqtinchalik to‘xtatish")}</Button>
          ))}
        </div>
      </section>

      <section className="relative mt-6 overflow-hidden rounded-xl border border-white/10 bg-gov-navy px-5 py-6 text-white sm:px-7">
        <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4">
            <span className={`grid size-12 shrink-0 place-items-center rounded-lg border ${systemDanger ? "border-red-300/30 dark:border-red-400/35 bg-red-400/15" : systemWarning ? "border-amber-300/30 dark:border-amber-400/35 bg-amber-300/15" : "border-emerald-300/30 dark:border-emerald-400/35 bg-emerald-300/15"}`}>
              {systemDanger ? <AlertTriangle className="size-6 text-red-200" /> : <ShieldCheck className="size-6 text-emerald-200" />}
            </span>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-blue-200">{tr("Tizim salomatligi")}</p>
              <h2 className="mt-1 text-xl font-bold">{systemDanger ? tr("E’tibor talab qilinadi") : systemWarning ? tr("Tizim ishlamoqda, tavsiyalar bor") : tr("Barcha asosiy tizimlar barqaror")}</h2>
              <p className="mt-1 max-w-2xl text-xs leading-5 text-blue-100/75">{tr("Server himoyasi faol. Panel maxfiy login ma’lumoti, parol hash yoki foydalanuvchi IP manzilini ko‘rsatmaydi.")}</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            <StatusPill label={tr("Faol sessiyalar")} value={data.security.activeSessions} />
            <StatusPill label={tr("24 soat xatolar")} value={data.security.failedActions24h} danger={data.security.failedActions24h > 0} />
            <StatusPill label={tr("Faol adminlar")} value={data.security.activeAdmins} danger={data.security.activeAdmins < 1} className="col-span-2 sm:col-span-1" />
          </div>
        </div>
      </section>

      <section className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard icon={UsersRound} label={tr("Foydalanuvchilar")} value={number(data.summary.activeUsers)} detail={tr("{value} jami · {value2} nofaol", { value: number(data.summary.totalUsers), value2: number(data.summary.inactiveUsers) })} color="indigo" />
        <MetricCard icon={LayoutGrid} label={tr("Akademik tuzilma")} value={number(data.summary.activeClasses)} detail={tr("{value} fan · {value2} dars", { value: number(data.summary.activeSubjects), value2: number(data.summary.timetableLessons) })} color="sky" />
        <MetricCard icon={CalendarClock} label={tr("Faol to‘garaklar")} value={number(data.summary.activeClubs)} detail={tr("{value} yangilik · {value2} podcast", { value: number(data.summary.publishedNews), value2: number(data.summary.publishedPodcasts) })} color="emerald" />
        <MetricCard icon={Sparkles} label={tr("Tasdiqlangan XP")} value={number(data.summary.awardedXp)} detail={tr("{value} ta yutuq", { value: number(data.summary.approvedAchievements) })} color="amber" />
      </section>

      {isAdmin && <section className="mt-5"><StaffCredentialsCard /></section>}

      <section className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(320px,0.75fr)]">
        <Card className="overflow-hidden rounded-lg border-border bg-card shadow-xs">
          <CardHeader className="border-b border-border/70 pb-4">
            <CardTitle className="flex items-center gap-2 text-base text-foreground"><LayoutGrid className="size-5 text-primary" />{tr("Boshqaruv modullari")}</CardTitle>
            <p className="text-xs text-muted-foreground">{tr("Admin ruxsatidagi barcha asosiy bo‘limlar")}</p>
          </CardHeader>
          <CardContent className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map((module) => (
              <Link key={module.to} to={module.to} className="group flex min-h-24 items-start gap-3 rounded-xl border border-border/70 p-3.5 transition hover:border-border hover:shadow-sm focus-visible:ring-2 focus-visible:ring-ring">
                <span className={`grid size-9 shrink-0 place-items-center rounded-xl ${module.tone}`}><module.icon className="size-4.5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-foreground">{module.title}</span>
                  <span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{module.description}</span>
                </span>
                <ArrowRight className="mt-1 size-3.5 shrink-0 text-muted-foreground transition group-hover:text-primary" />
              </Link>
            ))}
          </CardContent>
        </Card>

        <div className="space-y-5">
          <Card className="overflow-hidden rounded-lg border-border bg-card shadow-xs">
            <CardHeader className="border-b border-border/70 pb-4"><CardTitle className="flex items-center gap-2 text-base text-foreground"><UsersRound className="size-5 text-primary" />{tr("Rollar kesimi")}</CardTitle></CardHeader>
            <CardContent className="space-y-3 p-4">
              {data.roles.map((role) => {
                const percent = role.total === 0 ? 0 : Math.round((role.active / role.total) * 100)
                return <div key={role.role}>
                  <div className="mb-1.5 flex items-center justify-between text-xs"><span className={`rounded-md border px-2 py-1 font-semibold ${roleStyles[role.role]}`}>{roleLabels[role.role]}</span><span className="font-bold text-foreground">{number(role.active)} <span className="font-normal text-muted-foreground">/ {number(role.total)}</span></span></div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} /></div>
                </div>
              })}
            </CardContent>
          </Card>

          <Card className="overflow-hidden rounded-lg border-border bg-card shadow-xs">
            <CardHeader className="border-b border-border/70 pb-4"><CardTitle className="flex items-center gap-2 text-base text-foreground"><DatabaseBackup className="size-5 text-primary" />{tr("So‘nggi backup")}</CardTitle></CardHeader>
            <CardContent className="p-4">
              {data.lastBackup ? <div>
                <div className="flex items-center justify-between gap-3"><Badge variant="outline" className={data.lastBackup.status === "COMPLETED" ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300"}>{backupLabel(data.lastBackup.status)}</Badge><span className="text-[11px] text-muted-foreground">{formatDateTimeValue(data.lastBackup.createdAt, language)}</span></div>
                <p className="mt-3 line-clamp-2 text-xs leading-5 text-muted-foreground">{data.lastBackup.message || tr("@{requestedBy} tomonidan yaratildi.", { requestedBy: data.lastBackup.requestedBy })}</p>
              </div> : <p className="text-xs text-muted-foreground">{tr("Hali qo‘lda backup yaratilmagan.")}</p>}
              <Button asChild variant="outline" size="sm" className="mt-4 w-full border-input text-primary"><Link to="/backups">{tr("Backup boshqaruvi")}<ArrowRight /></Link></Button>
            </CardContent>
          </Card>
        </div>
      </section>

      <section className="mt-5 grid gap-5 xl:grid-cols-[minmax(320px,0.8fr)_minmax(0,1.2fr)]">
        <Card className="overflow-hidden rounded-lg border-border bg-card shadow-xs">
          <CardHeader className="border-b border-border/70 pb-4"><CardTitle className="flex items-center gap-2 text-base text-foreground"><FileWarning className="size-5 text-amber-700 dark:text-amber-300" />{tr("Tekshiruv natijalari")}</CardTitle><p className="text-xs text-muted-foreground">{tr("Admin e’tiborini talab qiladigan holatlar")}</p></CardHeader>
          <CardContent className="space-y-2 p-3">
            {alerts.length === 0 ? <div className="flex items-start gap-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-4"><CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-700 dark:text-emerald-300" /><div><p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">{tr("Muhim ogohlantirish yo‘q")}</p><p className="mt-1 text-[11px] leading-4 text-emerald-700/80 dark:text-emerald-300">{tr("Asosiy xavfsizlik va ma’lumot sifati tekshiruvlari muvaffaqiyatli.")}</p></div></div> : alerts.map((alert) => <Link key={`${alert.title}-${alert.to}`} to={alert.to} className={`group flex items-start gap-3 rounded-xl border p-3.5 transition hover:shadow-sm ${alert.severity === "danger" ? "border-red-500/25 bg-red-500/10" : "border-amber-500/25 bg-amber-500/10"}`}><AlertTriangle className={`mt-0.5 size-4 shrink-0 ${alert.severity === "danger" ? "text-red-600 dark:text-red-300" : "text-amber-700 dark:text-amber-300"}`} /><span className="min-w-0 flex-1"><span className="block text-xs font-bold text-foreground">{alert.title}</span><span className="mt-1 block text-[11px] leading-4 text-muted-foreground">{alert.description}</span></span><ArrowRight className="mt-1 size-3.5 shrink-0 text-muted-foreground transition" /></Link>)}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-lg border-border bg-card shadow-xs">
          <CardHeader className="flex-row items-center justify-between space-y-0 border-b border-border/70 pb-4"><div><CardTitle className="flex items-center gap-2 text-base text-foreground"><Activity className="size-5 text-primary" />{tr("Oxirgi admin amallari")}</CardTitle><p className="mt-1 text-xs text-muted-foreground">{tr("Audit tarixining xavfsiz, maxfiy ma’lumotsiz ko‘rinishi")}</p></div><Badge variant="outline" className="border-border text-muted-foreground">{tr("16 tagacha")}</Badge></CardHeader>
          <CardContent className="max-h-[510px] divide-y divide-border overflow-y-auto p-0">
            {data.recentActivity.length === 0 ? <div className="p-8 text-center text-xs text-muted-foreground">{tr("Audit amallari hali mavjud emas.")}</div> : data.recentActivity.map((item) => <div key={item.id} className="flex items-start gap-3 px-4 py-3.5 transition hover:bg-muted/60">
              <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full ${item.result === "SUCCESS" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-red-500/10 text-red-600 dark:text-red-300"}`}>{item.result === "SUCCESS" ? <CheckCircle2 className="size-4" /> : <AlertTriangle className="size-4" />}</span>
              <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="text-xs font-bold text-foreground">{friendlyAction(item.action)}</p>{item.result === "FAILURE" && <Badge variant="destructive" className="h-5 text-[11px]">{tr("Rad etildi")}</Badge>}</div><p className="mt-1 truncate text-[11px] text-muted-foreground"><span className="font-mono">@{item.actorName}</span>{item.actorRole ? ` · ${roleLabels[item.actorRole]}` : ""} · {item.targetType}</p></div>
              <time className="shrink-0 text-right text-[11px] leading-4 text-muted-foreground">{formatDateTimeValue(item.createdAt, language)}</time>
            </div>)}
          </CardContent>
        </Card>
      </section>

      <div className="mt-5 flex flex-col gap-2 rounded-lg border border-border bg-card px-4 py-3 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <span className="flex items-center gap-2"><LockKeyhole className="size-3.5 text-emerald-700 dark:text-emerald-300" />{tr("Admin API ruxsat, sessiya va CSRF himoyasi bilan yopilgan.")}</span>
        <span>{tr("Yangilangan: {date}", { date: formatDateTimeValue(data.generatedAt, language) })}</span>
      </div>

      <Dialog open={maintenanceDialogOpen} onOpenChange={setMaintenanceDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{tr("Platformani vaqtincha to‘xtatish")}</DialogTitle>
            <DialogDescription>{tr("Admin panel ochiq qoladi. Boshqa barcha rollarning mavjud sessiyalari ham texnik ishlar sahifasiga o‘tadi.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="maintenance-message">{tr("Foydalanuvchilarga ko‘rinadigan izoh")}</Label>
            <Textarea
              id="maintenance-message"
              value={maintenanceMessage}
              onChange={(event) => setMaintenanceMessage(event.target.value)}
              minLength={10}
              maxLength={300}
              rows={4}
              className="resize-none"
            />
            <p className="text-right text-[11px] text-muted-foreground">{maintenanceMessage.trim().length}/300</p>
          </div>
          <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-5 text-amber-900 dark:border-amber-300/20 dark:bg-amber-300/5 dark:text-amber-100">{tr("Database o‘zgarishini boshlashdan oldin shu rejimni yoqing. Ish tugagach “Saytni ishga tushirish” tugmasini bosing.")}</div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMaintenanceDialogOpen(false)} disabled={maintenanceMutation.isPending}>{tr("Bekor qilish")}</Button>
            <Button
              onClick={() => maintenanceMutation.mutate({ enabled: true, message: maintenanceMessage.trim() })}
              disabled={maintenanceMutation.isPending || maintenanceMessage.trim().length < 10}
              className="bg-amber-700 text-white hover:bg-amber-800"
            >
              <PauseCircle />{maintenanceMutation.isPending ? tr("To‘xtatilmoqda...") : tr("Ha, vaqtincha to‘xtatish")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function StatusPill({ label, value, danger = false, className = "" }: { label: string; value: number; danger?: boolean; className?: string }) {
  return <div className={`min-w-28 rounded-xl border border-white/10 bg-white/[0.08] px-3 py-2.5 ${className}`}><p className="text-[11px] uppercase tracking-wider text-blue-100/65">{label}</p><p className={`mt-0.5 flex items-center gap-1.5 text-lg font-bold ${danger ? "text-red-200" : "text-white"}`}><CircleDot className="size-3" />{number(value)}</p></div>
}

function MetricCard({ icon: Icon, label, value, detail, color }: { icon: typeof UsersRound; label: string; value: string; detail: string; color: "indigo" | "sky" | "emerald" | "amber" }) {
  // One restrained tone for every metric; colour is kept for status, not decoration.
  void color
  return <Card className="rounded-lg border-border bg-card shadow-xs"><CardContent className="flex items-center gap-4 p-5"><span className="grid size-11 shrink-0 place-items-center rounded-md bg-secondary text-primary"><Icon className="size-5" /></span><div className="min-w-0"><p className="text-[11px] font-semibold text-muted-foreground">{label}</p><p className="mt-0.5 text-2xl font-extrabold tracking-tight text-foreground">{value}</p><p className="mt-0.5 truncate text-[11px] text-muted-foreground">{detail}</p></div></CardContent></Card>
}
