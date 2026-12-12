import { createHash } from 'node:crypto'
import { z } from 'zod'
import { PUBLIC_SITE_DEFAULTS, type PublicSchoolOption } from '../../shared/public-site'
import { buildPublicBellSummary } from './public-schedule-handlers'
import { audit, assertLiveSession, clientIp, db, failure, json, requireSession, verifyCsrf } from './server'
import { validatedEvidence } from './image-policy'
import { readStoredImage } from './media-handlers'
import { cachedJsonResponse, etagJsonResponse, etagMatches, invalidateCache } from './response-cache'
import { currentSchool, PRIMARY_SCHOOL_ID } from './school-scope'

const imageInput = z.string().max(1_800_000).refine(v => !v || /^data:image\/(jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(v))
const settingsInput = z.object({
  name:z.string().trim().min(2).max(160), tagline:z.string().trim().min(2).max(160),
  introduction:z.string().trim().min(10).max(1000), about:z.string().trim().min(10).max(3000),
  address:z.string().trim().max(400), phone:z.string().trim().max(40),
  email:z.union([z.literal(''),z.string().email().max(160)]), officeHours:z.string().trim().max(160), heroImage:imageInput,
})
const profileInput = z.object({ biography:z.string().trim().max(1200), photo:imageInput, isPublished:z.boolean() })

async function editableSettings() {
  const sql=db()
  const [[school],[row]]=await Promise.all([sql`SELECT name,address,phone,email FROM schools LIMIT 1`,sql`SELECT settings FROM public_site_settings WHERE singleton`])
  return {...PUBLIC_SITE_DEFAULTS, ...school, ...row?.settings}
}
async function publicSiteSettingsSummary() {
  const sql=db()
  const [[school],[row]]=await Promise.all([
    sql`SELECT name,address,phone,email FROM schools LIMIT 1`,
    sql`SELECT
      NULLIF(settings->>'name', '') AS name,
      NULLIF(settings->>'tagline', '') AS tagline,
      NULLIF(settings->>'introduction', '') AS introduction,
      NULLIF(settings->>'about', '') AS about,
      settings->>'address' AS address,
      settings->>'phone' AS phone,
      settings->>'email' AS email,
      settings->>'officeHours' AS office_hours,
      COALESCE(settings->>'heroImage', '') <> '' AS has_hero_image
      FROM public_site_settings WHERE singleton`,
  ])
  return {
    name: String(row?.name ?? school?.name ?? PUBLIC_SITE_DEFAULTS.name),
    tagline: String(row?.tagline ?? PUBLIC_SITE_DEFAULTS.tagline),
    introduction: String(row?.introduction ?? PUBLIC_SITE_DEFAULTS.introduction),
    about: String(row?.about ?? PUBLIC_SITE_DEFAULTS.about),
    address: String(row?.address ?? school?.address ?? PUBLIC_SITE_DEFAULTS.address),
    phone: String(row?.phone ?? school?.phone ?? PUBLIC_SITE_DEFAULTS.phone),
    email: String(row?.email ?? school?.email ?? PUBLIC_SITE_DEFAULTS.email),
    officeHours: String(row?.office_hours ?? PUBLIC_SITE_DEFAULTS.officeHours),
    hasHeroImage: Boolean(row?.has_hero_image),
  }
}
function schoolQuerySuffix() {
  const active = currentSchool()
  return active.schema !== 'public' && active.id !== PRIMARY_SCHOOL_ID ? `?school=${encodeURIComponent(active.id)}` : ''
}
const newsImage=(id:string,has:boolean)=>has ? `/api/public/images/news/${id}${schoolQuerySuffix()}` : ''
function mapPost(row:Record<string,unknown>, full=false) {
  return {id:String(row.id),title:String(row.title),excerpt:String(row.excerpt??''),category:String(row.category),publishedAt:row.published_at,
    image:newsImage(String(row.id),Boolean(row.cover_image_url)),...(full?{content:String(row.content)}:{})}
}
async function publicSchoolChoices(sql: ReturnType<typeof db>, onlySchoolId?: string): Promise<PublicSchoolOption[]> {
  try {
    const rows = onlySchoolId
      ? await sql`SELECT id, name, schema_name, region FROM public.school_registry WHERE id = ${onlySchoolId}`
      : await sql`SELECT id, name, schema_name, region FROM public.school_registry ORDER BY (schema_name = 'public') DESC, created_at, id`
    const validRows = rows.filter((row) => {
      const schema = String(row.schema_name)
      return schema === 'public' || /^school_[a-f0-9]{32}$/.test(schema)
    })
    return Promise.all(validRows.map(async (row) => {
      const schema = String(row.schema_name)
      const [info] = await sql.unsafe(`SELECT short_name, region FROM ${schema}.schools LIMIT 1`).catch(() => [])
      return {
        id: String(row.id),
        name: String(row.name),
        shortName: String(info?.short_name || row.name),
        region: String(info?.region || row.region || ''),
      }
    }))
  } catch {
    return []
  }
}
export async function publicSite(request?: Request) {
  const active = currentSchool()
  return cachedJsonResponse(request, `public-site:${active.lockedToAssignedSchool ? 'locked' : 'open'}`, 60_000, async () => {
    const sql=db()
    const [baseSettings, [meta], posts, teachers, [stats], leadership, subjects, schools]=await Promise.all([
      publicSiteSettingsSummary(),
      sql`SELECT short_name, region, director_name, academic_year, saturday_lessons_enabled FROM schools LIMIT 1`,
      sql`SELECT id,title,excerpt,category,published_at,cover_image_url FROM news_posts
        WHERE is_public AND audience='ALL' AND status='PUBLISHED' AND published_at<=NOW()
        ORDER BY is_pinned DESC,published_at DESC,id LIMIT 100`,
      sql`SELECT u.id,u.full_name,p.biography,(p.photo<>'') AS has_photo,
        ARRAY(SELECT s.name FROM teacher_subjects ts JOIN subjects s ON s.id=ts.subject_id WHERE ts.teacher_id=u.id AND s.is_active ORDER BY s.name) AS subjects
        FROM public_teacher_profiles p JOIN users u ON u.id=p.teacher_id
        WHERE p.is_published AND u.role='TEACHER' AND u.status='ACTIVE' AND u.archived_at IS NULL ORDER BY u.full_name LIMIT 150`,
      sql`SELECT
        (SELECT COUNT(*)::int FROM classes WHERE is_active) AS classes_count,
        (SELECT COUNT(*)::int FROM users WHERE role='STUDENT' AND status='ACTIVE' AND archived_at IS NULL) AS students_count,
        (SELECT COUNT(*)::int FROM users WHERE role='TEACHER' AND status='ACTIVE' AND archived_at IS NULL) AS teachers_count,
        (SELECT COUNT(*)::int FROM subjects WHERE is_active) AS subjects_count,
        (SELECT COUNT(*)::int FROM timetable_entries te JOIN classes c ON c.id = te.class_id WHERE c.is_active) AS lessons_count,
        (SELECT COUNT(*)::int FROM club_schedule_entries WHERE is_active) AS clubs_count`,
      sql`SELECT full_name, position FROM users
        WHERE role='STAFF' AND status='ACTIVE' AND archived_at IS NULL
        ORDER BY CASE WHEN position ILIKE 'Direktor%' AND position NOT ILIKE '%o‘rinbosar%' AND position NOT ILIKE '%orinbosar%' THEN 0 ELSE 1 END, full_name`,
      sql`SELECT name, color FROM subjects WHERE is_active ORDER BY name`,
      publicSchoolChoices(sql, active.lockedToAssignedSchool ? active.id : undefined),
    ])
    const bellSchedule = await buildPublicBellSummary(sql, Boolean(meta?.saturday_lessons_enabled))
    const suffix = schoolQuerySuffix()
    const { hasHeroImage, ...schoolSettings } = baseSettings
    return {
      school: {
        ...schoolSettings,
        id: active.id,
        shortName: String(meta?.short_name || schoolSettings.name),
        region: String(meta?.region || ''),
        directorName: String(meta?.director_name || ''),
        academicYear: String(meta?.academic_year || ''),
        saturdayLessonsEnabled: Boolean(meta?.saturday_lessons_enabled),
        heroImage: hasHeroImage ? `/api/public/images/hero${suffix}` : '',
      },
      schools,
      stats: {
        classesCount: Number(stats?.classes_count ?? 0),
        studentsCount: Number(stats?.students_count ?? 0),
        teachersCount: Number(stats?.teachers_count ?? 0),
        subjectsCount: Number(stats?.subjects_count ?? 0),
        weeklyLessonsCount: Number(stats?.lessons_count ?? 0),
        clubsCount: Number(stats?.clubs_count ?? 0),
      },
      leadership: leadership.map((row) => ({ name: String(row.full_name), position: String(row.position ?? '') })),
      subjects: subjects.map((row) => ({ name: String(row.name), color: String(row.color ?? '#2563eb') })),
      bellSchedule,
      news:posts.map(r=>mapPost(r)),
      teachers:teachers.map(r=>({id:r.id,name:r.full_name,biography:r.biography,subjects:r.subjects,photo:r.has_photo?`/api/public/images/teacher/${r.id}${suffix}`:''})),
    }
  })
}
export async function publicNews(id:string, request?: Request) {
  const [post]=await db()`SELECT id,title,excerpt,content,category,published_at,cover_image_url FROM news_posts
    WHERE id=${id} AND is_public AND audience='ALL' AND status='PUBLISHED' AND published_at<=NOW()`
  return post?etagJsonResponse(request, {post:mapPost(post,true)}):failure(404,'Yangilik topilmadi.','NOT_FOUND')
}
export async function publicImage(kind:string,id?:string,request?:Request) {
  let source=''
  if(kind==='hero') {
    const [row]=await db()`SELECT COALESCE(settings->>'heroImage', '') AS hero FROM public_site_settings WHERE singleton`
    source=String(row?.hero??'')
  } else if(kind==='news') {
    const [row]=await db()`SELECT cover_image_url FROM news_posts WHERE id=${id!} AND is_public AND audience='ALL' AND status='PUBLISHED' AND published_at<=NOW()`
    source=String(row?.cover_image_url??'')
  } else if(kind==='teacher') {
    const [row]=await db()`SELECT p.photo FROM public_teacher_profiles p JOIN users u ON u.id=p.teacher_id
      WHERE u.id=${id!} AND p.is_published AND u.role='TEACHER' AND u.status='ACTIVE' AND u.archived_at IS NULL`
    source=String(row?.photo??'')
  }
  const match=source.match(/^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=]+)$/i)
  const image=match?{contentType:match[1],data:match[2]}:kind==='news'&&/^media\/news\/[0-9a-f-]+\.(jpg|png|webp)$/i.test(source)?await readStoredImage(source).catch(()=>null):null
  if(!image || !/^image\/(jpeg|png|webp)$/.test(image.contentType))return failure(404,'Rasm topilmadi.','MEDIA_NOT_FOUND')
  const etag = `"${createHash('sha1').update(image.data).digest('base64url')}"`
  const headers = {'Content-Type':image.contentType,'ETag':etag,'Cache-Control':'private, max-age=0, must-revalidate','X-Content-Type-Options':'nosniff'}
  if(etagMatches(request?.headers.get('if-none-match'),etag))return new Response(null,{status:304,headers})
  return new Response(Buffer.from(image.data,'base64'),{headers})
}
async function admin(request:Request) {
  const auth=await requireSession(request,['ADMIN'])
  if('response' in auth)return auth
  if(request.method!=='GET'&&!verifyCsrf(request,auth.session))return {response:failure(403,'Xavfsizlik tekshiruvi muvaffaqiyatsiz.','INVALID_CSRF')} as const
  return auth
}
export async function managePublicSite(request:Request,context:unknown) {
  const auth=await admin(request);if('response' in auth)return auth.response
  if(request.method==='GET') {
    const teachers=await db()`SELECT u.id,u.full_name AS name,COALESCE(p.biography,'') AS biography,COALESCE(p.is_published,FALSE) AS "isPublished"
      FROM users u LEFT JOIN public_teacher_profiles p ON p.teacher_id=u.id WHERE u.role='TEACHER' AND u.status='ACTIVE' AND u.archived_at IS NULL ORDER BY u.full_name`
    return json({settings:await editableSettings(),teachers})
  }
  const parsed=settingsInput.safeParse(await request.json().catch(()=>null))
  if(!parsed.success)return failure(400,'Maktab ma’lumotlarini tekshiring.','VALIDATION_ERROR')
  const value=parsed.data
  if(value.heroImage)value.heroImage=await validatedEvidence(value.heroImage)
  await db().begin(async tx=>{
    await assertLiveSession(tx,auth.session,['ADMIN'])
    await tx`INSERT INTO public_site_settings(singleton,settings) VALUES(TRUE,${tx.json(value)}) ON CONFLICT(singleton) DO UPDATE SET settings=EXCLUDED.settings,updated_at=NOW()`
    await audit({actorId:auth.session.user.id,action:'SCHOOL_UPDATED',targetType:'PUBLIC_SITE',ipAddress:clientIp(request,context)},tx)
  })
  invalidateCache('public-site')
  return json({message:'Maktab ma’lumotlari saqlandi.'})
}
export async function managePublicTeacher(request:Request,context:unknown,id:string) {
  const auth=await admin(request);if('response' in auth)return auth.response
  if(request.method==='GET') {
    const [row]=await db()`SELECT u.id,u.full_name AS name,COALESCE(p.biography,'') AS biography,COALESCE(p.photo,'') AS photo,COALESCE(p.is_published,FALSE) AS "isPublished"
      FROM users u LEFT JOIN public_teacher_profiles p ON p.teacher_id=u.id WHERE u.id=${id} AND u.role='TEACHER' AND u.status='ACTIVE' AND u.archived_at IS NULL`
    return row?json(row):failure(404,'Foydalanuvchi topilmadi.','NOT_FOUND')
  }
  const parsed=profileInput.safeParse(await request.json().catch(()=>null))
  if(!parsed.success)return failure(400,'Foydalanuvchi ma’lumotlarini tekshiring.','VALIDATION_ERROR')
  const value=parsed.data
  if(value.photo)value.photo=await validatedEvidence(value.photo)
  return db().begin(async tx=>{
    await assertLiveSession(tx,auth.session,['ADMIN'])
    const [user]=await tx`SELECT id FROM users WHERE id=${id} AND role='TEACHER' AND status='ACTIVE' AND archived_at IS NULL FOR UPDATE`
    if(!user)return failure(404,'Foydalanuvchi topilmadi.','NOT_FOUND')
    await tx`INSERT INTO public_teacher_profiles(teacher_id,biography,photo,is_published) VALUES(${id},${value.biography},${value.photo},${value.isPublished})
      ON CONFLICT(teacher_id) DO UPDATE SET biography=EXCLUDED.biography,photo=EXCLUDED.photo,is_published=EXCLUDED.is_published,updated_at=NOW()`
    await audit({actorId:auth.session.user.id,action:'USER_UPDATED',targetType:'PUBLIC_TEACHER',targetId:id,ipAddress:clientIp(request,context),metadata:{isPublished:value.isPublished}},tx)
    invalidateCache('public-site')
    return json({message:'Ma’lumotlar saqlandi.'})
  })
}
