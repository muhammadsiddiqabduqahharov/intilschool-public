// O‘CHIRILGAN (ustozlar ligasi kerak emas)
// import { HistoricalTeacherSelect } from "@/components/shared/historical-teacher-select"
import { useSchoolToday } from "@/lib/use-school-today"
import { daysInMonth } from "../../shared/school-date"
import { useDeferredValue, useMemo, useState } from "react"
import { Award, BookOpen, CalendarCheck2, ChevronLeft, ChevronRight, Download, Medal, Plus, Search, Sparkles, Star, Trophy, UsersRound } from "lucide-react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useSearchParams } from "react-router-dom"
import { toast } from "sonner"

import { useAuth } from "@/auth/auth-context"
import { PageHeader } from "@/components/shared/page-header"
import { EmptyState, LoadingBlock } from "@/components/shared/states"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { useTranslation } from "@/i18n/language-context"
import { api, ApiError, downloadExport } from "@/lib/api"
import { formatMonthKey, monthName } from "@/lib/format"
import type { LeagueData, LeagueRow, References } from "@/types"
import { classLeaderboards, schoolTopStudents, topClasses, type ClassLeaderboard } from "../../shared/league-rankings"

const categoryLabels = { CERTIFICATE: tr("Sertifikat"), OLYMPIAD: tr("Olimpiada"), CHARACTER: tr("Character"), ZAKOVAT: tr("Zakovat"), TEACHER_CHOICE: tr("Teacher’s Choice") }
const emptyRanking: LeagueRow[] = []

export function LeaguePage() {
  const { user } = useAuth()
  const { t, language } = useTranslation()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedMonth = searchParams.get("month")
  const [month, setMonth] = useState(requestedMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth) ? requestedMonth : schoolDate().slice(0, 7))
  const [rankingScope, setRankingScope] = useState<"MONTH" | "YEAR">("MONTH")
  const [rankingClass, setRankingClass] = useState("ALL")
  const [rankingSearch, setRankingSearch] = useState("")
  const [rankingPage, setRankingPage] = useState(1)
  const [achievementOpen, setAchievementOpen] = useState(false)
  const [subjectOpen, setSubjectOpen] = useState(false)
  const [summaryStudent, setSummaryStudent] = useState<LeagueRow | null>(null)

  const query = useQuery({ queryKey: ["league", month], queryFn: () => api<LeagueData>(`/league?month=${month}`) })
  const refs = useQuery({ queryKey: ["references"], queryFn: () => api<References>("/references") })
  const canManage = user?.role === "ADMIN" || user?.role === "STAFF" || user?.role === "COORDINATOR"
  const canAward = user?.role === "ADMIN" || user?.role === "COORDINATOR"
  const [exporting, setExporting] = useState(false)

  async function runExport(format: "csv" | "json") {
    setExporting(true)
    try {
      const scope = rankingScope === "YEAR" ? "year" : "month"
      await downloadExport(`/league/export?format=${format}&month=${month}&scope=${scope}`, `league-${scope}-export.${format}`)
      toast.success(tr("Liga reytingi yuklab olindi."))
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : tr("Eksport yuklanmadi."))
    } finally {
      setExporting(false)
    }
  }
  // Students may read the ranking but open only their own portfolio.
  const canOpenPortfolios = user?.role !== "STUDENT"
  const data = query.data
  const ranking = data ? (rankingScope === "MONTH" ? data.leaderboard : data.yearlyLeaderboard) : emptyRanking
  const topScorers = useMemo(() => schoolTopStudents(ranking, 3), [ranking])
  const classBoards = useMemo(() => classLeaderboards(ranking, 5), [ranking])
  const strongestClasses = useMemo(() => topClasses(classBoards, 3), [classBoards])
  const visibleClassBoards = rankingClass === "ALL" ? classBoards : classBoards.filter((board) => board.className === rankingClass)
  const openClassRanking = (className: string) => {
    setRankingClass(className)
    setRankingPage(1)
    document.getElementById("league-ranking-table")?.scrollIntoView({ behavior: "smooth", block: "start" })
  }
  const deferredRankingSearch = useDeferredValue(rankingSearch)
  const rankingClasses = useMemo(() => classNames(ranking), [ranking])
  const filteredRanking = useMemo(() => {
    const locale = language === "ru" ? "ru-RU" : "uz-UZ"
    const normalizedSearch = deferredRankingSearch.trim().toLocaleLowerCase(locale)
    return ranking.filter((row) => {
      const matchesClass = rankingClass === "ALL" || row.className === rankingClass
      if (!matchesClass || !normalizedSearch) return matchesClass
      return `${row.fullName} ${row.studentCode ?? ""} ${row.className}`.toLocaleLowerCase(locale).includes(normalizedSearch)
    })
  }, [deferredRankingSearch, language, ranking, rankingClass])
  const pageSize = 50
  const pageCount = Math.max(1, Math.ceil(filteredRanking.length / pageSize))
  const safePage = Math.min(rankingPage, pageCount)
  const visibleRanking = useMemo(
    () => filteredRanking.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredRanking, safePage],
  )

  const mutation = useMutation({
    mutationFn: ({ path, method, payload }: { path: string; method: "POST" | "PUT"; payload: unknown }) => api(path, { method, body: JSON.stringify(payload) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["league"] })
      setAchievementOpen(false)
      setSubjectOpen(false)
      setSummaryStudent(null)
      toast.success(t.common.saved)
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : t.common.errorOccurred),
  })

  if (query.isLoading) return <LoadingBlock />
  if (!query.data) return <EmptyState icon={Trophy} title={t.common.errorOccurred} description={t.common.refreshPage} />
  const loadedData = query.data

  return (
    <>
      <PageHeader
        title={t.league.title}
        description={t.league.description}
        action={
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <>
                <Button variant="outline" disabled={exporting} onClick={() => void runExport("csv")} className="border-input bg-card">
                  <Download />{tr("CSV eksport")}
                </Button>
                <Button variant="outline" disabled={exporting} onClick={() => void runExport("json")} className="border-input bg-card">
                  <Download />{tr("JSON")}
                </Button>
                <Button variant="outline" onClick={() => setSubjectOpen(true)} className="border-input bg-card text-primary">
                  <Sparkles />{t.league.announceSubject}
                </Button>
              </>
            )}
            {canAward && (
              <>
                <Button asChild variant="outline" className="border-input bg-card">
                  <Link to="/operations?tab=choice"><Star />{tr("Teacher’s Choice")}</Link>
                </Button>
                <Button onClick={() => setAchievementOpen(true)} className="bg-primary hover:bg-primary/90 text-primary-foreground">
                  <Plus />{t.league.addAchievement}
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Filter and Period Toolbar */}
      <div className="mt-6 flex flex-col gap-4 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center sm:justify-between shadow-xs">
        <div>
          <p className="text-sm font-bold text-foreground">{t.league.periodTitle}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{t.league.periodDesc}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="pill-tabs">
            <button
              type="button"
              className={`pill-tab ${rankingScope === "MONTH" ? "pill-tab-active" : ""}`}
              onClick={() => { setRankingScope("MONTH"); setRankingPage(1) }}
            >
              {t.league.tabMonthly}
            </button>
            <button
              type="button"
              className={`pill-tab ${rankingScope === "YEAR" ? "pill-tab-active" : ""}`}
              onClick={() => { setRankingScope("YEAR"); setRankingPage(1) }}
            >
              {t.league.tabYearly}
            </button>
          </div>
          <MonthPicker
            value={month}
            language={language}
            onChange={(value) => {
              setMonth(value)
              setSearchParams({ month: value }, { replace: true })
              setRankingPage(1)
            }}
          />
        </div>
      </div>

      {/* Search and Class Filter */}
      <div className="mt-4 grid gap-3 rounded-lg border border-border bg-card p-3 sm:grid-cols-[minmax(220px,1fr)_220px] shadow-xs">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={rankingSearch}
            onChange={(event) => { setRankingSearch(event.target.value); setRankingPage(1) }}
            placeholder={t.league.searchPlaceholder}
            className="pl-9 bg-muted border-input"
          />
        </div>
        <Select value={rankingClass} onValueChange={(value) => { setRankingClass(value); setRankingPage(1) }}>
          <SelectTrigger className="w-full bg-muted border-input">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-card">
            <SelectItem value="ALL">{t.league.allClasses}</SelectItem>
            {rankingClasses.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* School TOP-3 students (only students with XP > 0 take a place) */}
      {topScorers.length > 0 && (
        <section className="mt-5">
          <SectionTitle icon={Trophy} title={t.league.schoolTopTitle} description={t.league.schoolTopDesc} />
          <div className="mt-3 grid gap-4 md:grid-cols-3">
            {topScorers.map((row) => <Podium key={row.studentId} row={row} place={row.place} t={t} />)}
          </div>
        </section>
      )}

      {/* TOP-3 strongest classes */}
      {strongestClasses.length > 0 && (
        <section className="mt-6">
          <SectionTitle icon={UsersRound} title={t.league.topClassesTitle} description={t.league.topClassesDesc} />
          <div className="mt-3 grid gap-4 md:grid-cols-3">
            {strongestClasses.map((board, index) => (
              <ClassPodium key={board.className} board={board} place={index + 1} t={t} onOpen={() => openClassRanking(board.className)} />
            ))}
          </div>
        </section>
      )}

      {/* Main Leaderboard Table and Sidebar */}
      <section id="league-ranking-table" className="mt-6 grid scroll-mt-24 gap-5 xl:grid-cols-[1fr_330px]">
        <Card className="rounded-lg border border-border bg-card shadow-xs">
          <CardHeader className="border-b border-border/70 py-4">
            <CardTitle className="text-base font-bold text-primary">
              {rankingScope === "MONTH" ? t.league.leaderboardMonthlyTitle : `${loadedData.year}–${Number(loadedData.year) + 1} ${t.league.leaderboardYearlyTitle}`}
            </CardTitle>
            <CardDescription className="text-xs">
              {t.league.leaderboardDesc}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            {filteredRanking.length === 0 ? (
              <EmptyState icon={UsersRound} title={t.common.notFound} description={t.common.noData} />
            ) : (
              <div className="max-h-[720px] overflow-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/60 text-left text-xs font-semibold text-muted-foreground">
                    <tr>
                      <th className="px-5 py-3.5">{t.league.rankCol}</th>
                      <th className="px-5 py-3.5">{t.league.studentCol}</th>
                      <th className="px-5 py-3.5">{t.league.classCol}</th>
                      <th className="px-5 py-3.5">{t.league.xpCol}</th>
                      {canManage && <th className="px-5 py-3.5">{t.league.criteriaCol}</th>}
                      {canOpenPortfolios && <th className="px-5 py-3.5"><span className="sr-only">{t.league.actionCol}</span></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {visibleRanking.map((row) => (
                      <tr key={row.studentId} className="transition hover:bg-muted/60">
                        <td className="px-5 py-4 font-bold text-primary">
                          {row.totalXp > 0 && row.rank ? `#${row.rank}` : "—"}
                        </td>
                        <td className="px-5 py-4">
                          <p className="font-semibold text-foreground">{row.fullName}</p>
                          {row.studentCode && <p className="mt-0.5 text-xs text-muted-foreground font-mono">{row.studentCode}</p>}
                        </td>
                        <td className="px-5 py-4">
                          <Badge variant="secondary" className="bg-secondary text-primary font-semibold">{row.className}</Badge>
                        </td>
                        <td className="px-5 py-4">
                          <strong className="text-base font-bold text-primary">{row.totalXp}</strong>{" "}
                          <span className="text-xs font-medium text-muted-foreground">XP</span>
                        </td>
                        {canManage && <td className="px-5 py-4 text-xs text-muted-foreground">
                          {row.achievementCount} {t.portfolio.achievementsCount.toLowerCase()} · {row.booksRead} · {row.unexcusedAbsences}
                          {row.attendanceManual && <span className="ml-1.5 font-semibold text-amber-700 dark:text-amber-300" title={tr("Davomat qo‘lda kiritilgan; kunlik davomat bu oyni qayta hisoblamaydi.")}>{tr("· qo‘lda")}</span>}
                        </td>}
                        {canOpenPortfolios && <td className="px-5 py-4 text-right">
                          <div className="flex justify-end gap-1.5">
                            {canManage && rankingScope === "MONTH" && (
                              <Button size="sm" variant="ghost" className="text-xs text-muted-foreground" onClick={() => setSummaryStudent(row)}>
                                {t.league.criteriaButton}
                              </Button>
                            )}
                            <Button size="sm" variant="outline" asChild className="text-xs font-semibold border-input text-primary">
                              <Link to={`/portfolio?studentId=${row.studentId}`}>{t.common.viewPortfolio}</Link>
                            </Button>
                          </div>
                        </td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex items-center justify-between border-t border-border/70 px-5 py-3 text-xs text-muted-foreground">
              <span>
                {filteredRanking.length === 0 ? 0 : (safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredRanking.length)} / {filteredRanking.length}
              </span>
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" disabled={safePage <= 1} onClick={() => setRankingPage((page) => Math.max(1, page - 1))}>
                  <ChevronLeft />{t.common.previous}
                </Button>
                <span className="font-semibold text-foreground">{safePage}/{pageCount}</span>
                <Button variant="outline" size="sm" disabled={safePage >= pageCount} onClick={() => setRankingPage((page) => Math.min(pageCount, page + 1))}>
                  {t.common.next}<ChevronRight />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Right Info Widgets */}
        <div className="space-y-5">
          <SubjectCard data={loadedData} t={t} language={language} />

          <Card className="rounded-lg border border-border bg-card shadow-xs">
            <CardHeader className="py-4 border-b border-border/70">
              <CardTitle className="text-sm font-bold text-foreground">{t.league.rulesTitle}</CardTitle>
              <CardDescription className="text-xs">{t.league.rulesSubtitle}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 pt-4">
              {Object.entries(categoryLabels).map(([key, label]) => (
                <div key={key} className="flex items-center justify-between rounded-xl bg-muted/60 border border-border/70 px-3.5 py-2.5 text-xs">
                  <span className="font-medium text-foreground">{label}</span>
                  <span className="font-bold text-primary">
                    {loadedData.rules.filter((rule) => rule.category === key).length}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </section>

      {/* Per-class leaderboards: each class's strongest students */}
      {visibleClassBoards.length > 0 && (
        <section className="mt-6">
          <SectionTitle icon={Medal} title={t.league.classBoardsTitle} description={t.league.classBoardsDesc} />
          <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {visibleClassBoards.map((board) => (
              <ClassBoardCard key={board.className} board={board} t={t} linkPortfolios={canOpenPortfolios} onOpen={() => openClassRanking(board.className)} />
            ))}
          </div>
        </section>
      )}

      {/* Dialogs */}
      <AchievementDialog key={achievementOpen ? "open" : "closed"} open={achievementOpen} onOpenChange={setAchievementOpen} data={loadedData} subjects={refs.data?.subjects ?? []} pending={mutation.isPending} onSave={(payload) => mutation.mutate({ path: "/league/achievements", method: "POST", payload })} />
      <SubjectDialog key={`${month}-${subjectOpen ? "open" : "closed"}`} open={subjectOpen} onOpenChange={setSubjectOpen} data={loadedData} subjects={refs.data?.subjects ?? []} month={month} language={language} pending={mutation.isPending} onSave={(payload) => mutation.mutate({ path: "/league/subject-month", method: "PUT", payload })} />
      <SummaryDialog key={summaryStudent?.studentId ?? "summary-closed"} row={summaryStudent} onOpenChange={(open) => !open && setSummaryStudent(null)} month={month} pending={mutation.isPending} onSave={(payload) => mutation.mutate({ path: "/league/summaries", method: "PUT", payload })} />
    </>
  )
}

function Podium({ row, place, t }: { row: LeagueRow; place: number; t: ReturnType<typeof useTranslation>["t"] }) {
  const placeLabels = [t.league.gold1st, t.league.silver2nd, t.league.bronze3rd]
  const medalColors = ["text-primary", "text-primary", "text-primary"]
  const bgColors = ["bg-card border-primary/40", "bg-card border-border", "bg-card border-border"]

  return (
    <div className={`rounded-lg border ${bgColors[place - 1]} p-5 shadow-xs flex items-center gap-4 transition hover:shadow-md`}>
      <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-card shadow-xs">
        <Medal className={`size-6 ${medalColors[place - 1]}`} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-bold uppercase tracking-wider text-primary">{placeLabels[place - 1]}</p>
        <p className="mt-1 truncate font-bold text-foreground text-sm">{row.fullName}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {row.className} · <strong className="text-primary font-bold">{row.totalXp} XP</strong>
        </p>
      </div>
    </div>
  )
}

type LeagueTranslations = ReturnType<typeof useTranslation>["t"]
const placeStyles = [
  { card: "bg-card border-primary/40", medal: "text-primary" },
  { card: "bg-card border-border", medal: "text-primary" },
  { card: "bg-card border-border", medal: "text-primary" },
]

function SectionTitle({ icon: Icon, title, description }: { icon: typeof Trophy; title: string; description: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
      <div>
        <h2 className="text-sm font-bold text-foreground">{title}</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
    </div>
  )
}

function ClassPodium({ board, place, t, onOpen }: { board: ClassLeaderboard<LeagueRow>; place: number; t: LeagueTranslations; onOpen: () => void }) {
  const placeLabels = [t.league.gold1st, t.league.silver2nd, t.league.bronze3rd]
  const style = placeStyles[place - 1]
  const best = board.top[0]
  return (
    <button type="button" onClick={onOpen} className={`rounded-lg border ${style.card} p-5 text-left shadow-xs transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-primary`}>
      <div className="flex items-center gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-lg bg-card text-lg font-bold text-primary shadow-xs">{board.className}</span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-wider text-primary">{placeLabels[place - 1]}</p>
          <p className="mt-1 text-sm font-bold text-foreground">
            {board.averageXp} <span className="text-xs font-medium text-muted-foreground">{t.league.classAverageXp}</span>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">{tr("{totalXp} XP · {studentCount} {classStudents} · {activeCount} {classActive}", { totalXp: board.totalXp, studentCount: board.studentCount, classStudents: t.league.classStudents, activeCount: board.activeCount, classActive: t.league.classActive })}</p>
        </div>
        <Medal className={`size-6 shrink-0 ${style.medal}`} />
      </div>
      {best && <p className="mt-3 truncate border-t border-border/60 pt-2.5 text-xs text-muted-foreground">★ <strong className="font-semibold text-foreground">{best.fullName}</strong> · {best.totalXp} XP</p>}
    </button>
  )
}

function ClassBoardCard({ board, t, linkPortfolios, onOpen }: { board: ClassLeaderboard<LeagueRow>; t: LeagueTranslations; linkPortfolios: boolean; onOpen: () => void }) {
  const placeBadges = ["bg-primary text-primary-foreground", "bg-secondary text-primary", "bg-secondary text-primary"]
  return (
    <Card className="rounded-lg border border-border bg-card shadow-xs">
      <CardHeader className="flex flex-row items-center justify-between gap-3 border-b border-border/70 py-3.5">
        <div className="min-w-0">
          <CardTitle className="text-base font-bold text-primary">{board.className}</CardTitle>
          <CardDescription className="text-xs">
            {board.studentCount} {t.league.classStudents} · {board.activeCount} {t.league.classActive}
          </CardDescription>
        </div>
        <Badge variant="secondary" className="shrink-0 bg-secondary font-semibold text-primary">{board.averageXp} {t.league.classAverageXp}</Badge>
      </CardHeader>
      <CardContent className="p-0">
        {board.top.length === 0 ? (
          <p className="px-5 py-6 text-center text-xs text-muted-foreground">{t.league.noClassXp}</p>
        ) : (
          <ol className="divide-y divide-border">
            {board.top.map((row) => (
              <li key={row.studentId} className="flex items-center gap-3 px-4 py-2.5">
                <span className={`grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold ${placeBadges[row.place - 1] ?? "bg-muted/60 text-muted-foreground"}`}>{row.place}</span>
                {linkPortfolios
                  ? <Link to={`/portfolio?studentId=${row.studentId}`} className="min-w-0 flex-1 truncate text-sm font-medium text-foreground hover:text-primary hover:underline">{row.fullName}</Link>
                  : <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{row.fullName}</span>}
                <span className="shrink-0 text-sm font-bold text-primary">{row.totalXp} <span className="text-[11px] font-medium text-muted-foreground">XP</span></span>
              </li>
            ))}
          </ol>
        )}
        <div className="border-t border-border/70 px-4 py-2">
          <Button variant="ghost" size="sm" className="w-full text-xs text-primary" onClick={onOpen}>{t.league.showClassRanking}</Button>
        </div>
      </CardContent>
    </Card>
  )
}

function SubjectCard({ data, t, language }: { data: LeagueData; t: ReturnType<typeof useTranslation>["t"]; language: ReturnType<typeof useTranslation>["language"] }) {
  const item = data.subjectMonth
  return (
    <div className="rounded-lg border border-primary/30 bg-gov-navy p-6 text-white shadow-sm">
      <div className="flex items-center gap-2 text-white/90">
        <BookOpen className="size-4" />
        <span className="text-[11px] font-bold uppercase tracking-wider">{t.league.subjectOfTheMonth}</span>
      </div>
      <h3 className="mt-2 text-lg font-bold text-white">{item?.subjectName ? tr(item.subjectName) : t.league.noSubjectAnnounced}</h3>
      <p className="mt-1 text-xs text-white/80">
        {item ? formatMonthKey(item.monthKey, language) : t.league.noSubjectAnnounced}
      </p>

      {item && (
        <div className="mt-4 rounded-xl border border-white/15 bg-white/10 p-3.5 text-xs">
          <p className="text-white/80 font-medium">{tr("Natija:")}</p>
          <p className="mt-0.5 font-bold text-white">{item.winnerName ?? "—"}</p>
          {item.winnerName && <p className="mt-0.5 text-white/90">{tr(item.nominationName)}</p>}
        </div>
      )}
    </div>
  )
}

function classNames(rows: LeagueRow[]) {
  return [...new Set(rows.map((row) => row.className))].sort((left, right) => left.localeCompare(right, "uz", { numeric: true }))
}

function AchievementDialog({ open, onOpenChange, data, subjects, pending, onSave }: { open: boolean; onOpenChange: (open: boolean) => void; data: LeagueData; subjects: References["subjects"]; pending: boolean; onSave: (payload: unknown) => void }) {
  const [requestId] = useState(() => crypto.randomUUID())
  const classes = classNames(data.leaderboard)
  const [className, setClassName] = useState(classes[0] ?? "")
  const students = data.leaderboard.filter((row) => row.className === className)
  const [studentId, setStudentId] = useState(students[0]?.studentId ?? "")
  const rules = data.rules.filter((rule) => rule.category !== "TEACHER_CHOICE" && rule.category !== "MANUAL")
  const [ruleId, setRuleId] = useState("")
  const [subjectId, setSubjectId] = useState("NONE")
  const [title, setTitle] = useState("")
  const [details, setDetails] = useState("")
  const today = useSchoolToday()
  const [date, setDate] = useState(today)
  const [teacherIds, setTeacherIds] = useState<string[]>([])
  // O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
  // const historical = subjectId !== "NONE" && date < today
  const historical = false
  const rule = rules.find((item) => item.id === ruleId)

  function chooseClass(value: string) {
    setClassName(value)
    setTeacherIds([])
    setStudentId(data.leaderboard.find((row) => row.className === value)?.studentId ?? "")
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl bg-card">
        <DialogHeader>
          <DialogTitle className="text-primary">{tr("Yutuq va XP qo‘shish")}</DialogTitle>
          <DialogDescription>{tr("Sinf, o‘quvchi va yutuq mezonini tanlang.")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label={tr("Sinf")} value={className} onChange={chooseClass} items={classes.map((item) => [item, item])} />
          <SelectField label={tr("O‘quvchi")} value={studentId} onChange={(value) => { setStudentId(value); setTeacherIds([]) }} items={students.map((row) => [row.studentId, `${row.fullName} · ${row.studentCode}`])} />
          <SelectField label={tr("XP qoidasi")} value={ruleId} onChange={setRuleId} items={rules.map((item) => [item.id, tr("{label} · +{xp} XP", { label: tr(item.label), xp: item.xp })])} />
          <SelectField label={tr("Fan")} value={subjectId} onChange={(value) => { setSubjectId(value); setTeacherIds([]) }} items={[["NONE", tr("Fan tanlanmagan")], ...subjects.filter((item) => item.isActive).map((item) => [item.id, tr(item.name)])]} />
          <div className="space-y-2">
            <Label>{tr("Sana")}</Label>
            <Input type="date" max={today} value={date} onChange={(event) => setDate(event.target.value)} className="bg-muted" />
          </div>
          {/* O‘CHIRILGAN (ustozlar ligasi kerak emas): qaytarish uchun izohni olib tashlang.
          {historical && <HistoricalTeacherSelect value={teacherIds} onChange={setTeacherIds} />}
          */}
          <div className="space-y-2 sm:col-span-2">
            <Label>{tr("Nima uchun?")}</Label>
            <Input value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder={rule?.label ?? tr("Yutuq nomi")} className="bg-muted" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label>{tr("Batafsil izoh")}</Label>
            <Textarea value={details} maxLength={1000} onChange={(event) => setDetails(event.target.value)} className="bg-muted" />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr("Bekor qilish")}</Button>
          <Button disabled={pending || !date || date > today || (historical && !teacherIds.length) || !className || !studentId || !ruleId || title.trim().length < 2 || details.trim().length < 3} onClick={() => onSave({ requestId, studentId, teacherIds: historical ? teacherIds : undefined, awardMode: "PRESET", ruleId, subjectId: subjectId === "NONE" ? null : subjectId, title, details, achievementDate: date })} className="bg-primary hover:bg-primary/90 text-primary-foreground">{tr("+{value} XP saqlash", { value: rule?.xp ?? 0 })}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MonthPicker({ value, language, onChange }: { value: string; language: ReturnType<typeof useTranslation>["language"]; onChange: (value: string) => void }) {
  const selectedYear = Number(value.slice(0, 4))
  const selectedMonth = value.slice(5, 7)
  const currentYear = Number(schoolDate().slice(0, 4))
  const startYear = Math.min(currentYear - 5, selectedYear - 2)
  const years = Array.from({ length: 11 }, (_, index) => startYear + index)

  return (
    <div className="grid w-full grid-cols-[minmax(130px,1fr)_94px] gap-2 sm:w-auto">
      <Select value={selectedMonth} onValueChange={(nextMonth) => onChange(`${selectedYear}-${nextMonth}`)}>
        <SelectTrigger className="w-full bg-muted border-input text-xs font-semibold capitalize"><SelectValue /></SelectTrigger>
        <SelectContent className="bg-card">
          {Array.from({ length: 12 }, (_, index) => {
            const month = String(index + 1).padStart(2, "0")
            return <SelectItem key={month} value={month}><span className="capitalize">{monthName(index + 1, language)}</span></SelectItem>
          })}
        </SelectContent>
      </Select>
      <Select value={String(selectedYear)} onValueChange={(year) => onChange(`${year}-${selectedMonth}`)}>
        <SelectTrigger className="w-full bg-muted border-input text-xs font-semibold"><SelectValue /></SelectTrigger>
        <SelectContent className="bg-card">
          {years.map((year) => <SelectItem key={year} value={String(year)}>{year}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

function SubjectDialog({ open, onOpenChange, data, subjects, month, language, pending, onSave }: { open: boolean; onOpenChange: (open: boolean) => void; data: LeagueData; subjects: References["subjects"]; month: string; language: ReturnType<typeof useTranslation>["language"]; pending: boolean; onSave: (payload: unknown) => void }) {
  const previous = data.previousSubjectMonth
  // Oldingi oy g‘olibi uning o‘sha oydagi faolligiga qarab tanlanadi.
  const candidateLeaderboard = previous ? data.previousLeaderboard : data.leaderboard
  const classes = classNames(candidateLeaderboard)
  const initialClass = previous?.winnerClassName ?? classes[0] ?? ""
  const [className, setClassName] = useState(initialClass)
  const students = candidateLeaderboard.filter((row) => row.className === className)
  const [subjectId, setSubjectId] = useState(data.subjectMonth?.subjectId ?? "")
  const [winnerStudentId, setWinnerStudentId] = useState(previous?.winnerStudentId ?? "")
  const [nominationName, setNominationName] = useState(previous?.winnerStudentId ? previous.nominationName : previous ? tr("{subjectName} fani faoli", { subjectName: tr(previous.subjectName) }) : "")
  const [notes, setNotes] = useState(previous?.winnerStudentId ? previous.notes : "")
  function chooseClass(value: string) { setClassName(value); setWinnerStudentId("") }
  const validPreviousWinner = !previous || Boolean(className && winnerStudentId && nominationName.trim().length >= 2)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl bg-card">
        <DialogHeader>
          <DialogTitle className="text-primary">{tr("Oy fanini e’lon qilish")}</DialogTitle>
          <DialogDescription>{previous ? tr("{value} uchun eng faol o‘quvchini tanlang va {value2} fanini e’lon qiling.", { value: formatMonthKey(previous.monthKey, language), value2: formatMonthKey(month, language) }) : tr("{value} fani e’lon qilinadi.", { value: formatMonthKey(month, language) })}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {previous && (
            <div className="rounded-lg border border-border bg-secondary p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">{tr("1. Oldingi oyning eng faol o‘quvchisi")}</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <SelectField label={tr("Sinf")} value={className} onChange={chooseClass} items={classes.map((item) => [item, item])} />
                <SelectField label={tr("Eng faol o‘quvchi")} value={winnerStudentId} onChange={setWinnerStudentId} items={students.map((row) => [row.studentId, tr("{fullName} · {studentCode} · {totalXp} XP", { fullName: row.fullName, studentCode: row.studentCode, totalXp: row.totalXp })])} />
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">{tr("Nominatsiya")}</Label>
                  <Input value={nominationName} onChange={(e) => setNominationName(e.target.value)} className="bg-card" />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label className="text-xs">{tr("Izoh / Yutuq sababi")}</Label>
                  <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={tr("Masalan: Olimpiada 1-o‘rin g‘olibi")} className="bg-card" />
                </div>
              </div>
            </div>
          )}
          <div className="rounded-xl border border-border bg-muted/60 p-4">
            <p className="text-xs font-bold uppercase tracking-wider text-primary">{tr("{value}. Yangi oy fani", { value: previous ? "2" : "1" })}</p>
            <div className="mt-2">
              <SelectField label={tr("Fan")} value={subjectId} onChange={setSubjectId} items={subjects.filter((item) => item.isActive).map((item) => [item.id, tr(item.name)])} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr("Bekor qilish")}</Button>
          <Button disabled={pending || !subjectId || !validPreviousWinner} onClick={() => onSave({ monthKey: month, subjectId, previousWinner: previous ? { studentId: winnerStudentId, nominationName, notes } : null })} className="bg-primary hover:bg-primary/90 text-primary-foreground">
            {previous ? tr("Eng faol o‘quvchi va yangi fanni e’lon qilish") : tr("Oy fanini e’lon qilish")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SummaryDialog({ row, onOpenChange, month, pending, onSave }: { row: LeagueRow | null; onOpenChange: (open: boolean) => void; month: string; pending: boolean; onSave: (payload: unknown) => void }) {
  const [presentDays, setPresentDays] = useState(String(row?.presentDays ?? 0))
  const [unexcusedAbsences, setAbsences] = useState(String(row?.unexcusedAbsences ?? 0))
  const [booksRead, setBooks] = useState(String(row?.booksRead ?? 0))
  const [manualOverride, setManualOverride] = useState(row?.attendanceManual ?? true)
  // Mirror the server rule exactly: February can never hold 30 school days.
  const monthLength = daysInMonth(month)
  const invalidAttendance = Number(presentDays) + Number(unexcusedAbsences) > monthLength

  return (
    <Dialog open={Boolean(row)} onOpenChange={onOpenChange}>
      <DialogContent className="bg-card">
        <DialogHeader>
          <DialogTitle className="text-primary">{tr("Qo‘shimcha mezonlar")}</DialogTitle>
          <DialogDescription>{tr("{fullName} uchun davomat va o‘qilgan kitoblar soni.", { fullName: row?.fullName })}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-3">
          <NumberField icon={CalendarCheck2} label={tr("Qatnashgan kun")} value={presentDays} onChange={setPresentDays} />
          <NumberField icon={Award} label={tr("Sababsiz")} value={unexcusedAbsences} onChange={setAbsences} />
          <NumberField icon={BookOpen} label={tr("Kitob")} value={booksRead} onChange={setBooks} />
        </div>
        {invalidAttendance && <p className="text-xs text-red-600 dark:text-red-300">{tr("Kunlar yig‘indisi {monthLength} dan oshmasligi kerak.", { monthLength: monthLength })}</p>}
        <label className="flex items-start gap-2 rounded-xl border border-border bg-muted/40 p-3 text-xs leading-5">
          <input type="checkbox" className="mt-0.5" checked={manualOverride} onChange={(event) => setManualOverride(event.target.checked)} />
          <span>
            <strong className="font-semibold">{tr("Qo‘lda kiritilgan deb belgilansin.")}</strong>{" "}{tr("Belgilansa, kunlik davomat saqlanganda bu oy qayta hisoblanmaydi. Belgilanmasa, oy kunlik davomatdan avtomatik hisoblanadi.")}</span>
        </label>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{tr("Bekor qilish")}</Button>
          <Button disabled={pending || !row || invalidAttendance} onClick={() => row && onSave({ studentId: row.studentId, monthKey: month, presentDays, unexcusedAbsences, booksRead, manualOverride })} className="bg-primary hover:bg-primary/90 text-primary-foreground">{tr("Saqlash")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SelectField({ label, value, onChange, items }: { label: string; value: string; onChange: (value: string) => void; items: string[][] }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium">{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-full bg-muted border-input">
          <SelectValue placeholder={tr("Tanlang")} />
        </SelectTrigger>
        <SelectContent className="bg-card">
          {items.map(([id, text]) => <SelectItem key={id} value={id}>{text}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )
}

function NumberField({ icon: Icon, label, value, onChange }: { icon: typeof Award; label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div className="space-y-1.5">
      <Label className="flex items-center gap-1 text-xs font-medium text-muted-foreground"><Icon className="size-3.5" />{label}</Label>
      <Input type="number" min="0" value={value} onChange={(event) => onChange(event.target.value)} className="bg-muted" />
    </div>
  )
}
import { schoolDate } from "../../shared/school-date"
import { tr } from "../../shared/text"
