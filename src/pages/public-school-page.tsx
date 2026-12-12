import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  CalendarClock,
  CalendarDays,
  ChevronRight,
  Clock,
  GraduationCap,
  Layers,
  LogIn,
  Mail,
  MapPin,
  Menu,
  Newspaper,
  Phone,
  Search,
  Trophy,
  UserCheck,
  UsersRound,
  X,
} from 'lucide-react'
import { useAuth } from '@/auth/auth-context'
import { useLanguage } from '@/i18n/language-context'
import { BrandMark } from '@/components/shared/brand-mark'
import { Button } from '@/components/ui/button'
import { GovUtilityBar } from '@/layout/gov-utility-bar'
import { publicDate, publicPathWithSchool, readPublic } from '@/features/public-site/public-shared'

const LeaguePreview = lazy(() => import('@/features/public-site/public-league-preview').then((m) => ({ default: m.LeaguePreview })))
const LeagueSection = lazy(() => import('@/features/public-site/public-league-section').then((m) => ({ default: m.LeagueSection })))
const TimetableSection = lazy(() => import('@/features/public-site/public-timetable-section').then((m) => ({ default: m.TimetableSection })))
const ClubsSection = lazy(() => import('@/features/public-site/public-clubs-section').then((m) => ({ default: m.ClubsSection })))
import type { PublicBellSchedule, PublicLeader, PublicNews, PublicSchoolOption, PublicSchoolStats, PublicSiteData, PublicSubjectInfo, PublicTeacher } from '../../shared/public-site'
import { PUBLIC_SITE_DEFAULTS } from '../../shared/public-site'
import { tr } from '../../shared/text'

/*
 * The school's open page for visitors who are not signed in: /, /yangiliklar,
 * /yangiliklar/:id, /ustozlar, /reyting, /dars-jadvali, /togaraklar. It is an
 * official school page: the portal's own shell (flag stripe, agency bar, brand
 * mark), plain institutional layout and the design tokens of the signed-in site,
 * so it follows the light/dark theme.
 */


const getCategories = (): Record<string, { label: string; badge: string }> => ({
  NEWS: { label: tr('Yangilik'), badge: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30' },
  EVENT: { label: tr('Tadbir'), badge: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30' },
  ANNOUNCEMENT: { label: tr('E’lon'), badge: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30' },
  ACHIEVEMENT: { label: tr('Yutuq'), badge: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' },
})
const date = publicDate
const card = 'rounded-md border border-border bg-card text-card-foreground'
const getExtraSections = () => [
  { path: '/reyting', label: tr('Reyting'), Component: LeagueSection },
  { path: '/dars-jadvali', label: tr('Dars jadvali'), Component: TimetableSection },
  { path: '/togaraklar', label: tr('To‘garaklar'), Component: ClubsSection },
]
const getQuickLinks = () => [
  { to: '/dars-jadvali', icon: CalendarDays, label: tr('Dars jadvali'), text: tr('Sinflar bo‘yicha haftalik darslar') },
  { to: '/reyting', icon: Trophy, label: tr('Reyting'), text: tr('Eng faol o‘quvchilar va sinflar') },
  { to: '/togaraklar', icon: CalendarClock, label: tr('To‘garaklar'), text: tr('To‘garaklar va mashg‘ulot vaqtlari') },
  { to: '/yangiliklar', icon: Newspaper, label: tr('Yangiliklar'), text: tr('Maktab hayotidagi voqealar va e’lonlar') },
  { to: '/ustozlar', icon: GraduationCap, label: tr('Ustozlar'), text: tr('Maktab pedagoglari') },
]

export function PublicSchoolPage() {
  const { user } = useAuth()
  const { language } = useLanguage()
  const location = useLocation()
  const navigate = useNavigate()
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const requestedSchool = searchParams.get('school')?.trim() ?? ''
  const isLockedToOwnSchool = Boolean(user && !user.isSuperAdmin && !user.isGlobalAdmin && user.schoolId)
  const [menu, setMenu] = useState(false), [search, setSearch] = useState(''), [subjectFilter, setSubjectFilter] = useState('')
  const menuToggle = useRef<HTMLButtonElement>(null)
  const effectiveSelectedSchool = isLockedToOwnSchool ? (user?.schoolId ?? '') : requestedSchool

  useEffect(() => {
    if (isLockedToOwnSchool && requestedSchool && requestedSchool !== user?.schoolId) {
      void navigate(location.pathname, { replace: true })
    }
  }, [isLockedToOwnSchool, location.pathname, navigate, requestedSchool, user?.schoolId])

  useEffect(() => {
    if (!menu) return
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenu(false)
        menuToggle.current?.focus()
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [menu])

  const query = useQuery({
    queryKey: ['public-site', effectiveSelectedSchool || 'primary'],
    queryFn: () => readPublic<PublicSiteData>('/site', effectiveSelectedSchool),
    staleTime: 30_000,
    retry: 1,
  })
  const fallbackPrimary = useQuery({
    queryKey: ['public-site', 'primary-recovery'],
    queryFn: () => readPublic<PublicSiteData>('/site'),
    enabled: !isLockedToOwnSchool && Boolean(effectiveSelectedSchool) && query.isError,
    staleTime: 30_000,
    retry: false,
  })
  useEffect(() => {
    if (!isLockedToOwnSchool && requestedSchool && query.isError && fallbackPrimary.data?.schools?.length) {
      void navigate(location.pathname, { replace: true })
    }
  }, [fallbackPrimary.data?.schools, isLockedToOwnSchool, location.pathname, navigate, query.isError, requestedSchool])

  const activeData = query.data ?? fallbackPrimary.data
  const schools: PublicSchoolOption[] = activeData?.schools ?? []
  const activeSchoolId = activeData?.school?.id || effectiveSelectedSchool || ''
  const article = useQuery({
    queryKey: ['public-news', activeSchoolId || 'primary', id],
    queryFn: () => readPublic<{ post: PublicNews }>(`/news/${id}`, activeSchoolId),
    enabled: Boolean(id),
    retry: false,
  })
  const school: PublicSiteData['school'] = activeData?.school ?? PUBLIC_SITE_DEFAULTS
  const stats = activeData?.stats
  const leadership: PublicLeader[] = activeData?.leadership ?? []
  const subjects: PublicSubjectInfo[] = activeData?.subjects ?? []
  const bellSchedule: PublicBellSchedule | null = activeData?.bellSchedule ?? null
  const categories = getCategories()
  const extraSections = getExtraSections()
  const quickLinks = getQuickLinks()
  const isNews = location.pathname.startsWith('/yangiliklar'), isTeachers = location.pathname === '/ustozlar'
  const extra = extraSections.find((section) => section.path === location.pathname)
  const home = !isNews && !isTeachers && !extra
  const news = activeData?.news ?? [], teachers = activeData?.teachers ?? []
  const primarySchoolId = schools[0]?.id ?? ''
  const urlSchoolParam = !isLockedToOwnSchool && activeSchoolId && activeSchoolId !== primarySchoolId ? activeSchoolId : ''
  const withSchool = (path: string) => publicPathWithSchool(path, urlSchoolParam)



  useEffect(() => {
    setMenu(false); setSearch(''); setSubjectFilter('')
    if (location.hash) { const timer = setTimeout(() => document.getElementById(location.hash.slice(1))?.scrollIntoView(), 100); return () => clearTimeout(timer) }
    window.scrollTo(0, 0)
  }, [location.pathname, location.hash])
  useEffect(() => {
    document.title = `${id ? (article.data?.post.title ?? tr('Yangilik')) : isNews ? tr('Yangiliklar') : isTeachers ? tr('Ustozlar') : extra ? extra.label : school.name} — INTILSCHOOL`
  }, [language, school.name, isNews, isTeachers, extra, id, article.data?.post.title])
  const needle = search.toLocaleLowerCase().trim()
  const visibleNews = news.filter((n) => `${n.title} ${n.excerpt}`.toLocaleLowerCase().includes(needle))
  const teacherSubjectNames = useMemo(
    () => [...new Set(teachers.flatMap((teacher) => teacher.subjects))].sort((a, b) => a.localeCompare(b)),
    [teachers],
  )
  const visibleTeachers = teachers.filter((t) => {
    if (subjectFilter && !t.subjects.includes(subjectFilter)) return false
    return `${t.name} ${t.subjects.map((s) => `${s} ${tr(s)}`).join(' ')}`.toLocaleLowerCase().includes(needle)
  })
  const login = user ? '/dashboard' : '/login'
  const loginLabel = user ? tr('Shaxsiy kabinet') : tr('Tizimga kirish')
  const pageTitle = isNews ? tr('Yangiliklar') : isTeachers ? tr('Ustozlar') : extra?.label ?? ''
  const navLink = (active: boolean) => `relative whitespace-nowrap px-2.5 py-2 text-sm font-semibold transition-colors hover:text-primary lg:px-3 ${active ? 'text-primary lg:after:absolute lg:after:inset-x-3 lg:after:-bottom-[1.05rem] lg:after:h-0.5 lg:after:bg-primary' : 'text-foreground'}`

  return (
    <div className="flex min-h-svh flex-col bg-background text-foreground">
      <a href="#guest-main" className="skip-link">{tr('Asosiy mazmunga o‘tish')}</a>
      <div className="gov-stripe" aria-hidden="true" />
      <GovUtilityBar />

      <header className="sticky top-0 z-40 border-b border-border bg-card">
        <div className="relative mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to={withSchool('/')} aria-label="INTILSCHOOL" className="min-w-0 shrink-0 transition-opacity hover:opacity-90">
            <span className="sm:hidden"><BrandMark compact /></span>
            <span className="hidden sm:block"><BrandMark /></span>
          </Link>
          <nav id="school-navigation" onClick={(event) => { if ((event.target as HTMLElement).closest('a')) setMenu(false) }} className={`${menu ? 'absolute inset-x-0 top-full flex flex-col border-b border-border bg-card p-3 shadow-xl' : 'hidden'} lg:static lg:flex lg:flex-row lg:items-center lg:gap-0.5 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none`} aria-label={tr('Asosiy menyu')}>
            <Link to={withSchool('/')} aria-current={home ? 'page' : undefined} className={navLink(home)}>{tr('Bosh sahifa')}</Link>
            <Link to={withSchool('/yangiliklar')} aria-current={isNews ? 'page' : undefined} className={navLink(isNews)}>{tr('Yangiliklar')}</Link>
            <Link to={withSchool('/ustozlar')} aria-current={isTeachers ? 'page' : undefined} className={navLink(isTeachers)}>{tr('Ustozlar')}</Link>
            {extraSections.map((section) => (
              <Link key={section.path} to={withSchool(section.path)} aria-current={extra === section ? 'page' : undefined} className={navLink(extra === section)}>{section.label}</Link>
            ))}
            <Link to={withSchool('/#contact')} className={navLink(false)}>{tr('Bog‘lanish')}</Link>
          </nav>
          <div className="flex shrink-0 items-center gap-2">
            <Button asChild className="rounded-md"><Link to={login}><LogIn className="size-4" />{loginLabel}</Link></Button>
            <Button variant="ghost" size="icon" ref={menuToggle} aria-controls="school-navigation" className="lg:hidden" aria-expanded={menu} aria-label={menu ? tr('Menyuni yopish') : tr('Menyuni ochish')} onClick={() => setMenu(!menu)}>{menu ? <X /> : <Menu />}</Button>
          </div>
        </div>
      </header>

      <main id="guest-main" className="flex-1">
        {home ? (
          <>
            <section className="border-b border-border bg-card">
              <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 py-10 sm:px-6 lg:grid-cols-[3fr_2fr] lg:gap-16 lg:py-14">
                <div className="min-w-0">
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    {school.academicYear && (
                      <span className="inline-flex items-center rounded-md border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary">
                        {tr('{academicYear} o‘quv yili', { academicYear: school.academicYear })}
                      </span>
                    )}
                    {school.region && (
                      <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                        <MapPin className="size-3" aria-hidden="true" />
                        {tr(school.region)}
                      </span>
                    )}
                  </div>
                  <h1 className="school-name">{school.name}</h1>
                  {school.tagline && <p className="mt-3 text-sm font-semibold text-primary">{tr(school.tagline)}</p>}
                  {school.introduction && <p className="mt-4 max-w-xl text-base leading-7 text-muted-foreground">{tr(school.introduction)}</p>}
                  {news[0] && (
                    <div className="mt-6 max-w-xl rounded-lg border border-border bg-muted/40 p-4">
                      <p className="text-xs text-muted-foreground">{categories[news[0].category]?.label ?? tr('Yangilik')} · {date(news[0].publishedAt)}</p>
                      <Link to={withSchool(`/yangiliklar/${news[0].id}`)} className="mt-1 block text-lg font-semibold leading-snug hover:text-primary hover:underline">{news[0].title}</Link>
                    </div>
                  )}
                  <Link className="mt-6 inline-flex min-h-10 items-center gap-2 font-semibold text-primary underline underline-offset-4" to={withSchool('/#about')}>{tr('Maktab haqida')}<ChevronRight className="size-4" aria-hidden="true" /></Link>
                </div>
                <nav aria-label={tr('Tezkor xizmatlar')} className="border-t-2 border-primary">
                  {quickLinks.map((item) => (
                    <Link key={item.to} to={withSchool(item.to)} className="group flex items-center gap-4 border-b border-border py-3 hover:text-primary">
                      <item.icon className="size-5 shrink-0 text-primary" aria-hidden="true" />
                      <span className="min-w-0 flex-1"><strong className="block text-sm">{item.label}</strong><span className="text-xs text-muted-foreground">{item.text}</span></span>
                      <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                    </Link>
                  ))}
                </nav>
              </div>
            </section>

            {stats && <SchoolStatsBar stats={stats} />}

            {news.length > 0 && (
              <div className="border-y border-border bg-muted/40">
                <Section id="news" title={tr('So‘nggi yangiliklar')} link={withSchool('/yangiliklar')} linkLabel={tr('Barcha yangiliklar')}>
                  <NewsGrid news={news.slice(0, 3)} linkPrefix={urlSchoolParam} loading={query.isPending} error={query.isError} retry={() => void query.refetch()} />
                </Section>
              </div>
            )}

            <Section id="about" title={tr('Maktab haqida')}>
              <div className="grid items-start gap-8 lg:grid-cols-[1.4fr_1fr]">
                <div className="space-y-6">
                  {school.heroImage && <img src={school.heroImage} loading="lazy" alt={school.name} className="max-h-80 w-full rounded-md border border-border object-cover" />}
                  <p className="max-w-prose whitespace-pre-line text-base leading-8">{tr(school.about)}</p>
                  {bellSchedule && <BellScheduleCard bellSchedule={bellSchedule} />}
                  {subjects.length > 0 && <SubjectsOverview subjects={subjects} />}
                </div>
                <div className="space-y-6">
                  <ContactCard school={school} />
                  {leadership.length > 0 && <LeadershipCard leadership={leadership} />}
                </div>
              </div>
            </Section>

            <Section id="league" title={tr('Student Growth League')} link={withSchool('/reyting')} linkLabel={tr('To‘liq reyting')}>
              <Suspense fallback={<State title={tr('Yuklanmoqda…')} />}><LeaguePreview schoolId={urlSchoolParam} /></Suspense>
            </Section>

            <div className="border-t border-border bg-muted/40">
              <Section id="teachers" title={tr('Ustozlar')} link={withSchool('/ustozlar')} linkLabel={tr('Barcha ustozlar')}>
                <TeacherGrid teachers={teachers.slice(0, 6)} loading={query.isPending} error={query.isError} retry={() => void query.refetch()} />
              </Section>
            </div>
          </>
        ) : (
          <>
            <div className="border-b border-border bg-card">
              <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
                <nav aria-label={tr('Sahifa yo‘li')} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Link to={withSchool('/')} className="hover:text-primary hover:underline">{tr('Bosh sahifa')}</Link>
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                  {id ? <><Link to={withSchool('/yangiliklar')} className="hover:text-primary hover:underline">{tr('Yangiliklar')}</Link><ChevronRight className="size-3.5" aria-hidden="true" /><span className="truncate text-foreground">{article.data?.post.title ?? tr('Yangilik')}</span></> : <span className="text-foreground">{pageTitle}</span>}
                </nav>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  {!id && <h1 className="text-2xl font-bold tracking-[-0.01em] text-foreground sm:text-3xl">{pageTitle}</h1>}
                  <span className="text-xs font-semibold text-primary">{school.name}</span>
                </div>
              </div>
            </div>
            {extra ? (
              <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6"><Suspense fallback={<State title={tr('Yuklanmoqda…')} />}><extra.Component schoolId={urlSchoolParam} /></Suspense></div>
            ) : id ? (
              <article className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
                {article.isPending ? <State title={tr('Yuklanmoqda…')} /> : article.isError ? (
                  <State title={article.error.message === 'NOT_FOUND' ? tr('Yangilik topilmadi.') : tr('Ma’lumotlar yuklanmadi.')} retry={article.error.message === 'NOT_FOUND' ? undefined : () => void article.refetch()} />
                ) : article.data && (
                  <>
                    <div className="flex items-center gap-2">
                      <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold shadow-sm ${(categories[article.data.post.category] ?? { badge: 'bg-primary/10 text-primary border-primary/20' }).badge}`}>
                        {categories[article.data.post.category]?.label ?? tr('Yangilik')}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">· {date(article.data.post.publishedAt)}</span>
                    </div>
                    <h1 className="mt-3 text-2xl font-bold leading-snug text-foreground sm:text-3xl">{article.data.post.title}</h1>
                    {article.data.post.excerpt && <p className="mt-3 text-base leading-7 text-muted-foreground">{article.data.post.excerpt}</p>}
                    {article.data.post.image && <img className="mt-6 max-h-[30rem] w-full rounded-2xl border border-border/80 object-cover shadow-sm" src={article.data.post.image} alt="" />}
                    <div className="mt-6 whitespace-pre-wrap break-words text-base leading-8 text-foreground">{article.data.post.content}</div>
                    <Link to={withSchool('/yangiliklar')} className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-primary transition-colors hover:underline"><ArrowLeft className="size-4" aria-hidden="true" />{tr('Yangiliklarga qaytish')}</Link>
                  </>
                )}
              </article>
            ) : (
              <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
                <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                  <label className="relative block w-full max-w-md">
                    <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isTeachers ? tr('Ustoz yoki fan bo‘yicha qidirish') : tr('Yangiliklarni qidirish')} aria-label={tr('Qidirish')}
                      className="h-10 w-full rounded-md border border-input bg-card pl-9 pr-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring dark:bg-field" />
                  </label>
                  {isTeachers && teachers.length > 0 && (
                    <span className="text-xs font-semibold text-muted-foreground">
                      {tr('{count} nafar ustoz', { count: visibleTeachers.length })}
                    </span>
                  )}
                </div>
                {isTeachers && teacherSubjectNames.length > 1 && (
                  <div className="mb-6 flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setSubjectFilter('')}
                      className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                        subjectFilter === '' ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {tr('Barchasi')}
                    </button>
                    {teacherSubjectNames.map((subj) => (
                      <button
                        key={subj}
                        type="button"
                        onClick={() => setSubjectFilter(subj === subjectFilter ? '' : subj)}
                        className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                          subjectFilter === subj ? 'bg-primary text-primary-foreground' : 'border border-border bg-card text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {tr(subj)}
                      </button>
                    ))}
                  </div>
                )}
                {isTeachers
                  ? <TeacherGrid teachers={visibleTeachers} loading={query.isPending} error={query.isError} retry={() => void query.refetch()} search={Boolean(needle || subjectFilter)} />
                  : <NewsGrid news={visibleNews} linkPrefix={urlSchoolParam} loading={query.isPending} error={query.isError} retry={() => void query.refetch()} search={Boolean(needle)} />}
              </div>
            )}
          </>
        )}
      </main>

      <footer id="contact" className="scroll-mt-20 border-t border-border bg-gov-navy text-gov-navy-foreground">
        <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.3fr_1fr_1fr]">
          <div>
            <BrandMark inverted />
            <p className="mt-4 text-sm font-semibold text-white">{school.name}</p>
            {school.address && <p className="mt-1 text-sm">{school.address}</p>}
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-white">{tr('Bo‘limlar')}</p>
            <ul className="mt-3 space-y-2 text-sm">
              {quickLinks.map((item) => <li key={item.to}><Link to={withSchool(item.to)} className="hover:text-white hover:underline">{item.label}</Link></li>)}
            </ul>
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.08em] text-white">{tr('Bog‘lanish')}</p>
            <ul className="mt-3 space-y-2 text-sm">
              {school.directorName && <li className="inline-flex items-center gap-2"><UserCheck className="size-4" aria-hidden="true" />{tr('Direktor:')} {school.directorName}</li>}
              {school.phone && <li><a href={`tel:${school.phone.replace(/[^+\d]/g, '')}`} className="inline-flex items-center gap-2 hover:text-white"><Phone className="size-4" aria-hidden="true" />{school.phone}</a></li>}
              {school.email && <li><a href={`mailto:${school.email}`} className="inline-flex items-center gap-2 break-all hover:text-white"><Mail className="size-4" aria-hidden="true" />{school.email}</a></li>}
              {school.officeHours && <li className="inline-flex items-center gap-2"><Clock className="size-4" aria-hidden="true" />{tr(school.officeHours)}</li>}
              <li><Link to={login} className="inline-flex items-center gap-2 font-semibold text-white hover:underline"><LogIn className="size-4" aria-hidden="true" />{loginLabel}</Link></li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <p className="mx-auto max-w-7xl px-4 py-4 text-xs sm:px-6">© {new Date().getFullYear()} {school.name} · INTILSCHOOL</p>
        </div>
      </footer>
    </div>
  )
}

function SchoolStatsBar({ stats }: { stats: PublicSchoolStats }) {
  const items = [
    { icon: Layers, label: tr('Faol sinflar'), value: stats.classesCount },
    { icon: UsersRound, label: tr('O‘quvchilar'), value: stats.studentsCount },
    { icon: GraduationCap, label: tr('Ustozlar'), value: stats.teachersCount },
    { icon: BookOpen, label: tr('Fanlar'), value: stats.subjectsCount },
    { icon: CalendarDays, label: tr('Haftalik darslar'), value: stats.weeklyLessonsCount },
    ...(stats.clubsCount > 0 ? [{ icon: CalendarClock, label: tr('To‘garaklar'), value: stats.clubsCount }] : []),
  ]
  return (
    <section className="border-b border-border bg-muted/30" aria-label={tr('Maktab ko‘rsatkichlari')}>
      <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3 px-4 py-6 sm:grid-cols-3 sm:px-6 lg:grid-cols-6">
        {items.map((item) => (
          <div key={item.label} className={`${card} p-4`}>
            <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
              <item.icon className="size-4 text-primary" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">{item.value}</p>
          </div>
        ))}
      </div>
    </section>
  )
}

function BellScheduleCard({ bellSchedule }: { bellSchedule: PublicBellSchedule }) {
  return (
    <div className={`${card} p-5`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
        <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
          <Clock className="size-4 text-primary" aria-hidden="true" />
          {tr('Dars va qo‘ng‘iroqlar tartibi')}
        </h3>
        <span className="rounded bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
          {bellSchedule.saturdayLessonsEnabled ? tr('Dushanba – Shanba') : tr('Dushanba – Juma')}
        </span>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {bellSchedule.shifts.map((shift) => (
          <div key={shift.shiftNumber} className="rounded-md border border-border/80 bg-muted/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground">
                {bellSchedule.shifts.length > 1 ? tr('{shift}-smena', { shift: shift.shiftNumber }) : tr('O‘quv smenasi')}
              </span>
              <span className="font-mono text-xs font-bold text-primary">{shift.startTime}–{shift.endTime}</span>
            </div>
            {shift.grades.length > 0 && (
              <p className="mt-1 text-xs text-muted-foreground">
                {tr('{grades}-sinflar · {count} soatgacha', { grades: shift.grades.join(', '), count: shift.lessonCount })}
              </p>
            )}
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {bellSchedule.bigBreakEnabled
          ? tr('Dars davomiyligi {duration} daqiqa · Katta tanaffus {after}-soatdan keyin ({breakMinutes} daqiqa)', {
              duration: bellSchedule.lessonDurationMinutes,
              after: bellSchedule.bigBreakAfter,
              breakMinutes: bellSchedule.bigBreakMinutes,
            })
          : tr('Dars davomiyligi {duration} daqiqa · Tanaffus 5 daqiqa (katta tanaffus yo‘q)', {
              duration: bellSchedule.lessonDurationMinutes,
            })}
      </p>
    </div>
  )
}

function SubjectsOverview({ subjects }: { subjects: PublicSubjectInfo[] }) {
  return (
    <div className={`${card} p-5`}>
      <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
        <BookOpen className="size-4 text-primary" aria-hidden="true" />
        {tr('O‘qitiladigan fanlar')} ({subjects.length})
      </h3>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {subjects.map((subj) => (
          <span key={subj.name} className="rounded-md border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-foreground">
            {tr(subj.name)}
          </span>
        ))}
      </div>
    </div>
  )
}

function LeadershipCard({ leadership }: { leadership: PublicLeader[] }) {
  return (
    <aside className={`${card} p-6`} aria-labelledby="leadership-title">
      <div className="flex items-center justify-between border-b border-border/60 pb-3">
        <p id="leadership-title" className="text-base font-bold text-foreground">{tr('Maktab ma’muriyati')}</p>
        <span className="text-xs font-semibold text-primary">{tr('{count} nafar', { count: leadership.length })}</span>
      </div>
      <ul className="mt-4 space-y-3">
        {leadership.map((person) => (
          <li key={`${person.name}-${person.position}`} className="flex items-start gap-3">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs font-bold text-primary" aria-hidden="true">
              {person.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('')}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{person.name}</p>
              <p className="text-xs text-muted-foreground">{tr(person.position)}</p>
            </div>
          </li>
        ))}
      </ul>
    </aside>
  )
}

function Section({ id, title, link, linkLabel, children }: { id: string; title: string; link?: string; linkLabel?: string; children: ReactNode }) {
  return (
    <section id={id} className="mx-auto max-w-7xl scroll-mt-20 px-4 py-10 sm:px-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <h2 className="school-section-title">{title}</h2>
        {link && <Link to={link} className="inline-flex items-center gap-1 text-sm font-semibold text-primary hover:underline">{linkLabel}<ChevronRight className="size-4" aria-hidden="true" /></Link>}
      </div>
      {children}
    </section>
  )
}

function ContactCard({ school }: { school: { name: string; directorName?: string; address: string; phone: string; email: string; officeHours: string } }) {
  const rows = [
    school.directorName && { icon: UserCheck, label: tr('Direktor'), value: school.directorName },
    school.address && { icon: MapPin, label: tr('Manzil'), value: school.address, href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${school.address} ${school.name}`)}`, external: true },
    school.phone && { icon: Phone, label: tr('Telefon'), value: school.phone, href: `tel:${school.phone.replace(/[^+\d]/g, '')}` },
    school.email && { icon: Mail, label: tr('Email'), value: school.email, href: `mailto:${school.email}` },
    school.officeHours && { icon: Clock, label: tr('Qabul vaqti'), value: tr(school.officeHours) },
  ].filter(Boolean) as { icon: typeof MapPin; label: string; value: string; href?: string; external?: boolean }[]
  return (
    <aside className={`${card} p-6`} aria-labelledby="contact-title">
      <div className="flex items-center justify-between border-b border-border/60 pb-3">
        <p id="contact-title" className="text-base font-bold text-foreground">{tr('Aloqa ma’lumotlari')}</p>
        <span className="text-xs font-semibold text-primary">{school.name}</span>
      </div>
      {rows.length ? (
        <dl className="mt-4 space-y-4">
          {rows.map((row) => (
            <div key={row.label} className="flex items-start gap-3.5">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                <row.icon className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <dt className="text-xs font-medium text-muted-foreground">{row.label}</dt>
                <dd className="mt-0.5 break-words text-sm font-semibold text-foreground">
                  {row.href ? <a href={row.href} {...(row.external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className="transition-colors hover:text-primary hover:underline">{row.value}</a> : row.value}
                </dd>
              </div>
            </div>
          ))}
        </dl>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">{tr('Qabul va ta’lim bo‘yicha savollaringiz bilan maktab ma’muriyatiga murojaat qiling.')}</p>
      )}
    </aside>
  )
}

function State({ title, description, retry }: { title: string; description?: string; retry?: () => void }) {
  return (
    <div className={`${card} px-6 py-10 text-center`} role="status">
      <p className="font-semibold text-foreground">{title}</p>
      {description && <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{description}</p>}
      {retry && <Button variant="outline" className="mt-4" onClick={retry}>{tr('Qayta urinish')}</Button>}
    </div>
  )
}

function NewsGrid({ news, linkPrefix = '', loading, error, retry, search }: { news: PublicNews[]; linkPrefix?: string; loading: boolean; error: boolean; retry: () => void; search?: boolean }) {
  const categories = getCategories()
  if (loading) return <State title={tr('Yuklanmoqda…')} />
  if (error) return <State title={tr('Ma’lumotlar yuklanmadi.')} retry={retry} />
  if (!news.length) return <State title={search ? tr('Natija topilmadi.') : tr('Hozircha yangilik e’lon qilinmagan.')} description={search ? tr('Boshqa so‘z bilan qidirib ko‘ring.') : undefined} />
  return (
    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {news.map((post) => {
        const cat = categories[post.category] ?? { label: tr('Yangilik'), badge: 'bg-primary/10 text-primary border-primary/20' }
        return (
          <Link to={publicPathWithSchool(`/yangiliklar/${post.id}`, linkPrefix)} key={post.id} className={`${card} group flex flex-col overflow-hidden transition-all hover:border-primary/50`}>
            {post.image && <img src={post.image} loading="lazy" alt="" className="aspect-[16/9] w-full border-b border-border object-cover" />}
            <div className="flex flex-1 flex-col p-5">
              <p className="text-xs font-medium text-muted-foreground">{cat.label} · {date(post.publishedAt)}</p>
              <h3 className="mt-2 break-words text-base font-bold leading-snug text-foreground transition-colors group-hover:text-primary">{post.title}</h3>
              <p className="mt-2.5 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{post.excerpt}</p>
              <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-primary group-hover:underline">
                {tr('Batafsil o‘qish')} <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-1" />
              </span>
            </div>
          </Link>
        )
      })}
    </div>
  )
}

function TeacherGrid({ teachers, loading, error, retry, search }: { teachers: PublicTeacher[]; loading: boolean; error: boolean; retry: () => void; search?: boolean }) {
  if (loading) return <State title={tr('Yuklanmoqda…')} />
  if (error) return <State title={tr('Ma’lumotlar yuklanmadi.')} retry={retry} />
  if (!teachers.length) return <State title={search ? tr('Natija topilmadi.') : tr('Ustozlar haqidagi ma’lumotlar tez orada joylanadi.')} description={search ? tr('Boshqa so‘z bilan qidirib ko‘ring.') : undefined} />
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {teachers.map((teacher) => (
        <article key={teacher.id} className={`${card} flex gap-4 p-5`}>
          {teacher.photo
            ? <img src={teacher.photo} loading="lazy" alt={teacher.name} className="size-20 shrink-0 rounded-md border border-border object-cover object-[center_20%]" />
            : <span className="grid size-20 shrink-0 place-items-center rounded-md bg-muted text-xl font-semibold text-primary" aria-hidden="true">{teacher.name.split(/\s+/).slice(0, 2).map((word) => word[0]).join('')}</span>}
          <div className="min-w-0 flex-1">
            <h3 className="break-words font-bold leading-snug text-foreground">{teacher.name}</h3>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {teacher.subjects.length ? teacher.subjects.map((s) => (
                <span key={s} className="rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">{tr(s)}</span>
              )) : <span className="text-xs font-semibold text-primary">{tr('Ustoz')}</span>}
            </div>
            {teacher.biography && <p className="mt-2.5 line-clamp-3 whitespace-pre-line text-xs leading-relaxed text-muted-foreground">{teacher.biography}</p>}
          </div>
        </article>
      ))}
    </div>
  )
}
