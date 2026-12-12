// Sets the chief administrator's password directly in the database, for the case
// where nobody can sign in any more. Everyday changes belong in the site itself.
//
//   DATABASE_URL=postgres://… ADMIN_PASSWORD='…' node scripts/change-admin-password.mjs
//   … ADMIN_USERNAME=boshqa_login   to change another administrator
//
// The password is read from the environment, never from the command line, so it
// does not end up in the shell history or in `ps`.
import bcrypt from 'bcryptjs'
import postgres from 'postgres'
import { readFileSync } from 'node:fs'

function fromEnvFile(name) {
  try {
    const line = readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n').find((row) => row.startsWith(`${name}=`))
    return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, '') : ''
  } catch {
    return ''
  }
}

const url = process.env.DATABASE_URL || fromEnvFile('DATABASE_URL')
const username = (process.env.ADMIN_USERNAME || 'admin').toLowerCase()
const password = process.env.ADMIN_PASSWORD || ''
if (!url) { console.error('DATABASE_URL topilmadi.'); process.exit(1) }
if (!password) { console.error('ADMIN_PASSWORD o‘rnatilmagan.'); process.exit(1) }

// Same rule the site enforces: 12+ characters with upper, lower, digit and symbol.
const strong = password.length >= 12 && new TextEncoder().encode(password).byteLength <= 72
  && /[a-z]/.test(password) && /[A-Z]/.test(password) && /\d/.test(password) && /[^\w\s]/.test(password)
if (!strong) {
  console.error('Parol talabga javob bermaydi: kamida 12 belgi, katta-kichik harf, raqam va maxsus belgi.')
  process.exit(1)
}

const sql = postgres(url, { max: 1, onnotice: () => {} })
try {
  const hash = await bcrypt.hash(password, 12)
  const rows = await sql`UPDATE users SET password_hash=${hash}, must_change_password=FALSE, updated_at=NOW()
    WHERE username=${username} AND role='ADMIN' AND archived_at IS NULL RETURNING full_name`
  if (rows.length === 0) { console.error(`"${username}" administratori topilmadi.`); process.exitCode = 1 }
  else {
    // Old sessions keep the old password's trust, so they end here.
    await sql`DELETE FROM sessions WHERE user_id=(SELECT id FROM users WHERE username=${username})`
    console.log(`${rows[0].full_name} paroli yangilandi. Barcha ochiq seanslar yopildi.`)
  }
} finally {
  await sql.end({ timeout: 5 }).catch(() => {})
}
