import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import bcrypt from 'bcryptjs'
import sharp from 'sharp'
import { NetlifyDB } from '@netlify/database-dev'
import { startSerialDatabaseProxy } from './serial-database-proxy.mjs'

// Throwaway demo of the real application: real API, real validation, real
// saving — against invented records in demo_db/, never the school database.
//   npm run dev:demo     start (keeps earlier demo changes)
//   npm run demo:reset   wipe demo_db and start again from fresh sample data

const PORT = Number(process.env.INTIL_DEMO_PORT ?? 8000)
const DEMO_PASSWORD = 'Demo!Parol2026'
const projectDirectory = fileURLToPath(new URL('..', import.meta.url))
const directory = resolve(projectDirectory, process.env.INTIL_DEMO_DATABASE_DIR || '../database/demo_db')

if (process.env.CONTEXT === 'production' || process.env.NODE_ENV === 'production') {
  throw new Error('Demo server productionda ishlamaydi.')
}
if (/(^|[\\/])(real_db|soxta_db)([\\/]|$)/.test(directory)) {
  throw new Error('Demo server haqiqiy bazaga ulanmaydi.')
}

await new Promise((done, fail) => {
  const probe = createServer()
  probe.once('error', () => fail(new Error(`${PORT} port band. Avval ishlayotgan demo serverni to‘xtating.`)))
  probe.listen(PORT, () => probe.close(done))
})

if (process.argv.includes('--reset') && existsSync(directory)) rmSync(directory, { recursive: true, force: true })
mkdirSync(directory, { recursive: true })

const CLASS_9A = '10000000-0000-4000-8000-000000000001'
const CLASS_9B = '10000000-0000-4000-8000-000000000002'
const SUBJECTS = { MAT: '20000000-0000-4000-8000-000000000001', FIZ: '20000000-0000-4000-8000-000000000002', INF: '20000000-0000-4000-8000-000000000003' }
const slot = (period) => `30000000-0000-4000-8000-00000000000${period}`

async function seed(database) {
  const q = (text, params = []) => database.query(text, params)
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10)
  const id = Object.fromEntries(['admin', 'staff', 'rahimova', 'tursunov', 'yusupova', 'nazarov', 'qodirova', 'xolmatov'].map((key) => [key, randomUUID()]))
  const people = [
    [id.admin, 'admin', 'Anvar Qosimov', 'ADMIN', null, null, null, true, false],
    [id.staff, 'direktor', 'Gulnora Abdullayeva', 'STAFF', null, null, 'Direktor', false, false],
    [id.rahimova, 'd.rahimova', 'Dilnoza Rahimova', 'TEACHER', null, null, null, false, false],
    [id.tursunov, 's.tursunov', 'Sardor Tursunov', 'TEACHER', null, null, null, false, false],
    // Still on a temporary password, so the notification bell has something to show.
    [id.yusupova, 'm.yusupova', 'Malika Yusupova', 'TEACHER', null, null, null, false, true],
    [id.nazarov, 'b.nazarov', 'Behruz Nazarov', 'STUDENT', CLASS_9A, 'IS-2026-001', null, false, false],
    [id.qodirova, 'a.qodirova', 'Aziza Qodirova', 'STUDENT', CLASS_9A, 'IS-2026-002', null, false, false],
    [id.xolmatov, 'o.xolmatov', 'Otabek Xolmatov', 'STUDENT', CLASS_9B, 'IS-2026-003', null, false, false],
  ]

  await q(`UPDATE schools SET name = 'INTILSCHOOL ixtisoslashtirilgan maktabi (demo)', short_name = 'INTILSCHOOL'`)
  for (const [userId, username, fullName, role, classId, studentCode, position, superAdmin, mustChange] of people) {
    const [first, last] = fullName.split(' ')
    await q(`INSERT INTO users (id, username, full_name, first_name, last_name, role, class_id, student_code, position, is_super_admin, must_change_password, password_hash)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [userId, username, fullName, first, last, role, classId, studentCode, position, superAdmin, mustChange, hash])
  }

  const teacherFor = { MAT: id.rahimova, FIZ: id.tursunov, INF: id.yusupova }
  for (const [code, teacherId] of Object.entries(teacherFor)) {
    await q('INSERT INTO teacher_subjects (teacher_id, subject_id) VALUES ($1, $2)', [teacherId, SUBJECTS[code]])
  }

  // 9-A in periods 1–3 and 9-B in periods 4–6, so no teacher is ever double-booked.
  const codes = Object.keys(SUBJECTS)
  for (let weekday = 1; weekday <= 5; weekday += 1) {
    for (const [classId, firstPeriod] of [[CLASS_9A, 1], [CLASS_9B, 4]]) {
      for (let offset = 0; offset < 3; offset += 1) {
        const code = codes[(weekday + offset) % codes.length]
        await q(`INSERT INTO timetable_entries (id, class_id, subject_id, teacher_id, weekday, time_slot_id, updated_by)
          VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [randomUUID(), classId, SUBJECTS[code], teacherFor[code], weekday, slot(firstPeriod + offset), id.admin])
      }
    }
  }

  await q(`INSERT INTO school_requests (id, created_by, target_id, kind, title, details, subject_id, achievement_date)
    VALUES ($1, $2, $2, 'ACHIEVEMENT', 'Olimpiada sertifikati', 'Tuman bosqichi, matematika — 1-o‘rin. Hujjat ilova qilingan.', $3, CURRENT_DATE - 3)`,
    [randomUUID(), id.nazarov, SUBJECTS.MAT])
  await q(`INSERT INTO school_requests (id, created_by, target_id, kind, title, details)
    VALUES ($1, $2, $2, 'CORRECTION', 'Tug‘ilgan sana noto‘g‘ri', 'Profilimdagi tug‘ilgan sanani 12.05.2011 ga to‘g‘rilashingizni so‘rayman.')`,
    [randomUUID(), id.xolmatov])
}

const skill = (n) => `51000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const certificateType = (n) => `52000000-0000-4000-8000-${String(n).padStart(12, '0')}`

// Sample observations and certificates, added once so older demo databases get them too.
async function seedSkills(database) {
  const q = (text, params = []) => database.query(text, params)
  const { rows: people } = await q(`SELECT id, username FROM users WHERE username IN ('direktor', 'd.rahimova', 's.tursunov', 'b.nazarov', 'a.qodirova', 'o.xolmatov')`)
  const id = Object.fromEntries(people.map((row) => [row.username, row.id]))
  if (Object.keys(id).length < 6) return false

  const observations = [
    ['b.nazarov', 2, 4, 'PROJECT', 'Tenglamalar bo‘yicha loyihada yechim yo‘lini asoslab berdi va xatolarni o‘zi topdi.', 'd.rahimova', 20],
    ['b.nazarov', 11, 3, 'OBSERVATION', 'Guruh ishida savollar berib muammoni qismlarga ajratdi, ammo yakuniy xulosada yordam kerak bo‘ldi.', 'd.rahimova', 12],
    ['b.nazarov', 13, 3, 'OBSERVATION', 'Sinf oldida taqdimot qildi: fikri tushunarli, vaqtni to‘g‘ri taqsimladi.', 's.tursunov', 6],
    ['b.nazarov', 1, 4, 'PROJECT', 'Fizika tajribasi natijalarini jadval va grafikda mustaqil tayyorladi.', 's.tursunov', 3],
    ['a.qodirova', 4, 4, 'COMPETITION', 'Maktab ingliz tili tanlovida erkin nutq bosqichida yuqori natija ko‘rsatdi.', 'd.rahimova', 25],
    ['a.qodirova', 16, 5, 'PROJECT', 'Sinf jamoasini “Ekologik hafta” loyihasida boshqardi, vazifalarni adolatli taqsimladi.', 's.tursunov', 9],
    ['a.qodirova', 12, 4, 'OBSERVATION', 'Muammoli masalaga uch xil yechim taklif qildi va eng qulayini tanladi.', 'd.rahimova', 4],
    ['o.xolmatov', 8, 2, 'OBSERVATION', 'Kompyuterda jadval tuzishda asosiy amallarni bajardi, formulalarda yordam so‘radi.', 's.tursunov', 15],
    ['o.xolmatov', 19, 3, 'OBSERVATION', 'Maktab hovlisini obodonlashtirish tadbirida o‘z tashabbusi bilan qatnashdi.', 's.tursunov', 5],
  ]
  for (const [student, skillNumber, level, source, evidence, assessor, daysAgo] of observations) {
    await q(`INSERT INTO skill_assessments (id, student_id, skill_id, level, evidence, source, assessed_by, assessed_on)
      VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE - $8::int)`,
      [randomUUID(), id[student], skill(skillNumber), level, evidence, source, id[assessor], daysAgo])
  }

  const copy = await sharp({ create: { width: 640, height: 452, channels: 3, background: '#f4f1e8' } })
    .composite([{ input: Buffer.from(`<svg width="640" height="452"><rect x="18" y="18" width="604" height="416" fill="none" stroke="#1f4e8c" stroke-width="6"/><text x="320" y="170" font-size="40" font-family="Georgia" text-anchor="middle" fill="#1f4e8c">CERTIFICATE</text><text x="320" y="240" font-size="24" font-family="Georgia" text-anchor="middle" fill="#333">Demo nusxa</text></svg>`) }])
    .webp().toBuffer()
  const image = `data:image/webp;base64,${copy.toString('base64')}`
  const certificates = [
    // [student, type, title, result, issuer, issuedDaysAgo, expiresInDays, status, submitter]
    ['b.nazarov', 1, 'IELTS Academic', '6.5', 'British Council', 40, 690, 'PENDING', 'd.rahimova'],
    ['a.qodirova', 2, 'CEFR ingliz tili', 'B2', 'Bilim va malakalarni baholash agentligi', 700, 30, 'VERIFIED', 'd.rahimova'],
    ['a.qodirova', 12, 'Matematika olimpiadasi, tuman bosqichi', '1-o‘rin', 'Tuman maktabgacha va maktab ta’limi bo‘limi', 60, null, 'VERIFIED', 'd.rahimova'],
    ['o.xolmatov', 13, 'IT Park — Python asoslari', 'Sertifikat', 'IT Park', 10, null, 'PENDING', 's.tursunov'],
    ['s.tursunov', 17, 'Malaka oshirish: zamonaviy fizika metodikasi', '72 soat', 'Pedagog kadrlarni qayta tayyorlash markazi', 20, null, 'PENDING', 's.tursunov'],
  ]
  for (const [student, type, title, result, issuer, issuedDaysAgo, expiresIn, status, submitter] of certificates) {
    const verified = status === 'VERIFIED'
    await q(`INSERT INTO certificates (id, holder_id, type_id, title, issuer, result, issued_on, expires_on, image_url, status, submitted_by, reviewed_by, reviewed_at, xp_suggested)
      VALUES ($1, $2, $3, $4, $5, $6, CURRENT_DATE - $7::int, CASE WHEN $8::int IS NULL THEN NULL ELSE CURRENT_DATE + $8::int END, $9, $10, $11, $12, $13,
        (SELECT default_xp FROM certificate_types WHERE id = $3))`,
      [randomUUID(), id[student], certificateType(type), title, issuer, result, issuedDaysAgo, expiresIn, image, status, id[submitter],
        verified ? id.direktor : null, verified ? new Date() : null])
  }
  return true
}

// Class teachers: 9-A → Dilnoza Rahimova, 9-B → Sardor Tursunov. Only fills empty slots.
async function seedClassTeachers(database) {
  await database.query(`UPDATE classes SET homeroom_teacher_id = (SELECT id FROM users WHERE username = 'd.rahimova')
    WHERE id = $1 AND homeroom_teacher_id IS NULL`, [CLASS_9A])
  await database.query(`UPDATE classes SET homeroom_teacher_id = (SELECT id FROM users WHERE username = 's.tursunov')
    WHERE id = $1 AND homeroom_teacher_id IS NULL`, [CLASS_9B])
}

const database = new NetlifyDB({ directory, logger: () => {} })
let child
let proxy
try {
  const directConnection = await database.start()
  await database.applyMigrations(resolve(projectDirectory, 'netlify/database/migrations'))
  const { rows } = await database.query('SELECT COUNT(*)::int AS count FROM users')
  if (Number(rows[0]?.count) === 0) {
    await seed(database)
    console.log('Demo baza yaratildi va namunaviy ma’lumotlar qo‘shildi.')
  } else {
    console.log('Demo baza ulandi. Oldingi demo o‘zgarishlar saqlangan (tozalash: npm run demo:reset).')
  }
  await seedClassTeachers(database)
  const { rows: observed } = await database.query('SELECT COUNT(*)::int AS count FROM skill_assessments')
  if (Number(observed[0]?.count) === 0 && await seedSkills(database)) console.log('Ko‘nikma va sertifikat namunalari qo‘shildi.')
  // Every function call runs in its own worker; queue their connections.
  proxy = await startSerialDatabaseProxy(directConnection)
  const connectionString = proxy.connectionString
  console.log(`
  INTILSCHOOL demo: http://localhost:${PORT}/login
  Barcha akkauntlar paroli: ${DEMO_PASSWORD}
    admin        — bosh administrator
    direktor     — ma’muriyat (STAFF)
    d.rahimova   — o‘qituvchi (matematika)
    b.nazarov    — o‘quvchi (9-A)
  Bu faqat demo: real_db ga tegilmaydi.
`)
  child = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)), '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: projectDirectory,
    // The demo admin is not asked to set up two-step login; the real site is.
    env: { ...process.env, LOCAL_DATABASE_URL: connectionString, SOXTA_DB_URL: '', MFA_ENCRYPTION_KEY: '' },
    stdio: 'inherit',
  })
  const stop = (signal) => { if (child && !child.killed) child.kill(signal) }
  process.on('SIGINT', () => stop('SIGINT'))
  process.on('SIGTERM', () => stop('SIGTERM'))
  process.exitCode = await new Promise((done, fail) => {
    child.once('error', fail)
    child.once('exit', (code) => done(code ?? 0))
  })
} finally {
  if (proxy) await proxy.close()
  await database.stop()
}
