// Applies netlify/database/migrations to a self-hosted PostgreSQL (DATABASE_URL).
// Uses the same tracking table as Netlify DB (netlify.migrations), so a database
// copied from Netlify continues exactly where it stopped.
//
//   DATABASE_URL=postgres://… npm run db:migrate            apply pending migrations
//   DATABASE_URL=postgres://… npm run db:migrate -- --dry   list pending, change nothing
//
// Take a backup first (pg_dump). Each migration runs in its own transaction.
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import postgres from 'postgres'

const url = process.env.DATABASE_URL
if (!url) {
  console.error('DATABASE_URL o‘rnatilmagan.')
  process.exit(1)
}
const dry = process.argv.includes('--dry')
const directory = fileURLToPath(new URL('../netlify/database/migrations', import.meta.url))
// Migrations need a direct connection: PgBouncer in transaction mode cannot hold the lock.
const sql = postgres(process.env.MIGRATION_DATABASE_URL || url, { max: 1, onnotice: () => {} })

try {
  if (!dry) {
    // Acquire the lock before creating the tracking table as well.
    await sql`SELECT pg_advisory_lock(hashtext('intilschool-migrations'))`
    await sql`CREATE SCHEMA IF NOT EXISTS netlify`
    await sql`CREATE TABLE IF NOT EXISTS netlify.migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`
  }
  const files = (await readdir(directory)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort()
  const [tracking] = await sql`SELECT to_regclass('netlify.migrations') IS NOT NULL AS ready`
  const applied = new Set(tracking.ready ? (await sql`SELECT name FROM netlify.migrations`).map((row) => row.name) : [])
  const pending = files.filter((file) => !applied.has(file.slice(0, -4)))
  if (pending.length === 0) console.log('Barcha migratsiyalar qo‘llangan.')
  for (const file of pending) {
    const name = file.slice(0, -4)
    if (dry) { console.log(`kutilmoqda: ${name}`); continue }
    const text = await readFile(join(directory, file), 'utf8')
    await sql.begin(async (tx) => {
      await tx.unsafe(text)
      await tx`INSERT INTO netlify.migrations (name) VALUES (${name})`
    })
    console.log(`qo‘llandi: ${name}`)
  }
  const [registry] = await sql`SELECT to_regclass('public.school_registry') IS NOT NULL AS ready`
  if (registry.ready) {
    const schools = await sql`SELECT schema_name FROM school_registry WHERE schema_name <> 'public'`
    for (const school of schools) {
      const schema = school.schema_name
      if (!/^school_[a-f0-9]{32}$/.test(schema)) throw new Error('Invalid school schema')
      const applied = new Set((await sql.unsafe(`SELECT name FROM ${schema}.school_migrations`)).map(row => row.name))
      for (const file of files.filter(file => !applied.has(file))) {
        if (dry) { console.log(`${schema}: ${file}`); continue }
        const text = (await readFile(join(directory, file), 'utf8')).replaceAll("'public'::regnamespace", 'current_schema()::regnamespace').replaceAll("'public.", `'${schema}.`)
        await sql.begin(async tx => {
          await tx.unsafe(`SET LOCAL search_path TO ${schema},pg_catalog`)
          await tx.unsafe(text)
          await tx`INSERT INTO school_migrations(name) VALUES(${file})`
        })
      }
    }
  }

} catch (error) {
  console.error('Migratsiya to‘xtadi — bu migratsiyaning o‘zgarishlari bekor qilindi:', error.message)
  process.exitCode = 1
} finally {
  if (!dry) await sql`SELECT pg_advisory_unlock(hashtext('intilschool-migrations'))`.catch(() => {})
  await sql.end()
}
