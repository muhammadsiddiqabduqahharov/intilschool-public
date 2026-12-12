// Self-hosted backup: database (pg_dump custom format) + uploaded images (tar.gz).
// Run daily by deploy/intilschool-backup.timer and on demand from the admin "Backup" page.
//
//   node scripts/backup.mjs              database + images, then delete copies older than BACKUP_KEEP_DAYS
//
// Environment: MIGRATION_DATABASE_URL or DATABASE_URL (a direct connection, not PgBouncer),
// BACKUP_DIR (default /var/lib/intilschool/backups), MEDIA_DIR, BACKUP_KEEP_DAYS (default 14),
// PG_DUMP / PG_RESTORE (binary paths, default from PATH).
// Prints one JSON line with the result; exits non-zero on failure so systemd reports it.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'

const url = process.env.MIGRATION_DATABASE_URL || process.env.DATABASE_URL
const directory = process.env.BACKUP_DIR || '/var/lib/intilschool/backups'
const mediaDirectory = process.env.MEDIA_DIR
const keepDays = Math.max(1, Number(process.env.BACKUP_KEEP_DAYS) || 14)
const KEEP_AT_LEAST = 3
const LOCK_STALE_MS = 2 * 60 * 60 * 1000

if (!url) fail('DATABASE_URL o‘rnatilmagan.')

// The password goes to pg_dump through PG* variables, never the command line (visible in `ps`).
function connectionEnv(connection) {
  const parsed = new URL(connection)
  return {
    ...process.env,
    PGHOST: parsed.hostname || '127.0.0.1',
    PGPORT: parsed.port || '5432',
    PGUSER: decodeURIComponent(parsed.username),
    PGPASSWORD: decodeURIComponent(parsed.password),
    PGDATABASE: decodeURIComponent(parsed.pathname.slice(1)),
    PGSSLMODE: parsed.searchParams.get('sslmode') || process.env.PGSSLMODE || 'prefer',
  }
}

function run(command, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env, stdio: ['ignore', 'ignore', 'pipe'] })
    let errors = ''
    child.stderr.on('data', (chunk) => { errors += chunk })
    child.on('error', (error) => reject(new Error(error.code === 'ENOENT'
      // The usual cause on a fresh server: PostgreSQL's client tools are missing.
      ? `${command} dasturi topilmadi. Serverga PostgreSQL client (pg_dump, pg_restore) o‘rnating: sudo apt install postgresql-client`
      : `${command}: ${error.message}`)))
    child.on('close', (code) => code === 0 ? resolve() : reject(new Error(`${command} ${code}: ${errors.trim().slice(0, 400)}`)))
  })
}

function stamp(date = new Date()) {
  return date.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
}

function fail(message) {
  console.log(JSON.stringify({ ok: false, message }))
  process.exit(1)
}

async function acquireLock() {
  const lock = join(directory, '.backup.lock')
  try {
    const info = await stat(lock)
    if (Date.now() - info.mtimeMs < LOCK_STALE_MS) fail('Boshqa zaxira nusxa hozir olinmoqda. Birozdan keyin qayta urinib ko‘ring.')
    await rm(lock, { force: true })
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const handle = await open(lock, 'wx').catch(() => fail('Boshqa zaxira nusxa hozir olinmoqda. Birozdan keyin qayta urinib ko‘ring.'))
  await handle.close()
  return () => rm(lock, { force: true })
}

/** Old copies go, but the newest few always stay, even if the timer was off for weeks. */
async function prune(prefix, suffix) {
  const files = (await readdir(directory)).filter((name) => name.startsWith(prefix) && name.endsWith(suffix)).sort().reverse()
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000
  let removed = 0
  for (const name of files.slice(KEEP_AT_LEAST)) {
    const info = await stat(join(directory, name))
    if (info.mtimeMs < cutoff) { await rm(join(directory, name)); removed += 1 }
  }
  return removed
}

// Copies hold every password hash and personal record: owner-only.
process.umask(0o077)
await mkdir(directory, { recursive: true, mode: 0o700 })
const release = await acquireLock()
try {
  const name = `intilschool-${stamp()}`
  const env = connectionEnv(url)
  const database = join(directory, `${name}.dump`)
  // Tables carry forced row-level security (migration 0044); without
  // intil.hide_junior the policies pass every row, but pg_dump must allow them.
  await run(process.env.PG_DUMP || 'pg_dump', ['--format=custom', '--no-owner', '--enable-row-security', '--file', `${database}.partial`], env)
  // A copy only counts once pg_restore can read its table of contents.
  await run(process.env.PG_RESTORE || 'pg_restore', ['--list', `${database}.partial`], env)
  await rename(`${database}.partial`, database)

  let media = null
  if (mediaDirectory && existsSync(mediaDirectory)) {
    media = join(directory, `${name}-media.tar.gz`)
    await run('tar', ['-czf', `${media}.partial`, '-C', mediaDirectory, '.'], process.env)
    await rename(`${media}.partial`, media)
  }

  const removed = await prune('intilschool-', '.dump') + await prune('intilschool-', '-media.tar.gz')
  const size = (await stat(database)).size + (media ? (await stat(media)).size : 0)
  console.log(JSON.stringify({ ok: true, file: `${name}.dump`, media: media ? `${name}-media.tar.gz` : null, size, removed }))
} catch (error) {
  for (const name of (await readdir(directory)).filter((file) => file.endsWith('.partial'))) await rm(join(directory, name), { force: true })
  await release()
  fail(error.message)
}
await release()
