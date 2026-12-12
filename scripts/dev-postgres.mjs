// Runs the site against a real PostgreSQL (DATABASE_URL in .env) instead of the
// embedded local database. Multi-school mode needs this: each school lives in its
// own schema, which the embedded engine cannot keep apart.
//
//   npm run dev:pg
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import postgres from 'postgres'

const projectDirectory = fileURLToPath(new URL('..', import.meta.url))
const PORT = 8000

function fromEnvFile(name) {
  try {
    const line = readFileSync(new URL('../.env', import.meta.url), 'utf8').split('\n').find((row) => row.startsWith(`${name}=`))
    return line ? line.slice(name.length + 1).trim().replace(/^["']|["']$/g, '') : ''
  } catch {
    return ''
  }
}

const url = process.env.DATABASE_URL || fromEnvFile('DATABASE_URL')
if (!url) {
  console.error('DATABASE_URL topilmadi. .env fayliga PostgreSQL ulanishini yozing.')
  process.exit(1)
}

// Fail before the browser opens, not on the first request.
const sql = postgres(url, { max: 1, connect_timeout: 5, onnotice: () => {} })
try {
  const [row] = await sql`SELECT current_database() AS name, (SELECT count(*) FROM users)::int AS users`
  console.log(`PostgreSQL: ${row.name} — ${row.users} ta foydalanuvchi`)
} catch (error) {
  console.error('PostgreSQL ga ulanib bo‘lmadi:', error.message)
  process.exit(1)
} finally {
  await sql.end({ timeout: 5 }).catch(() => {})
}

const child = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url)),
  '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
  cwd: projectDirectory,
  stdio: 'inherit',
  env: { ...process.env, DATABASE_URL: url, LOCAL_DATABASE_URL: '', SOXTA_DB_URL: '' },
})
console.log(`INTILSCHOOL (PostgreSQL): http://127.0.0.1:${PORT}`)
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
child.on('exit', (code) => process.exit(code ?? 0))
