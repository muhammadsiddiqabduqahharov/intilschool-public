import { describe, expect, it } from 'vitest'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { localDatabaseUrl } from '../netlify/functions/database-config'

describe('real database startup safety', () => {
  it('prefers the explicit local connection and retains old test compatibility', () => {
    expect(localDatabaseUrl({ LOCAL_DATABASE_URL: 'local', SOXTA_DB_URL: 'test' })).toBe('local')
    expect(localDatabaseUrl({ SOXTA_DB_URL: 'test' })).toBe('test')
    expect(localDatabaseUrl({ SOXTA_DB_URL: '' })).toBeUndefined()
  })
  it('blocks local connection overrides in production', () => {
    expect(() => localDatabaseUrl({ LOCAL_DATABASE_URL: 'local', CONTEXT: 'production' })).toThrow()
    expect(() => localDatabaseUrl({ SOXTA_DB_URL: 'test', NODE_ENV: 'production' })).toThrow()
    expect(localDatabaseUrl({ NODE_ENV: 'production' })).toBeUndefined()
  })
  it.each(['clear-login-attempts.mjs'])('blocks legacy destructive command %s before opening a DB', (script) => {
    const result = spawnSync(process.execPath, [resolve('scripts', script), '--reset'], { encoding: 'utf8' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Haqiqiy baza')
  })
})
