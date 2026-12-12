export function localDatabaseUrl(env: Record<string, string | undefined> = process.env) {
  const url = env.LOCAL_DATABASE_URL || env.SOXTA_DB_URL || undefined
  if (url && (env.CONTEXT === 'production' || env.NODE_ENV === 'production')) {
    throw new Error('Productionda lokal database override ishlatilmaydi.')
  }
  return url
}

/**
 * Self-hosted deployments (a Linux server rather than Netlify) point at their
 * own PostgreSQL through DATABASE_URL — ideally a PgBouncer in front of it.
 */
export function selfHostedDatabaseUrl(env: Record<string, string | undefined> = process.env) {
  return env.DATABASE_URL || undefined
}

/**
 * Connections per process. Netlify runs many small function instances, so 4
 * each is plenty; one long-lived server process per CPU core needs more, but
 * the total across processes must stay under PostgreSQL's (or PgBouncer's) limit.
 */
export function databasePoolMax(env: Record<string, string | undefined> = process.env) {
  const configured = Number(env.DB_POOL_MAX)
  if (Number.isInteger(configured) && configured >= 1 && configured <= 200) return configured
  return env.DATABASE_URL ? 10 : 4
}
