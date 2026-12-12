import { useMemo, useState } from 'react'
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Crown,
  GraduationCap,
  Search,
  ShieldCheck,
  Sparkles,
  Trophy,
  UsersRound,
  X,
} from 'lucide-react'
import { tr } from '../../../shared/text'
import { card, Message, monthName, pupilInitials, Tabs, useLeague } from './public-shared'

export function LeagueSection({ schoolId = '' }: { schoolId?: string }) {
  const [selectedMonth, setSelectedMonth] = useState<string>('')
  const [scope, setScope] = useState<'MONTH' | 'YEAR'>('MONTH')
  const [viewMode, setViewMode] = useState<'pupils' | 'classes'>('pupils')
  const [gradeFilter, setGradeFilter] = useState<number | 'ALL'>('ALL')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const pageSize = 20

  const query = useLeague(schoolId, selectedMonth)
  const data = query.data

  // The active month displayed (defaults to data.mainMonth or data.month)
  const activeMonth = selectedMonth || data?.mainMonth || data?.month || ''

  // Only months with XP > 0 (strictly provided by backend availableMonths)
  const months = useMemo(() => {
    return data?.availableMonths ?? []
  }, [data?.availableMonths])

  // Select appropriate pupils and classes based on month/year scope
  const allPupils = useMemo(() => {
    if (!data) return []
    return scope === 'YEAR' ? (data.yearly ?? []) : (data.monthly ?? [])
  }, [data, scope])

  const allClasses = useMemo(() => {
    if (!data) return []
    return scope === 'YEAR' ? (data.yearlyClasses ?? []) : (data.classes ?? [])
  }, [data, scope])

  // Filter pupils by grade and search query
  const needle = search.toLocaleLowerCase().trim()
  const filteredPupils = useMemo(() => {
    return allPupils.filter((p) => {
      if (gradeFilter !== 'ALL' && p.grade !== gradeFilter) return false
      if (needle && !`${p.name} ${p.className}`.toLocaleLowerCase().includes(needle)) return false
      return true
    })
  }, [allPupils, gradeFilter, needle])

  // Filter classes by grade and search query
  const filteredClasses = useMemo(() => {
    return allClasses.filter((c) => {
      if (gradeFilter !== 'ALL' && c.grade !== gradeFilter) return false
      if (needle && !c.name.toLocaleLowerCase().includes(needle)) return false
      return true
    })
  }, [allClasses, gradeFilter, needle])

  // Paginated pupils
  const totalPages = Math.max(1, Math.ceil(filteredPupils.length / pageSize))
  const paginatedPupils = useMemo(() => {
    const start = (page - 1) * pageSize
    return filteredPupils.slice(start, start + pageSize)
  }, [filteredPupils, page, pageSize])

  // Reset page on filter changes
  const handleGradeChange = (g: number | 'ALL') => { setGradeFilter(g); setPage(1) }
  const handleSearchChange = (val: string) => { setSearch(val); setPage(1) }

  // Top 3 for podium (only when no search is active)
  const podiumPupils = useMemo(() => {
    if (needle || filteredPupils.length < 3) return []
    return filteredPupils.slice(0, 3)
  }, [filteredPupils, needle])

  const maxClassAverage = useMemo(() => {
    if (!filteredClasses.length) return 1
    return Math.max(...filteredClasses.map((c) => c.average), 1)
  }, [filteredClasses])

  const stats = data?.stats

  return (
    <div className="space-y-8">
      {/* Introduction & Period Controls */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            <Trophy className="size-6 text-amber-500" aria-hidden="true" />
            {tr('Student Growth League — Maktab reytingi')}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
            {tr('O‘quvchilar va sinflarning darsdagi faolligi, fan olimpiadalari va sertifikatlari bo‘yicha rasmiy reytingi.')}
          </p>
        </div>

        {/* Scope Tabs: Monthly vs Academic Year */}
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            label={tr('Hisob davri')}
            value={scope}
            onChange={(val) => { setScope(val); setPage(1) }}
            options={[['MONTH', tr('Oylik reyting')], ['YEAR', tr('O‘quv yili (Umumiy)')]] as const}
          />
        </div>
      </div>

      {/* Month Selector Pills (shown when scope is MONTH) */}
      {scope === 'MONTH' && months.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-y border-border/60 py-3">
          <span className="text-xs font-semibold text-muted-foreground mr-1">{tr('Oy tanlang:')}</span>
          {months.map((m) => {
            const isSelected = activeMonth === m
            return (
              <button
                key={m}
                type="button"
                onClick={() => { setSelectedMonth(m); setPage(1) }}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  isSelected
                    ? 'bg-primary text-primary-foreground shadow-sm'
                    : 'bg-muted/70 text-foreground hover:bg-muted'
                }`}
              >
                {monthName(m)}
              </button>
            )
          })}
        </div>
      )}

      {/* KPI Stats Cards */}
      {stats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          <div className={`${card} p-4`}>
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Trophy className="size-4 text-amber-500" aria-hidden="true" />
              <span>{tr('Eng yuqori natija')}</span>
            </div>
            <p className="mt-2 text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              {scope === 'YEAR' ? stats.topYearlyXp : stats.topMonthlyXp} XP
            </p>
            <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
              {scope === 'YEAR' ? tr('O‘quv yili rekordi') : tr('Oylik peshqadam')}
            </p>
          </div>

          <div className={`${card} p-4`}>
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <UsersRound className="size-4 text-sky-500" aria-hidden="true" />
              <span>{tr('Faol o‘quvchilar')}</span>
            </div>
            <p className="mt-2 text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              {(scope === 'YEAR' ? stats.yearlyActivePupils : stats.monthlyActivePupils) === 1 ? tr('1 nafar o‘quvchi') : tr('{count} nafar o‘quvchi', { count: scope === 'YEAR' ? stats.yearlyActivePupils : stats.monthlyActivePupils })}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{tr('Ball to‘plagan o‘quvchilar')}</p>
          </div>

          <div className={`${card} p-4`}>
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Crown className="size-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              <span>{tr('Yetakchi sinf')}</span>
            </div>
            <p className="mt-2 truncate text-base font-bold text-foreground sm:text-lg">
              {(scope === 'YEAR' ? stats.leadingClassYearly : stats.leadingClassMonthly) ?? '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{tr('O‘rtacha ball bo‘yicha 1-o‘rin')}</p>
          </div>

          <div className={`${card} p-4`}>
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <Sparkles className="size-4 text-emerald-500" aria-hidden="true" />
              <span>{tr('Jami berilgan XP')}</span>
            </div>
            <p className="mt-2 text-xl font-bold tabular-nums text-foreground sm:text-2xl">
              {scope === 'YEAR' ? stats.yearlyTotalXp : stats.monthlyTotalXp} XP
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">{tr('Tasdiqlangan umumiy ballar')}</p>
          </div>
        </div>
      )}

      {/* Subject of the Month Banner (if available) */}
      {data?.subjectMonth && scope === 'MONTH' && (
        <div className="relative overflow-hidden rounded-xl border border-primary/20 bg-gradient-to-r from-primary/10 via-background to-background p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-primary/20 px-2.5 py-0.5 text-xs font-bold text-primary">
                  ★ {tr('Fan oyligi')}
                </span>
                <span className="text-xs font-semibold text-muted-foreground">{tr(data.subjectMonth.subjectName)}</span>
              </div>
              <h3 className="mt-1.5 text-base font-bold text-foreground sm:text-lg">
                {tr(data.subjectMonth.nominationName)}
              </h3>
              {data.subjectMonth.notes && (
                <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{tr(data.subjectMonth.notes)}</p>
              )}
            </div>
            {data.subjectMonth.winnerName && (
              <div className="shrink-0 rounded-lg border border-border bg-card/90 p-3 sm:text-right">
                <span className="block text-xs font-medium text-muted-foreground">{tr('Oy g‘olibi:')}</span>
                <span className="block text-sm font-bold text-foreground">{data.subjectMonth.winnerName}</span>
                <span className="text-xs text-primary font-semibold">{data.subjectMonth.winnerClassName}</span>
              </div>
            )}
          </div>
        </div>
      )}


      {/* Main Filter & Navigation Bar */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-border/60 pb-4">
        {/* Mode Selector: O‘quvchilar reytingi vs Sinflar ligasi */}
        <div className="grid w-full grid-cols-2 rounded-xl border border-border/80 bg-muted/60 p-1 sm:inline-flex sm:w-auto" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'pupils'}
            onClick={() => { setViewMode('pupils'); setPage(1) }}
            className={`flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all sm:px-3.5 sm:gap-2 ${
              viewMode === 'pupils' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <GraduationCap className="size-4 shrink-0" />
            <span className="truncate">{tr('O‘quvchilar reytingi')}</span> <span>({filteredPupils.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'classes'}
            onClick={() => { setViewMode('classes'); setPage(1) }}
            className={`flex min-w-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-bold transition-all sm:px-3.5 sm:gap-2 ${
              viewMode === 'classes' ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <UsersRound className="size-4 shrink-0" />
            <span className="truncate">{tr('Sinflar ligasi')}</span> <span>({filteredClasses.length})</span>
          </button>
        </div>

        {/* Grade Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-muted-foreground mr-1 hidden lg:inline">{tr('Sinflar:')}</span>
          {(['ALL', 8, 9, 10, 11] as const).map((grade) => (
            <button
              key={String(grade)}
              type="button"
              onClick={() => handleGradeChange(grade)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                gradeFilter === grade
                  ? 'bg-foreground text-background font-bold'
                  : 'bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              {grade === 'ALL' ? tr('Barchasi') : tr('{grade}-sinf', { grade })}
            </button>
          ))}
        </div>
      </div>

      {/* Live Search Input */}
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          value={search}
          onChange={(event) => handleSearchChange(event.target.value)}
          placeholder={viewMode === 'pupils' ? tr('O‘quvchi ismi yoki sinf (masalan: 11-B)...') : tr('Sinf nomini qidirish...')}
          aria-label={tr('Qidirish')}
          className="h-10 w-full rounded-xl border border-input bg-card pl-10 pr-9 text-sm text-foreground shadow-sm outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 dark:bg-field"
        />
        {search && (
          <button
            type="button"
            onClick={() => handleSearchChange('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            aria-label={tr('Tozalash')}
          >
            <X className="size-4" />
          </button>
        )}
      </div>

      {query.isPending ? (
        <Message title={tr('Yuklanmoqda…')} />
      ) : query.isError ? (
        <Message title={tr('Ma’lumotlar yuklanmadi.')} retry={() => void query.refetch()} />
      ) : viewMode === 'pupils' ? (
        <div className="space-y-6">
          {/* Podium (Top 3) Showcase - displayed on full views */}
          {podiumPupils.length === 3 && page === 1 && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 sm:items-end">
              {/* #2 Silver (Left) */}
              <div className={`${card} order-2 sm:order-1 border-slate-300 dark:border-slate-700 bg-gradient-to-b from-slate-400/10 via-card to-card p-5 text-center shadow-sm`}>
                <div className="mx-auto grid size-12 place-items-center rounded-full bg-slate-300/30 text-xl font-bold text-slate-600 dark:text-slate-300">
                  🥈
                </div>
                <span className="mt-2 inline-block rounded-full bg-slate-400/20 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-300">{tr("2-o‘rin")}</span>
                <p className="mt-2 truncate font-bold text-foreground text-base">{podiumPupils[1].name}</p>
                <p className="text-xs font-semibold text-primary">{podiumPupils[1].className}</p>
                <div className="mt-3 inline-block rounded-full bg-primary/10 px-3 py-1 text-sm font-extrabold text-primary tabular-nums">
                  {podiumPupils[1].xp} XP
                </div>
              </div>

              {/* #1 Gold (Center - Highest) */}
              <div className={`${card} order-1 sm:order-2 border-amber-400/80 bg-gradient-to-b from-amber-500/15 via-card to-card p-6 text-center shadow-md relative sm:-translate-y-2`}>
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-3 py-0.5 text-xs font-black text-white shadow">
                    <Crown className="size-3.5" />{" "}{tr("1-o‘rin")}</span>
                </div>
                <div className="mx-auto mt-1 grid size-14 place-items-center rounded-full bg-amber-500/25 text-2xl font-black text-amber-600 dark:text-amber-300 ring-4 ring-amber-400/30">
                  🥇
                </div>
                <p className="mt-3 truncate font-extrabold text-foreground text-lg">{podiumPupils[0].name}</p>
                <p className="text-xs font-bold text-primary">{podiumPupils[0].className}</p>
                <div className="mt-3 inline-block rounded-full bg-amber-500 px-3.5 py-1 text-base font-black text-white shadow-sm tabular-nums">
                  {podiumPupils[0].xp} XP
                </div>
              </div>

              {/* #3 Bronze (Right) */}
              <div className={`${card} order-3 border-amber-800/40 bg-gradient-to-b from-amber-700/10 via-card to-card p-5 text-center shadow-sm`}>
                <div className="mx-auto grid size-12 place-items-center rounded-full bg-amber-800/20 text-xl font-bold text-amber-800 dark:text-amber-400">
                  🥉
                </div>
                <span className="mt-2 inline-block rounded-full bg-amber-800/20 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">{tr("3-o‘rin")}</span>
                <p className="mt-2 truncate font-bold text-foreground text-base">{podiumPupils[2].name}</p>
                <p className="text-xs font-semibold text-primary">{podiumPupils[2].className}</p>
                <div className="mt-3 inline-block rounded-full bg-primary/10 px-3 py-1 text-sm font-extrabold text-primary tabular-nums">
                  {podiumPupils[2].xp} XP
                </div>
              </div>
            </div>
          )}

          {/* Full Pupils Leaderboard Table */}
          {filteredPupils.length ? (
            <div className="space-y-4">
              <div className={`${card} overflow-hidden`}>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-border/80 bg-muted/50 text-xs font-semibold text-muted-foreground">
                      <tr>
                        <th className="w-11 px-2.5 py-3 text-center sm:w-14 sm:px-4">{tr('O‘rin')}</th>
                        <th className="px-2.5 py-3 sm:px-4">{tr('O‘quvchi')}</th>
                        <th className="hidden px-4 py-3 text-center sm:table-cell">{tr('Sinf')}</th>
                        <th className="hidden px-4 py-3 md:table-cell">{tr('Yutuqlar')}</th>
                        <th className="whitespace-nowrap px-2.5 py-3 text-right sm:px-4">{tr('Ball (XP)')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/60">
                      {paginatedPupils.map((pupil) => {
                        const isTop3 = pupil.rank <= 3
                        return (
                          <tr key={`${pupil.rank}-${pupil.name}-${pupil.className}`} className="transition-colors hover:bg-surface-hover">
                            <td className="px-2.5 py-3 text-center sm:px-4 sm:py-3.5">
                              <span className={`inline-grid size-7 place-items-center rounded-lg text-xs font-bold tabular-nums sm:size-8 ${
                                pupil.rank === 1 ? 'bg-amber-500 text-white shadow-sm' :
                                pupil.rank === 2 ? 'bg-slate-400 text-white' :
                                pupil.rank === 3 ? 'bg-amber-700 text-white' : 'bg-muted text-muted-foreground'
                              }`}>
                                {pupil.rank === 1 ? '🥇' : pupil.rank === 2 ? '🥈' : pupil.rank === 3 ? '🥉' : pupil.rank}
                              </span>
                            </td>
                            <td className="px-2.5 py-3 sm:px-4 sm:py-3.5">
                              <div className="flex items-center gap-2.5 sm:gap-3">
                                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-bold text-primary sm:size-9" aria-hidden="true">
                                  {pupilInitials(pupil.name)}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <span className={`block max-w-[10.5rem] truncate text-sm font-semibold text-foreground sm:max-w-none ${isTop3 ? 'font-bold' : ''}`}>
                                    {pupil.name}
                                  </span>
                                  <span className="block truncate text-xs text-muted-foreground sm:hidden">
                                    {pupil.className} {pupil.teacherChoices > 0 ? `· ★ ${tr('Teacher’s Choice')}` : ''}
                                  </span>
                                  {pupil.teacherChoices > 0 && (
                                    <span className="hidden text-xs text-muted-foreground sm:inline md:hidden">
                                      ★ {tr('Teacher’s Choice')} ({pupil.teacherChoices})
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="hidden px-4 py-3.5 text-center sm:table-cell">
                              <span className="inline-block whitespace-nowrap rounded-md bg-secondary px-2.5 py-0.5 text-xs font-bold text-secondary-foreground">
                                {pupil.className}
                              </span>
                            </td>
                            <td className="hidden px-4 py-3.5 md:table-cell">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {pupil.achievementsCount > 0 && (
                                  <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                                    <Award className="size-3 text-primary" /> {pupil.achievementsCount === 1 ? tr('1 ta yutuq') : tr('{count} ta yutuq', { count: pupil.achievementsCount })}
                                  </span>
                                )}
                                {pupil.teacherChoices > 0 && (
                                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                                    ★ {tr('Teacher’s Choice')} ({pupil.teacherChoices})
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-2.5 py-3 text-right font-bold tabular-nums sm:px-4 sm:py-3.5">
                              <span className="inline-block whitespace-nowrap rounded-full bg-primary/10 px-2.5 py-1 text-xs font-extrabold text-primary sm:px-3">
                                {pupil.xp} XP
                              </span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Pagination Controls */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between px-1">
                  <p className="text-xs text-muted-foreground">
                    {tr('{total} nafardan {start}–{end} ko‘rsatilmoqda', {
                      total: filteredPupils.length,
                      start: (page - 1) * pageSize + 1,
                      end: Math.min(page * pageSize, filteredPupils.length),
                    })}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground disabled:opacity-40 hover:bg-muted"
                      aria-label={tr('Oldingi')}
                    >
                      <ChevronLeft className="size-4" />
                    </button>
                    <span className="px-2 text-xs font-semibold tabular-nums text-foreground">
                      {page} / {totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="inline-flex size-8 items-center justify-center rounded-lg border border-border bg-card text-foreground disabled:opacity-40 hover:bg-muted"
                      aria-label={tr('Keyingi')}
                    >
                      <ChevronRight className="size-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Message
              title={needle ? tr('Qidiruv bo‘yicha natija topilmadi.') : tr('Bu davr uchun natijalar mavjud emas.')}
              subtitle={needle ? tr('O‘quvchi ismi yoki sinf nomini to‘g‘ri kiritganingizni tekshiring.') : undefined}
            />
          )}
        </div>
      ) : (
        /* Class Standings (Sinflar ligasi) */
        <div className="space-y-4">
          <div className="rounded-xl border border-border bg-muted/30 p-4">
            <p className="text-xs text-muted-foreground leading-relaxed">
              <strong>{tr("ℹ️ {value}", { value: tr('Sinflar baholash tizimi:') })}</strong> {tr('Sinflar bitta o‘quvchiga to‘g‘ri keladigan o‘rtacha XP bo‘yicha tartiblanadi. Bu sinflar soni va o‘quvchilar sonidan qat’i nazar eng adolatli musobaqani ta’minlaydi.')}
            </p>
          </div>

          {filteredClasses.length ? (
            <div className={`${card} overflow-hidden`}>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-border/80 bg-muted/50 text-xs font-semibold text-muted-foreground">
                    <tr>
                      <th className="w-10 px-2.5 py-2.5 text-center sm:w-14 sm:px-4 sm:py-3">{tr('O‘rin')}</th>
                      <th className="px-2.5 py-2.5 sm:px-4 sm:py-3">{tr('Sinf')}</th>
                      <th className="hidden px-4 py-3 sm:table-cell">{tr('Kuch ko‘rsatkichi')}</th>
                      <th className="hidden px-4 py-3 text-center sm:table-cell">{tr('O‘quvchilar')}</th>
                      <th className="whitespace-nowrap px-2.5 py-2.5 text-right sm:px-4 sm:py-3">{tr('Jami XP')}</th>
                      <th className="whitespace-nowrap px-2.5 py-2.5 text-right sm:px-4 sm:py-3">{tr('O‘rtacha XP')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {filteredClasses.map((item, index) => {
                      const rank = index + 1
                      const pct = Math.min(100, Math.round((item.average / maxClassAverage) * 100))
                      return (
                        <tr key={item.name} className="transition-colors hover:bg-surface-hover">
                          <td className="px-2.5 py-2.5 text-center sm:px-4 sm:py-3.5">
                            <span className={`inline-grid size-7 place-items-center rounded-lg text-xs font-bold tabular-nums sm:size-8 ${
                              rank === 1 ? 'bg-amber-500 text-white shadow-sm' :
                              rank === 2 ? 'bg-slate-400 text-white' :
                              rank === 3 ? 'bg-amber-700 text-white' : 'bg-muted text-muted-foreground'
                            }`}>
                              {rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : rank}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 sm:px-4 sm:py-3.5">
                            <span className="font-bold text-foreground text-sm sm:text-base">{item.name}</span>
                            <span className="block text-xs text-muted-foreground">
                              {tr("{grade}-sinf", { grade: item.grade })}
                              <span className="sm:hidden"> · {item.pupils === 1 ? tr('1 nafar o‘quvchi') : tr('{count} nafar o‘quvchi', { count: item.pupils })}</span>
                            </span>
                          </td>
                          <td className="hidden px-4 py-3.5 sm:table-cell">
                            <div className="w-32">
                              <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-1">
                                <span>{pct}%</span>
                              </div>
                              <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    rank === 1 ? 'bg-amber-500' : rank <= 3 ? 'bg-primary' : 'bg-primary/70'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="hidden px-4 py-3.5 text-center text-xs text-muted-foreground tabular-nums sm:table-cell">
                            {item.pupils === 1 ? tr('1 nafar o‘quvchi') : tr('{count} nafar o‘quvchi', { count: item.pupils })}
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right font-semibold text-muted-foreground tabular-nums text-xs sm:px-4 sm:py-3.5 sm:text-sm">
                            {item.xp} XP
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-right sm:px-4 sm:py-3.5">
                            <span className="inline-block rounded-md bg-primary/10 px-2 py-1 text-xs font-bold tabular-nums text-primary sm:px-2.5">
                              {item.average} XP
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <Message title={tr('Sinflar bo‘yicha natija topilmadi.')} />
          )}
        </div>
      )}

      {/* Security & Privacy Shield Reassurance */}
      <aside className="rounded-xl border border-border/80 bg-card p-4 shadow-sm" aria-label={tr('Axborot xavfsizligi')}>
        <div className="flex items-start gap-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 text-xs leading-relaxed text-muted-foreground">
            <strong className="block font-semibold text-foreground">{tr('Maxfiylik va axborot xavfsizligi kafolati')}</strong>
            {tr('Ushbu sahifa rasmiy ochiq portal hisoblanadi. O‘quvchilarning shaxsiy xavfsizligini ta’minlash maqsadida familiyasi faqat bosh harfi bilan beriladi, shaxsiy login kodi, telefon raqami, paroli va davomat hisoboti ochiq tarmoqqa chiqarilmaydi. To‘liq shaxsiy profil faqat o‘quvchi va ota-onalarning shaxsiy kabinetida ko‘rinadi.')}
          </div>
        </div>
      </aside>
    </div>
  )
}

