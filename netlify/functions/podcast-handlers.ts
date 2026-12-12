import { assertLiveSession } from './server'
import { randomUUID } from "node:crypto"

import { z } from "zod"

import { audit, clientIp, db, failure, json, requireSession, verifyCsrf } from "./server"
import { deleteStoredImage, persistDataImage, publicMediaPath } from "./media-handlers"

const monthSchema = z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/)
const podcastSchema = z.object({
  monthKey: monthSchema,
  title: z.string().trim().min(1).max(250),
  summary: z.string().trim().max(4000).default(""),
  guestName: z.string().trim().max(250).default(""),
  // The column now carries CHECK (duration_minutes > 0); zero would be a 500.
  durationMinutes: z.coerce.number().int().min(1).max(1200).nullable().optional(),
  status: z.enum(["PLANNED", "RECORDED", "PUBLISHED"]),
  publishedUrl: z.string().trim().max(2000).refine(
    (value) => value === "" || /^https?:\/\/[^\s]+$/i.test(value),
    "Faqat http yoki https havola kiriting.",
  ).default(""),
  coverImage: z.string().trim().max(1_800_000).refine(
    (value) => value === ""
      || /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)
      || /^(?:\/api\/media\/)?media\/podcasts\/[0-9a-f-]+\.(?:jpg|png|webp)$/i.test(value),
    "Muqova rasmi formati noto‘g‘ri.",
  ).default(""),
  recordedAt: z.union([z.string().datetime().refine((value) => value <= new Date().toISOString(), 'Yozib olingan sana kelajakda bo‘lishi mumkin emas.'), z.null()]).optional(),
})

async function body(request: Request) {
  try { return await request.json() } catch { return null }
}

async function managerSession(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF"])
  if ("response" in auth) return auth
  if (!verifyCsrf(request, auth.session)) return { response: failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF") } as const
  return auth
}

function mapPodcast(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    monthKey: String(row.month_key),
    title: String(row.title),
    summary: String(row.summary ?? ""),
    guestName: String(row.guest_name ?? ""),
    durationMinutes: row.duration_minutes == null ? null : Number(row.duration_minutes),
    status: String(row.status),
    publishedUrl: row.published_url ? String(row.published_url) : "",
    coverImage: row.cover_image ? publicMediaPath(String(row.cover_image)) : null,
    recordedAt: row.recorded_at ?? null,
    createdByName: String(row.created_by_name),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listPodcasts(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const canManage = auth.session.user.role === "ADMIN" || auth.session.user.role === "STAFF"
  const rows = canManage ? await db()`
    SELECT p.*, u.full_name AS created_by_name
    FROM podcast_episodes p
    JOIN users u ON u.id = p.created_by
    ORDER BY p.month_key DESC, p.created_at DESC
    LIMIT 200
  ` : await db()`
    SELECT p.*, u.full_name AS created_by_name
    FROM podcast_episodes p
    JOIN users u ON u.id = p.created_by
    WHERE p.status = 'PUBLISHED'
    ORDER BY p.month_key DESC, p.created_at DESC
    LIMIT 200
  `
  return json({ podcasts: rows.map(mapPodcast) })
}

export async function createPodcast(request: Request, context: unknown) {
  const auth = await managerSession(request)
  if ("response" in auth) return auth.response
  const parsed = podcastSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Podcast ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  if (parsed.data.status === "PUBLISHED" && !parsed.data.publishedUrl) return failure(400, "E’lon qilingan podcast uchun havola majburiy.", "PUBLISHED_URL_REQUIRED")
  const id = randomUUID()
  const coverImage = await persistDataImage(parsed.data.coverImage, "podcasts", id)
  try {
    await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`
      INSERT INTO podcast_episodes (
        id, month_key, title, summary, guest_name, duration_minutes, status,
        published_url, cover_image, recorded_at, created_by
      ) VALUES (
        ${id}, ${parsed.data.monthKey}, ${parsed.data.title}, ${parsed.data.summary}, ${parsed.data.guestName},
        ${parsed.data.durationMinutes ?? null}, ${parsed.data.status}, ${parsed.data.publishedUrl || null},
        ${coverImage || null}, ${parsed.data.recordedAt || null}, ${auth.session.user.id}
      )
    `
    if (result.count) await audit({ actorId: auth.session.user.id, action: "PODCAST_CREATED", targetType: "PODCAST", targetId: id, ipAddress: clientIp(request, context) }, tx)
    return result
  })
  } catch (error) {
    if (coverImage) await deleteStoredImage(coverImage)
    console.error("Failed to insert podcast episode:", error)
    return failure(500, "Podcastni bazaga yozishda xatolik yuz berdi.", "DB_ERROR")
  }
  
  return json({ id }, { status: 201 })
}

export async function updatePodcast(request: Request, context: unknown, podcastId: string) {
  const auth = await managerSession(request)
  if ("response" in auth) return auth.response
  const parsed = podcastSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Podcast ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  if (parsed.data.status === "PUBLISHED" && !parsed.data.publishedUrl) return failure(400, "E’lon qilingan podcast uchun havola majburiy.", "PUBLISHED_URL_REQUIRED")
  const [existing] = await db()`SELECT cover_image FROM podcast_episodes WHERE id = ${podcastId} LIMIT 1`
  if (!existing) return failure(404, "Podcast topilmadi.", "NOT_FOUND")
  const oldCoverImage = existing.cover_image ? String(existing.cover_image) : ""
  const coverImage = await persistDataImage(parsed.data.coverImage, "podcasts", podcastId)
  try {
    const rows = await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`
      UPDATE podcast_episodes SET
        month_key = ${parsed.data.monthKey}, title = ${parsed.data.title}, summary = ${parsed.data.summary},
        guest_name = ${parsed.data.guestName}, duration_minutes = ${parsed.data.durationMinutes ?? null},
        status = ${parsed.data.status}, published_url = ${parsed.data.publishedUrl || null},
        cover_image = ${coverImage || null},
        recorded_at = ${parsed.data.recordedAt || null}, updated_at = NOW()
      WHERE id = ${podcastId}
      RETURNING id
    `
    if (result.count) await audit({ actorId: auth.session.user.id, action: "PODCAST_UPDATED", targetType: "PODCAST", targetId: podcastId, ipAddress: clientIp(request, context) }, tx)
    return result
  })
    if (rows.length === 0) {
      if (coverImage && coverImage !== oldCoverImage) await deleteStoredImage(coverImage)
      return failure(404, "Podcast topilmadi.", "NOT_FOUND")
    }
  } catch (error) {
    if (coverImage && coverImage !== oldCoverImage) await deleteStoredImage(coverImage)
    console.error("Failed to update podcast episode:", error)
    return failure(500, "Podcastni yangilashda xatolik yuz berdi.", "DB_ERROR")
  }
  if (oldCoverImage && oldCoverImage !== coverImage) await deleteStoredImage(oldCoverImage)
  
  return json({ message: "Podcast yangilandi." })
}

export async function deletePodcast(request: Request, context: unknown, podcastId: string) {
  const auth = await managerSession(request)
  if ("response" in auth) return auth.response
  const [existing] = await db()`SELECT cover_image FROM podcast_episodes WHERE id = ${podcastId} LIMIT 1`
  if (!existing) return failure(404, "Podcast topilmadi.", "NOT_FOUND")
  const oldCoverImage = existing.cover_image ? String(existing.cover_image) : ""

  await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`DELETE FROM podcast_episodes WHERE id = ${podcastId}`
    if (result.count) await audit({ actorId: auth.session.user.id, action: "PODCAST_DELETED", targetType: "PODCAST", targetId: podcastId, ipAddress: clientIp(request, context) }, tx)
    return result
  })
  if (oldCoverImage) await deleteStoredImage(oldCoverImage)
  
  return json({ message: "Podcast o‘chirildi." })
}
