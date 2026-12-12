import { assertLiveSession } from './server'
import { randomUUID } from "node:crypto"

import { z } from "zod"

import { audit, clientIp, db, failure, json, requireSession, verifyCsrf } from "./server"
import { deleteStoredImage, persistDataImage, publicMediaPath } from "./media-handlers"

const photoSchema = z.string().trim().max(1_800_000).refine(
  (value) => value === ""
    || /^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(value)
    || /^(?:\/api\/media\/)?media\/team\/[0-9a-f-]+\.(?:jpg|png|webp)$/i.test(value),
  "Rasm formati noto‘g‘ri.",
)

const teamMemberSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  roleTitle: z.string().trim().max(120).default(""),
  bio: z.string().trim().max(3_000).default(""),
  bioEn: z.string().trim().max(3_000).default(""),
  bioRu: z.string().trim().max(3_000).default(""),
  bioKaa: z.string().trim().max(3_000).default(""),
  futureGoals: z.string().trim().max(3_000).default(""),
  futureGoalsEn: z.string().trim().max(3_000).default(""),
  futureGoalsRu: z.string().trim().max(3_000).default(""),
  futureGoalsKaa: z.string().trim().max(3_000).default(""),
  photo: photoSchema.default(""),
  displayOrder: z.coerce.number().int().min(0).max(10_000).default(0),
  isVisible: z.boolean().default(true),
})

async function parseBody(request: Request) {
  try { return await request.json() } catch { return null }
}

async function adminSession(request: Request) {
  const auth = await requireSession(request, ["ADMIN", "STAFF"])
  if ("response" in auth) return auth
  if (!verifyCsrf(request, auth.session)) {
    return { response: failure(403, "Xavfsizlik tekshiruvi muvaffaqiyatsiz.", "INVALID_CSRF") } as const
  }
  return auth
}

function mapMember(row: Record<string, unknown>) {
  const storedPhoto = row.photo ? String(row.photo) : ""
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    roleTitle: String(row.role_title ?? ""),
    bio: String(row.bio ?? ""),
    bioEn: String(row.bio_en ?? ""),
    bioRu: String(row.bio_ru ?? ""),
    bioKaa: String(row.bio_kaa ?? ""),
    futureGoals: String(row.future_goals ?? ""),
    futureGoalsEn: String(row.future_goals_en ?? ""),
    futureGoalsRu: String(row.future_goals_ru ?? ""),
    futureGoalsKaa: String(row.future_goals_kaa ?? ""),
    photo: /^data:image\/(?:jpeg|png|webp);base64,/i.test(storedPhoto) ? storedPhoto : publicMediaPath(storedPhoto),
    displayOrder: Number(row.display_order ?? 0),
    isVisible: Boolean(row.is_visible),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export async function listTeam(request: Request) {
  const auth = await requireSession(request)
  if ("response" in auth) return auth.response
  const rows = auth.session.user.role === "ADMIN" || auth.session.user.role === "STAFF" ? await db()`
    SELECT * FROM team_members ORDER BY display_order, full_name
  ` : await db()`
    SELECT * FROM team_members WHERE is_visible = TRUE ORDER BY display_order, full_name
  `
  return json({ members: rows.map(mapMember) })
}

export async function createTeamMember(request: Request, context: unknown) {
  const auth = await adminSession(request)
  if ("response" in auth) return auth.response
  const parsed = teamMemberSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Jamoa a’zosi ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const id = randomUUID()
  const photo = await persistDataImage(parsed.data.photo, "team", id)
  try {
    await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`
      INSERT INTO team_members (
        id, full_name, role_title,
        bio, bio_en, bio_ru, bio_kaa,
        future_goals, future_goals_en, future_goals_ru, future_goals_kaa,
        photo, display_order,
        is_visible, created_by, updated_by
      ) VALUES (
        ${id}, ${parsed.data.fullName}, ${parsed.data.roleTitle},
        ${parsed.data.bio}, ${parsed.data.bioEn}, ${parsed.data.bioRu}, ${parsed.data.bioKaa},
        ${parsed.data.futureGoals}, ${parsed.data.futureGoalsEn}, ${parsed.data.futureGoalsRu}, ${parsed.data.futureGoalsKaa},
        ${photo || null}, ${parsed.data.displayOrder},
        ${parsed.data.isVisible}, ${auth.session.user.id}, ${auth.session.user.id}
      )
    `
    if (result.count) await audit({ actorId: auth.session.user.id, action: "TEAM_MEMBER_CREATED", targetType: "TEAM_MEMBER", targetId: id, ipAddress: clientIp(request, context) }, tx)
    return result
  })
  } catch (error) {
    // The upload already happened; a failed insert must not leave it behind.
    if (photo) await deleteStoredImage(photo)
    throw error
  }
  
  return json({ id }, { status: 201 })
}

export async function updateTeamMember(request: Request, context: unknown, memberId: string) {
  const auth = await adminSession(request)
  if ("response" in auth) return auth.response
  const parsed = teamMemberSchema.safeParse(await parseBody(request))
  if (!parsed.success) return failure(400, "Jamoa a’zosi ma’lumotlarini tekshiring.", "VALIDATION_ERROR")
  const existing = await db()`SELECT photo FROM team_members WHERE id = ${memberId} LIMIT 1`
  if (existing.length === 0) return failure(404, "Jamoa a’zosi topilmadi.", "NOT_FOUND")
  const oldPhoto = existing[0]?.photo ? String(existing[0].photo) : ""
  const photo = await persistDataImage(parsed.data.photo, "team", memberId)
  let rows
  try {
    rows = await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`
      UPDATE team_members SET
        full_name = ${parsed.data.fullName}, role_title = ${parsed.data.roleTitle},
        bio = ${parsed.data.bio}, bio_en = ${parsed.data.bioEn}, bio_ru = ${parsed.data.bioRu}, bio_kaa = ${parsed.data.bioKaa},
        future_goals = ${parsed.data.futureGoals}, future_goals_en = ${parsed.data.futureGoalsEn}, future_goals_ru = ${parsed.data.futureGoalsRu}, future_goals_kaa = ${parsed.data.futureGoalsKaa},
        photo = ${photo || null}, display_order = ${parsed.data.displayOrder},
        is_visible = ${parsed.data.isVisible}, updated_by = ${auth.session.user.id}, updated_at = NOW()
      WHERE id = ${memberId}
      RETURNING id
    `
    if (result.count) await audit({ actorId: auth.session.user.id, action: "TEAM_MEMBER_UPDATED", targetType: "TEAM_MEMBER", targetId: memberId, ipAddress: clientIp(request, context) }, tx)
    return result
  })
  } catch (error) {
    if (photo && photo !== oldPhoto) await deleteStoredImage(photo)
    throw error
  }
  if (rows.length === 0) {
    if (photo && photo !== oldPhoto) await deleteStoredImage(photo)
    return failure(404, "Jamoa a’zosi topilmadi.", "NOT_FOUND")
  }
  if (oldPhoto && oldPhoto !== photo) await deleteStoredImage(oldPhoto)
  
  return json({ message: "Jamoa a’zosi yangilandi." })
}

export async function deleteTeamMember(request: Request, context: unknown, memberId: string) {
  const auth = await adminSession(request)
  if ("response" in auth) return auth.response
  const rows = await db().begin(async tx => {
    await assertLiveSession(tx, auth.session)
    const result = await tx`DELETE FROM team_members WHERE id = ${memberId} RETURNING photo`
    if (result.count) await audit({ actorId: auth.session.user.id, action: "TEAM_MEMBER_DELETED", targetType: "TEAM_MEMBER", targetId: memberId, ipAddress: clientIp(request, context) }, tx)
    return result
  })
  if (rows.length === 0) return failure(404, "Jamoa a’zosi topilmadi.", "NOT_FOUND")
  const photo = rows[0]?.photo ? String(rows[0].photo) : ""
  if (photo) await deleteStoredImage(photo)
  
  return json({ message: "Jamoa a’zosi o‘chirildi." })
}
