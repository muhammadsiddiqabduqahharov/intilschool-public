import { validatedEvidence } from './image-policy'
import { mediaStore } from "./blob-store"
import { randomUUID } from "node:crypto"
import { localDatabaseUrl } from "./database-config"

import { AccessError, db, failure, requireSession, type Role, type SessionUser } from "./server"
import { hasTable } from "./schema-probe"

// Netlify Blobs on Netlify; a directory on a self-hosted server (MEDIA_DIR).
const store = () => mediaStore()
const imagePattern = /^data:image\/(jpeg|png|webp);base64,([a-z0-9+/=]+)$/i

type MediaNamespace = "news" | "podcasts" | "team" | "achievements" | "requests" | "certificates"

function mediaKey(namespace: MediaNamespace, id: string, extension: string) {
  return `media/${namespace}/${id}-${randomUUID()}.${extension === "jpeg" ? "jpg" : extension}`
}

export async function persistDataImage(value: string, namespace: MediaNamespace, id: string) {
  if (!value) return ""
  const source = value.startsWith('/api/media/') ? value.slice('/api/media/'.length) : value
  if (source.startsWith(`media/${namespace}/`)) {
    // Never alias another record's key or hand its key to rollback cleanup.
    const image = await readStoredImage(source)
    return persistDataImage(`data:${image.contentType};base64,${image.data}`, namespace, id)
  }
  try { value = await validatedEvidence(value) }
  catch { throw new AccessError(400, 'INVALID_IMAGE', 'Rasm buzilgan yoki JPEG, PNG, WebP formatida emas.') }
  // Local databases persist image data with their rows; deployments use Blobs.
  if (localDatabaseUrl()) return value
  const parsed = value.match(imagePattern)
  if (!parsed) throw new Error("Rasm formati noto‘g‘ri.")
  const [, extension, payload] = parsed
  const key = mediaKey(namespace, id, extension.toLowerCase())
  const buffer = Buffer.from(payload, "base64")
  const bytes = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer
  await store().set(key, bytes, {
    metadata: { contentType: `image/${extension.toLowerCase()}` },
  })
  return key
}

export async function deleteStoredImage(value: string) {
  if (!value.startsWith("media/") || localDatabaseUrl()) return
  try {
    if (await imageIsReferenced(value)) return
    const [lease] = await db()`SELECT 1 FROM media_leases WHERE media_key=${value} AND expires_at>NOW() LIMIT 1`
    if(lease)return
    await store().delete(value)
  } catch (error) {
    // Media cleanup must not turn a successfully committed database edit into
    // a misleading 500 response. Netlify can retry orphan cleanup separately.
    console.warn("INTILSCHOOL media cleanup failed", { value, error })
  }
}

async function imageIsReferenced(value: string) {
  const sql = db()
  const [row] = await sql`SELECT
    EXISTS (SELECT 1 FROM news_posts WHERE cover_image_url = ${value})
    OR EXISTS (SELECT 1 FROM podcast_episodes WHERE cover_image = ${value})
    OR EXISTS (SELECT 1 FROM team_members WHERE photo = ${value})
    OR EXISTS (SELECT 1 FROM student_achievements WHERE image_url = ${value}) AS referenced`
  if (row?.referenced) return true
  // Tables from later migrations may be missing on a database that has not
  // been migrated yet; querying them would turn every image request into a 500.
  if (await hasTable("school_requests")) {
    const [request] = await sql`SELECT 1 FROM school_requests WHERE image_data = ${value} LIMIT 1`
    if (request) return true
  }
  if (await hasTable("certificates")) {
    const [certificate] = await sql`SELECT 1 FROM certificates WHERE image_url = ${value} LIMIT 1`
    if (certificate) return true
  }
  return false
}

export function publicMediaPath(key: string | null | undefined) {
  return key?.startsWith("media/") ? `/api/media/${key}` : key || ""
}

async function canReadMedia(namespace: MediaNamespace, id: string, role: Role, userId: string, key: string) {
  const sql = db()
  const canViewAllAchievements = role === "ADMIN" || role === "STAFF" || role === "COORDINATOR"
  if (namespace === "news") {
    const rows = canViewAllAchievements ? await sql`
      SELECT 1 FROM news_posts WHERE id = ${id} LIMIT 1
    ` : await sql`
      SELECT 1 FROM news_posts
      WHERE id = ${id} AND status = 'PUBLISHED' AND published_at <= NOW()
        AND (
          audience = 'ALL'
          OR (audience = 'STUDENTS' AND ${role} = 'STUDENT')
          OR (audience = 'TEACHERS' AND ${role} = 'TEACHER')
          OR (audience = 'STAFF' AND ${role} IN ('ADMIN', 'STAFF', 'COORDINATOR'))
        )
      LIMIT 1
    `
    return rows.length > 0
  }
  if (namespace === "podcasts") {
    const rows = role === "ADMIN" || role === "STAFF" ? await sql`
      SELECT 1 FROM podcast_episodes WHERE id = ${id} LIMIT 1
    ` : await sql`
      SELECT 1 FROM podcast_episodes WHERE id = ${id} AND status = 'PUBLISHED' LIMIT 1
    `
    return rows.length > 0
  }
  if (namespace === "achievements") {
    if (canViewAllAchievements) {
      const rows = await sql`SELECT 1 FROM student_achievements WHERE id = ${id} LIMIT 1`
      return rows.length > 0
    }
    if (role === "STUDENT") {
      const rows = await sql`SELECT 1 FROM student_achievements WHERE id = ${id} AND student_id = ${userId} LIMIT 1`
      return rows.length > 0
    }
    const rows = await sql`
      SELECT 1
      FROM student_achievements source
      JOIN users student ON student.id = source.student_id
      WHERE source.id = ${id}
        AND (
          source.student_id = ${userId}
          OR
          EXISTS (
            SELECT 1 FROM student_achievements reward
            WHERE reward.student_id = ${userId}
              AND reward.metadata->>'awardMode' = 'TEACHER_FROM_STUDENT'
              AND reward.metadata->>'sourceAchievementId' = ${id}
          )
          OR EXISTS (
            SELECT 1 FROM timetable_entries lesson
            WHERE lesson.class_id = student.class_id
              AND (lesson.teacher_id = ${userId} OR lesson.co_teacher_id = ${userId})
          )
        )
      LIMIT 1
    `
    return rows.length > 0
  }
  if (namespace === "certificates") {
    // One rule for the copy and the record: see certificate-handlers visibleTo.
    const { canSeeCertificateImage } = await import("./certificate-handlers")
    return canSeeCertificateImage({ id: userId, role } as SessionUser, key)
  }
  if (namespace === "requests") {
    const rows = await sql`
      SELECT 1 FROM school_requests
      WHERE id = ${id} AND (${role === "ADMIN" || role === "STAFF" || role === "COORDINATOR"} OR created_by = ${userId} OR target_id = ${userId}
        OR EXISTS(SELECT 1 FROM student_achievements a WHERE a.image_url=${key} AND a.student_id=${userId} AND a.status='APPROVED'))
      LIMIT 1
    `
    return rows.length > 0
  }
  const rows = role === "ADMIN" || role === "STAFF" ? await sql`
    SELECT 1 FROM team_members WHERE id = ${id} LIMIT 1
  ` : await sql`
    SELECT 1 FROM team_members WHERE id = ${id} AND is_visible = TRUE LIMIT 1
  `
  return rows.length > 0
}

export async function getMedia(request: Request, key: string) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const match = key.match(/^media\/(news|podcasts|team|achievements|requests|certificates)\/([0-9a-f-]+)\.(jpg|png|webp)$/i)
  if (!match) {
    return failure(404, "Rasm topilmadi.", "MEDIA_NOT_FOUND")
  }
  const namespace = match[1].toLowerCase() as MediaNamespace
  const id = match[2].slice(0, 36)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return failure(404, "Rasm topilmadi.", "MEDIA_NOT_FOUND")
  if (!(await canReadMedia(namespace, id, auth.session.user.role, auth.session.user.id, key))) {
    return failure(404, "Rasm topilmadi.", "MEDIA_NOT_FOUND")
  }
  if (!await imageIsReferenced(key)) return failure(404, "Rasm topilmadi.", "MEDIA_NOT_FOUND")
  const item = await store().getWithMetadata(key, { type: "stream" })
  if (!item) return failure(404, "Rasm topilmadi.", "MEDIA_NOT_FOUND")
  const contentType = typeof item.metadata?.contentType === "string" ? item.metadata.contentType : "application/octet-stream"
  return new Response(item.data, {
    headers: {
      "Content-Type": contentType,
      // Recheck access after logout, role changes and audience changes, even
      // when a different account uses this same browser and image URL.
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  })
}

export async function readStoredImage(key: string) {
  const item = await store().getWithMetadata(key, { type: "arrayBuffer" })
  if (!item) throw new Error("Backup uchun rasm topilmadi: " + key)
  return { data: Buffer.from(item.data).toString("base64"), contentType: String(item.metadata?.contentType ?? "application/octet-stream") }
}

export async function restoreStoredImage(key: string, image: { data: string; contentType: string }) {
  const bytes = Buffer.from(image.data, "base64")
  if (localDatabaseUrl()) return `data:${image.contentType};base64,${image.data}`
  const freshKey = key.replace(/\.(jpg|png|webp)$/i, `-${randomUUID()}.$1`)
  await store().set(freshKey, bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, { metadata: { contentType: image.contentType } })
  return freshKey
}
