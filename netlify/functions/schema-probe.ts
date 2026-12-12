import { currentSchool } from "./school-scope"
import type { TransactionSql } from "postgres"

import { db } from "./server"

const presentTables = new Set<string>()

/**
 * The local school database is never migrated automatically, so optional
 * tables from later migrations may be missing. Querying one aborts the whole
 * request (and any transaction it is in), so ask first. Only presence is
 * cached: once a migration is applied the feature starts working without a
 * restart.
 */
export async function hasTable(name: string, sql: TransactionSql | ReturnType<typeof db> = db()) {
  const key = `${currentSchool().id}:${name}`
  if (presentTables.has(key)) return true
  const [row] = await sql`SELECT to_regclass(${name}) IS NOT NULL AS present`
  if (row?.present) presentTables.add(key)
  return Boolean(row?.present)
}
