import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { invalidateCache } from './response-cache'
import { audit, clientIp, db, failure, json, requireSession, verifyCsrf, assertLiveSession } from './server'
import { schoolDate } from '../../shared/school-date'
import { boundedBody, dateInput } from './operations-common'

const vacationSchema = z.object({
  title: z.string().trim().min(2).max(160),
  startDate: dateInput,
  endDate: dateInput,
  isActive: z.boolean().default(true),
  description: z.string().trim().max(1000).default(''),
}).refine(data => data.endDate >= data.startDate, {
  message: 'Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas.',
  path: ['endDate'],
})

const vacationUpdateSchema = z.object({
  title: z.string().trim().min(2).max(160).optional(),
  startDate: dateInput.optional(),
  endDate: dateInput.optional(),
  isActive: z.boolean().optional(),
  description: z.string().trim().max(1000).optional(),
})

export async function activeVacationForDate(dateStr: string) {
  const sql = db()
  try {
    const [row] = await sql`SELECT id, title, start_date::text AS "startDate", end_date::text AS "endDate", description
      FROM school_vacations
      WHERE is_active AND start_date <= ${dateStr}::date AND end_date >= ${dateStr}::date
      LIMIT 1`
    return row ? {
      id: String(row.id),
      title: String(row.title),
      startDate: String(row.startDate),
      endDate: String(row.endDate),
      description: String(row.description ?? ''),
    } : null
  } catch {
    // If table does not exist yet before migration
    return null
  }
}

export async function listVacations(request: Request) {
  const auth = await requireSession(request)
  if ('response' in auth) return auth.response

  const sql = db()
  const today = schoolDate()

  let rows: Record<string, unknown>[] = []
  try {
    rows = await sql`SELECT v.id, v.title, v.start_date::text AS "startDate", v.end_date::text AS "endDate",
      v.is_active AS "isActive", v.description, v.created_at AS "createdAt", v.updated_at AS "updatedAt",
      u.full_name AS "creatorName"
      FROM school_vacations v
      LEFT JOIN users u ON u.id = v.created_by
      ORDER BY v.start_date DESC, v.created_at DESC`
  } catch {
    return json({ vacations: [], currentVacation: null })
  }

  const vacations = rows.map(r => {
    const start = String(r.startDate)
    const end = String(r.endDate)
    const isActive = Boolean(r.isActive)
    const isCurrent = isActive && start <= today && end >= today
    const isUpcoming = isActive && start > today

    return {
      id: String(r.id),
      title: String(r.title),
      startDate: start,
      endDate: end,
      isActive,
      description: String(r.description ?? ''),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      creatorName: r.creatorName ? String(r.creatorName) : null,
      status: isCurrent ? 'CURRENT' : isUpcoming ? 'UPCOMING' : 'PAST',
      statusLabel: isCurrent ? 'Davom etmoqda' : isUpcoming ? 'Yaqinlashmoqda' : 'Yakunlangan',
    }
  })

  const currentVacation = vacations.find(v => v.status === 'CURRENT') ?? null

  return json({ vacations, currentVacation })
}

export async function createVacation(request: Request, context: unknown) {
  const auth = await requireSession(request, ['ADMIN', 'STAFF'])
  if ('response' in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) return failure(403, 'Xavfsizlik tekshiruvi muvaffaqiyatsiz.', 'INVALID_CSRF')

  const parsed = vacationSchema.safeParse(await boundedBody(request, 10000))
  if (!parsed.success) {
    const msg = parsed.error.issues[0]?.message ?? 'Ta’til ma’lumotlarini tekshiring.'
    return failure(400, msg, 'VALIDATION_ERROR')
  }

  const data = parsed.data
  const id = randomUUID()

  return await db().begin(async tx => {
    await assertLiveSession(tx, auth.session, ['ADMIN', 'STAFF'])
    await tx`INSERT INTO school_vacations (id, title, start_date, end_date, is_active, description, created_by)
      VALUES (${id}, ${data.title}, ${data.startDate}, ${data.endDate}, ${data.isActive}, ${data.description}, ${auth.session.user.id})`

    await audit({
      actorId: auth.session.user.id,
      action: 'VACATION_CREATED',
      targetType: 'VACATION',
      targetId: id,
      ipAddress: clientIp(request, context),
      metadata: { title: data.title, startDate: data.startDate, endDate: data.endDate, isActive: data.isActive }
    }, tx)

    invalidateCache('public-timetable')
    return json({ message: 'Ta’til muvaffaqiyatli qo‘shildi.', id })
  })
}

export async function updateVacation(request: Request, context: unknown, id: string) {
  const auth = await requireSession(request, ['ADMIN', 'STAFF'])
  if ('response' in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) return failure(403, 'Xavfsizlik tekshiruvi muvaffaqiyatsiz.', 'INVALID_CSRF')

  const parsed = vacationUpdateSchema.safeParse(await boundedBody(request, 10000))
  if (!parsed.success) return failure(400, 'Ta’til ma’lumotlarini tekshiring.', 'VALIDATION_ERROR')

  const data = parsed.data

  return await db().begin(async tx => {
    await assertLiveSession(tx, auth.session, ['ADMIN', 'STAFF'])
    const [existing] = await tx`SELECT id, title, start_date::text AS "startDate", end_date::text AS "endDate", is_active AS "isActive", description
      FROM school_vacations WHERE id = ${id} FOR UPDATE`
    if (!existing) return failure(404, 'Ta’til topilmadi.', 'NOT_FOUND')

    const newStart = data.startDate ?? String(existing.startDate)
    const newEnd = data.endDate ?? String(existing.endDate)
    if (newEnd < newStart) {
      return failure(400, 'Tugash sanasi boshlanish sanasidan oldin bo‘lishi mumkin emas.', 'INVALID_DATE_RANGE')
    }

    const newTitle = data.title ?? String(existing.title)
    const newActive = data.isActive ?? Boolean(existing.isActive)
    const newDesc = data.description ?? String(existing.description ?? '')

    await tx`UPDATE school_vacations
      SET title = ${newTitle}, start_date = ${newStart}, end_date = ${newEnd},
          is_active = ${newActive}, description = ${newDesc}, updated_at = NOW()
      WHERE id = ${id}`

    await audit({
      actorId: auth.session.user.id,
      action: 'VACATION_UPDATED',
      targetType: 'VACATION',
      targetId: id,
      ipAddress: clientIp(request, context),
      metadata: { changes: data }
    }, tx)

    invalidateCache('public-timetable')
    return json({ message: 'Ta’til ma’lumotlari yangilandi.' })
  })
}

export async function deleteVacation(request: Request, context: unknown, id: string) {
  const auth = await requireSession(request, ['ADMIN', 'STAFF'])
  if ('response' in auth) return auth.response
  if (!verifyCsrf(request, auth.session)) return failure(403, 'Xavfsizlik tekshiruvi muvaffaqiyatsiz.', 'INVALID_CSRF')

  return await db().begin(async tx => {
    await assertLiveSession(tx, auth.session, ['ADMIN', 'STAFF'])
    const [existing] = await tx`SELECT id, title FROM school_vacations WHERE id = ${id}`
    if (!existing) return failure(404, 'Ta’til topilmadi.', 'NOT_FOUND')

    await tx`DELETE FROM school_vacations WHERE id = ${id}`

    await audit({
      actorId: auth.session.user.id,
      action: 'VACATION_DELETED',
      targetType: 'VACATION',
      targetId: id,
      ipAddress: clientIp(request, context),
      metadata: { title: existing.title }
    }, tx)

    invalidateCache('public-timetable')
    return json({ message: 'Ta’til o‘chirildi.' })
  })
}
