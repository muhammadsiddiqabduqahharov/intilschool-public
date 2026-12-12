import { Link } from 'react-router-dom'
import { ChevronRight, Crown, Trophy } from 'lucide-react'
import { tr } from '../../../shared/text'
import { card, Message, monthName, publicPathWithSchool, useLeague } from './public-shared'

/** Home page teaser: the strongest pupils and classes of the latest month with results. */
export function LeaguePreview({ schoolId = '' }: { schoolId?: string }) {
  const query = useLeague(schoolId, '')
  const data = query.data
  const pupils = (data?.monthly ?? []).slice(0, 5)
  const classes = (data?.classes ?? []).slice(0, 3)

  if (query.isPending) return <Message title={tr('Yuklanmoqda…')} />
  if (!pupils.length) return <Message title={tr('Bu davr uchun hali natija yo‘q.')} subtitle={tr('O‘quvchilar faolligi va yutuqlari kiritilgach reyting jadvali shu yerda shakllanadi.')} />

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Trophy className="size-4 text-amber-500" aria-hidden="true" />
              {tr('Peshqadam o‘quvchilar')} · {data ? monthName(data.month) : ''}
            </h3>
            <span className="text-xs font-medium text-muted-foreground">{tr('Top 5')}</span>
          </div>
          <ol className={`${card} divide-y divide-border/60 overflow-hidden`}>
            {pupils.map((pupil) => (
              <li key={`${pupil.rank}-${pupil.name}-${pupil.className}`} className="flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-surface-hover">
                <span className={`grid size-8 shrink-0 place-items-center rounded-lg text-xs font-bold tabular-nums ${
                  pupil.rank === 1 ? 'bg-amber-500 text-white shadow-sm' :
                  pupil.rank === 2 ? 'bg-slate-400 text-white' :
                  pupil.rank === 3 ? 'bg-amber-700 text-white' : 'bg-muted text-muted-foreground'
                }`}>
                  {pupil.rank === 1 ? '🥇' : pupil.rank === 2 ? '🥈' : pupil.rank === 3 ? '🥉' : pupil.rank}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-foreground">{pupil.name}</span>
                  <span className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="rounded bg-muted px-1.5 py-0.5 font-medium">{pupil.className}</span>
                    {pupil.teacherChoices > 0 && <span className="text-primary font-medium">★ {tr('Teacher’s Choice')}</span>}
                  </span>
                </span>
                <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-bold tabular-nums text-primary">{pupil.xp} XP</span>
              </li>
            ))}
          </ol>
        </section>

        <section>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
              <Crown className="size-4 text-amber-500" aria-hidden="true" />
              {tr('Eng kuchli sinflar')}
            </h3>
            <span className="text-xs font-medium text-muted-foreground">{tr('O‘rtacha XP bo‘yicha')}</span>
          </div>
          <ol className={`${card} divide-y divide-border/60 overflow-hidden`}>
            {classes.map((item, index) => (
              <li key={item.name} className="flex items-center gap-3.5 px-4 py-3.5 transition-colors hover:bg-surface-hover">
                <span className={`grid size-7 shrink-0 place-items-center rounded-md text-xs font-bold tabular-nums ${
                  index === 0 ? 'bg-amber-500 text-white' : 'bg-secondary text-muted-foreground'
                }`}>
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <span className="block font-semibold text-foreground">{item.name}</span>
                  <span className="text-xs text-muted-foreground">{tr("{pupils} nafar o‘quvchi · {xp} XP jami", { pupils: item.pupils, xp: item.xp })}</span>
                </div>
                <span className="shrink-0 rounded-md bg-muted px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground">
                  {tr('{value} XP', { value: item.average })}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className="flex justify-end">
        <Link to={publicPathWithSchool('/reyting', schoolId)} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary transition-colors hover:underline">
          {tr('To‘liq maktab reytingi va sinflar jadvalini ko‘rish')} <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
      </div>
    </div>
  )
}

/** Full Standings section for guests and visitors */
