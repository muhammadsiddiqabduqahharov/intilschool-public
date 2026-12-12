import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { NetlifyDB } from '@netlify/database-dev'
import { db } from '../netlify/functions/server'
// @ts-expect-error plain ESM helper
import { startSerialDatabaseProxy } from '../scripts/serial-database-proxy.mjs'
import { schoolScope } from '../netlify/functions/school-scope'

describe.skipIf(process.env.RUN_DB_TESTS !== '1')('local school schema isolation', () => {
  let database: NetlifyDB
  let proxy: { connectionString: string; close: () => Promise<void> }
  const scope = <T>(work: () => T) => schoolScope.run({ id: 'test', schema: 'school_test' }, work)
  beforeAll(async () => {
    vi.stubEnv('LOCAL_DATABASE_URL', '')
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), 'intil-school-schema-')), logger: () => {} })
    proxy = await startSerialDatabaseProxy(await database.start())
    vi.stubEnv('SOXTA_DB_URL', proxy.connectionString)
    await database.query('CREATE SCHEMA school_test')
  }, 120000)
  afterAll(async () => { await scope(() => db().end()); await db().end(); await proxy?.close(); await database?.stop(); vi.unstubAllEnvs() })
  it('isolates concurrent tenant and primary operations on the embedded bridge', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, (_, i) => i % 2
      ? scope(() => db()`SELECT current_schema() AS schema`)
      : db()`SELECT current_schema() AS schema`))
    results.forEach(([row], i) => expect(row.schema).toBe(i % 2 ? 'school_test' : 'public'))
    await scope(() => db().begin(async tx => {
      expect((await tx`SELECT current_schema() AS schema`)[0].schema).toBe('school_test')
      await tx`CREATE TABLE isolation_check(value int)`
      await tx`INSERT INTO isolation_check VALUES(7)`
    }))
    expect((await scope(() => db()`SELECT value FROM isolation_check`))[0].value).toBe(7)
    expect((await db()`SELECT to_regclass('isolation_check') AS relation`)[0].relation).toBeNull()
  })
  it('does not create migration bookkeeping in dry mode', async () => {
    // NetlifyDB creates its own empty tracker on startup; simulate a fresh
    // PostgreSQL database without any migration bookkeeping.
    await db()`DROP TABLE netlify.migrations`
    const result = await promisify(execFile)(process.execPath, ['scripts/migrate.mjs', '--dry'], {
      env: { ...process.env, DATABASE_URL: process.env.SOXTA_DB_URL!, MIGRATION_DATABASE_URL: '' },
    })
    expect(result.stdout).toContain('kutilmoqda: 0001_initial_school_platform')
    const [row] = await db()`SELECT to_regclass('netlify.migrations') AS tracking`
    expect(row.tracking).toBeNull()
  })
})
