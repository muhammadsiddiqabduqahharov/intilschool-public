// Disposable native PostgreSQL tests / production preview. Never uses .env.
import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { randomUUID } from 'node:crypto'
import postgres from 'postgres'
import bcrypt from 'bcryptjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const bin = process.env.PG_BIN || (existsSync('/usr/lib/postgresql/16/bin/initdb') ? '/usr/lib/postgresql/16/bin' : existsSync('/opt/homebrew/opt/postgresql@17/bin/initdb') ? '/opt/homebrew/opt/postgresql@17/bin' : '')
const executable = name => bin ? join(bin, name) : name
const preview = process.argv.includes('--preview')
const directory = await mkdtemp(join(tmpdir(), 'intil-native-test-'))
const probe = createServer()
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve))
const port = probe.address().port
await new Promise(resolve => probe.close(resolve))
const url = `postgres://intil_test@127.0.0.1:${port}/postgres`
let started = false, child
try {
  execFileSync(executable('initdb'), ['-D', directory, '-A', 'trust', '-U', 'intil_test'], { stdio: 'pipe' })
  execFileSync(executable('pg_ctl'), ['-D', directory, '-l', join(directory, 'server.log'), '-o', `-h 127.0.0.1 -p ${port} -k ${directory}`, 'start'], { stdio: 'pipe' })
  started = true
  const superSql = postgres(url, { max: 1, onnotice: () => {} })
  await superSql`CREATE ROLE intil_app WITH LOGIN CREATEDB NOSUPERUSER NOBYPASSRLS`
  await superSql.end()
  const appUrl = `postgres://intil_app@127.0.0.1:${port}/postgres`
  const env = { ...process.env, LOCAL_DATABASE_URL: '', SOXTA_DB_URL: '', DATABASE_URL: appUrl, SCHOOL_TEST_DATABASE_URL: appUrl, URL: '', SETUP_KEY: '', MFA_ENCRYPTION_KEY: '', NODE_ENV: 'test' }
  if (preview) {
    const sql = postgres(url, { max: 1, onnotice: () => {} })
    try {
      for (const file of (await readdir(join(root, 'netlify/database/migrations'))).filter(name => name.endsWith('.sql')).sort()) {
        await sql.begin(async tx => { await tx.unsafe(await readFile(join(root, 'netlify/database/migrations', file), 'utf8')) })
      }
      const hash = await bcrypt.hash('Qa!Audit2026V', 4)
      const ids = {}
      for (const [username, role] of [['admin','ADMIN'],['audit.staff','STAFF'],['audit.teacher','TEACHER'],['audit.student','STUDENT']]) {
        const id = randomUUID(); ids[role] = id
        await sql`INSERT INTO users(id,username,full_name,role,password_hash,must_change_password,is_super_admin,position,class_id,student_code)
          VALUES(${id},${username},${'Audit '+role},${role},${hash},FALSE,${role==='ADMIN'},${role==='STAFF'?'Direktor':null},${role==='STUDENT'?'10000000-0000-4000-8000-000000000001':null},${role==='STUDENT'?'AUDIT-1':null})`
      }
      await sql`INSERT INTO teacher_subjects(teacher_id,subject_id) VALUES(${ids.TEACHER},'20000000-0000-4000-8000-000000000001')`
      await sql`INSERT INTO timetable_entries(id,class_id,subject_id,teacher_id,weekday,time_slot_id,updated_by) VALUES(${randomUUID()},'10000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001',${ids.TEACHER},1,'30000000-0000-4000-8000-000000000001',${ids.ADMIN})`
    } finally { await sql.end() }
    console.log('Disposable preview: http://127.0.0.1:8017 — admin / audit.staff / audit.teacher / audit.student; password: Qa!Audit2026V')
    child = spawn(process.execPath, ['server/production.mjs'], { cwd: root, stdio: 'inherit', env: { ...env, NODE_ENV: 'production', WORKERS: '1', HOST: '127.0.0.1', PORT: '8017', MEDIA_DIR: join(directory, 'media') } })
  } else {
    const targets = process.argv.slice(2).filter(a => a !== '--preview')
    child = spawn(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...(targets.length ? targets : ['tests/schools.integration.test.ts'])], { cwd: root, stdio: 'inherit', env: { ...env, RUN_DB_TESTS: '1' } })
  }
  for (const signal of ['SIGINT','SIGTERM']) process.on(signal, () => child?.kill('SIGTERM'))
  process.exitCode = await new Promise((resolve, reject) => { child.once('error', reject); child.once('exit', code => resolve(code ?? 0)) })
} finally {
  if (started) execFileSync(executable('pg_ctl'), ['-D', directory, '-m', 'fast', 'stop'], { stdio: 'pipe' })
  await rm(directory, { recursive: true, force: true })
}
