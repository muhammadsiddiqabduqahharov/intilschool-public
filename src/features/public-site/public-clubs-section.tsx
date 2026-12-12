import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Clock, Search, UserRound } from 'lucide-react'
import { tr } from '../../../shared/text'
import { card, type Club, Message, readPublic, weekdayName } from './public-shared'

export function ClubsSection({ schoolId = '' }: { schoolId?: string }) {
  const query = useQuery({
    queryKey: ['public-clubs', schoolId || 'primary'],
    queryFn: () => readPublic<{ clubs: Club[] }>('/clubs', schoolId),
    staleTime: 60_000,
    retry: 1,
  })
  const [search, setSearch] = useState('')
  const needle = search.toLocaleLowerCase().trim()
  const clubs = (query.data?.clubs ?? []).filter((club) => `${club.name} ${club.teacher} ${club.classes} ${club.category}`.toLocaleLowerCase().includes(needle))
  const byDay = [1, 2, 3, 4, 5, 6].map((day) => [day, clubs.filter((club) => club.weekday === day)] as const).filter(([, list]) => list.length)
  if (query.isPending) return <Message title={tr('Yuklanmoqda…')} />
  if (query.isError) return <Message title={tr('Ma’lumotlar yuklanmadi.')} retry={() => void query.refetch()} />
  return (
    <div className="space-y-6">
      <label className="relative block max-w-md">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={tr('To‘garak, ustoz yoki sinf bo‘yicha qidirish')} aria-label={tr('Qidirish')}
          className="h-11 w-full rounded-xl border border-input bg-card pl-10 pr-4 text-sm text-foreground shadow-sm outline-none transition-colors focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-primary/20 dark:bg-field" />
      </label>
      {byDay.length ? byDay.map(([day, list]) => (
        <section key={day}>
          <h2 className="mb-3 text-lg font-bold text-foreground">{weekdayName(day)}</h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((club, index) => (
              <article key={`${club.name}-${club.start}-${index}`} className={`${card} p-5`}>
                <span className="inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                  <Clock className="size-3" aria-hidden="true" />{club.start}–{club.end}{club.room ? ` · ${club.room}` : ''}
                </span>
                <h3 className="mt-2 text-base font-bold text-foreground">{club.name}</h3>
                <p className="mt-2.5 flex items-center gap-1.5 text-sm text-muted-foreground"><UserRound className="size-4 text-primary" aria-hidden="true" />{club.teacher}</p>
                {club.classes && <p className="mt-1 text-xs text-muted-foreground">{tr('Sinflar: {value}', { value: club.classes })}</p>}
              </article>
            ))}
          </div>
        </section>
      )) : <Message title={needle ? tr('Natija topilmadi.') : tr('Hozircha faol to‘garak yo‘q.')} />}
    </div>
  )
}
