import { assertLiveSession } from './server'
import { randomUUID } from "node:crypto"

import { z } from "zod"

import { audit, clientIp, db, failure, json, requireSession, verifyCsrf } from "./server"
import { deleteStoredImage, persistDataImage, publicMediaPath } from "./media-handlers"
import { invalidateCache } from "./response-cache"

const newsSchema = z.object({
  title: z.string().trim().min(3).max(180),
  excerpt: z.string().trim().max(400).default(""),
  content: z.string().trim().min(10).max(20_000),
  category: z.enum(["NEWS", "ANNOUNCEMENT", "EVENT", "ACHIEVEMENT"]),
  audience: z.enum(["ALL", "STUDENTS", "TEACHERS", "STAFF"]),
  status: z.enum(["DRAFT", "PUBLISHED", "ARCHIVED"]),
  coverImageUrl: z.string().trim().max(1_800_000).refine(
    (value) => value === ""
      || /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)
      || /^(?:\/api\/media\/)?media\/news\/[0-9a-f-]+\.(?:jpg|png|webp)$/i.test(value),
    "Muqova rasmi formati noto‘g‘ri.",
  ).default(""),
  isPinned: z.boolean().default(false),
  isPublic: z.boolean().default(false),
  publishedAt: z.union([z.string().datetime(), z.literal(""), z.null()]).optional(),
})

async function body(request: Request) {
  try { return await request.json() } catch { return null }
}

async function adminSession(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF", "COORDINATOR"])
  if ("response" in auth) return auth
  if (!verifyCsrf(request, auth.session)) return { response: failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF") } as const
  return auth
}

function mapNews(row: Record<string, unknown>) {
  const storedCover = row.cover_image_url ? String(row.cover_image_url) : ""
  const localCover = /^data:image\/(?:jpeg|png|webp);base64,/i.test(storedCover) ? storedCover : publicMediaPath(storedCover)
  return {
    id: String(row.id),
    title: String(row.title),
    excerpt: String(row.excerpt ?? ""),
    content: String(row.content),
    category: String(row.category),
    audience: String(row.audience),
    status: String(row.status),
    coverImageUrl: localCover,
    isPinned: Boolean(row.is_pinned),
    isPublic: Boolean(row.is_public),
    publishedAt: row.published_at ?? null,
    authorName: String(row.author_name),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function publicationDate(status: z.infer<typeof newsSchema>["status"], value: string | null | undefined) {
  if (status !== "PUBLISHED") return null
  return value || new Date().toISOString()
}

export async function listNews(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const sql = db()
  const rows = auth.session.user.role === "ADMIN" || auth.session.user.role === "STAFF" || auth.session.user.role === "COORDINATOR" ? await sql`
    SELECT n.*, u.full_name AS author_name
    FROM news_posts n JOIN users u ON u.id = n.created_by
    ORDER BY n.is_pinned DESC, COALESCE(n.published_at, n.created_at) DESC
    LIMIT 300
  ` : await sql`
    SELECT n.*, u.full_name AS author_name
    FROM news_posts n JOIN users u ON u.id = n.created_by
    WHERE n.status = 'PUBLISHED' AND n.published_at <= NOW()
      AND (
        n.audience = 'ALL'
        OR (n.audience = 'STUDENTS' AND ${auth.session.user.role} = 'STUDENT')
        OR (n.audience = 'TEACHERS' AND ${auth.session.user.role} = 'TEACHER')
        OR (n.audience = 'STAFF' AND ${auth.session.user.role} IN ('ADMIN', 'STAFF'))
      )
    ORDER BY n.is_pinned DESC, n.published_at DESC
    LIMIT 200
  `
  return json({ posts: rows.map(mapNews) })
}

export async function createNews(request: Request, context: unknown) {
  const auth = await adminSession(request)
  if ("response" in auth) return auth.response
  const parsed = newsSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Yangilik ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const id = randomUUID()
  const publishedAt = publicationDate(parsed.data.status, parsed.data.publishedAt)
  const coverImageUrl = await persistDataImage(parsed.data.coverImageUrl, "news", id)
  try {
    await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`
      INSERT INTO news_posts (
        id, title, excerpt, content, category, audience, status, cover_image_url,
        is_pinned, is_public, published_at, created_by, updated_by
      ) VALUES (
        ${id}, ${parsed.data.title}, ${parsed.data.excerpt}, ${parsed.data.content}, ${parsed.data.category},
        ${parsed.data.audience}, ${parsed.data.status}, ${coverImageUrl || null},
        ${parsed.data.isPinned}, ${parsed.data.isPublic && parsed.data.audience === 'ALL'}, ${publishedAt}, ${auth.session.user.id}, ${auth.session.user.id}
      )
    `
    if (result.count) await audit({ actorId: auth.session.user.id, action: "NEWS_CREATED", targetType: "NEWS", targetId: id, ipAddress: clientIp(request, context), metadata: { status: parsed.data.status } }, tx)
    return result
  })
  } catch (error) {
    if (coverImageUrl) await deleteStoredImage(coverImageUrl)
    throw error
  }
  
  invalidateCache("public-site")
  return json({ id }, { status: 201 })
}

export async function updateNews(request: Request, context: unknown, newsId: string) {
  const auth = await adminSession(request)
  if ("response" in auth) return auth.response
  const parsed = newsSchema.safeParse(await body(request))
  if (!parsed.success) return failure(400, "Yangilik ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const [existing] = await db()`SELECT cover_image_url FROM news_posts WHERE id = ${newsId} LIMIT 1`
  if (!existing) return failure(404, "Yangilik topilmadi.", "NOT_FOUND")
  const oldCoverImageUrl = existing.cover_image_url ? String(existing.cover_image_url) : ""
  const publishedAt = publicationDate(parsed.data.status, parsed.data.publishedAt)
  const coverImageUrl = await persistDataImage(parsed.data.coverImageUrl, "news", newsId)
  try {
    const rows = await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`
      UPDATE news_posts SET
        title = ${parsed.data.title}, excerpt = ${parsed.data.excerpt}, content = ${parsed.data.content},
        category = ${parsed.data.category}, audience = ${parsed.data.audience}, status = ${parsed.data.status},
        cover_image_url = ${coverImageUrl || null}, is_pinned = ${parsed.data.isPinned}, is_public = ${parsed.data.isPublic && parsed.data.audience === 'ALL'},
        published_at = ${publishedAt}, updated_by = ${auth.session.user.id}, updated_at = NOW()
      WHERE id = ${newsId}
      RETURNING id
    `
    if (result.count) await audit({ actorId: auth.session.user.id, action: "NEWS_UPDATED", targetType: "NEWS", targetId: newsId, ipAddress: clientIp(request, context), metadata: { status: parsed.data.status } }, tx)
    return result
  })
    if (rows.length === 0) {
      if (coverImageUrl && coverImageUrl !== oldCoverImageUrl) await deleteStoredImage(coverImageUrl)
      return failure(404, "Yangilik topilmadi.", "NOT_FOUND")
    }
  } catch (error) {
    if (coverImageUrl && coverImageUrl !== oldCoverImageUrl) await deleteStoredImage(coverImageUrl)
    throw error
  }
  if (oldCoverImageUrl && oldCoverImageUrl !== coverImageUrl) await deleteStoredImage(oldCoverImageUrl)
  
  invalidateCache("public-site")
  return json({ message: "Yangilik yangilandi." })
}

export async function deleteNews(request: Request, context: unknown, newsId: string) {
  const auth = await adminSession(request)
  if ("response" in auth) return auth.response
  const [existing] = await db()`SELECT cover_image_url FROM news_posts WHERE id = ${newsId} LIMIT 1`
  if (!existing) return failure(404, "Yangilik topilmadi.", "NOT_FOUND")
  const oldCoverImageUrl = existing.cover_image_url ? String(existing.cover_image_url) : ""

  await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`DELETE FROM news_posts WHERE id = ${newsId}`
    if (result.count) await audit({ actorId: auth.session.user.id, action: "NEWS_DELETED", targetType: "NEWS", targetId: newsId, ipAddress: clientIp(request, context) }, tx)
    return result
  })
  if (oldCoverImageUrl) await deleteStoredImage(oldCoverImageUrl)
  
  invalidateCache("public-site")
  return json({ message: "Yangilik o‘chirildi." })
}
