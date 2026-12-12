import type { TransactionSql } from "postgres"
import { PRIMARY_SCHOOL_ID } from "./school-scope"

const SCHEMA_NAME_RE = /^(public|school_[a-f0-9]{32})$/

export async function usernameTakenAcrossSchools(
  tx: TransactionSql,
  username: string,
  currentSchema: string,
  excludeUserId?: string,
) {
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`school-user:${username}`}, 0))`
  const [registry] = await tx`SELECT to_regclass('public.school_registry') IS NOT NULL AS ready`
  if (!registry?.ready) {
    const existing = excludeUserId
      ? await tx.unsafe(`SELECT 1 FROM users WHERE username = $1 AND id <> $2 LIMIT 1`, [username, excludeUserId])
      : await tx.unsafe(`SELECT 1 FROM users WHERE username = $1 LIMIT 1`, [username])
    return existing.length > 0
  }
  const schools = await tx`SELECT schema_name FROM public.school_registry`
  for (const row of schools) {
    const schema = String(row.schema_name)
    if (!SCHEMA_NAME_RE.test(schema)) throw new Error("Invalid school schema")
    const isCurrent = schema === currentSchema && Boolean(excludeUserId)
    const rows = isCurrent && excludeUserId
      ? await tx.unsafe(`SELECT 1 FROM ${schema}.users WHERE username = $1 AND id <> $2 LIMIT 1`, [username, excludeUserId])
      : await tx.unsafe(`SELECT 1 FROM ${schema}.users WHERE username = $1 LIMIT 1`, [username])
    if (rows.length > 0) return true
  }
  return false
}

export async function loginPrefixTaken(tx: TransactionSql, loginPrefix: string, excludeSchoolId?: string) {
  const clean = loginPrefix.trim().toLowerCase()
  if (!clean) return false
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${`school-prefix:${clean}`}, 0))`
  const [registry] = await tx`SELECT to_regclass('public.school_registry') IS NOT NULL AS ready`
  if (!registry?.ready) return false
  const exclude = excludeSchoolId ?? PRIMARY_SCHOOL_ID
  const rows = excludeSchoolId
    ? await tx`SELECT 1 FROM public.school_registry WHERE lower(login_prefix) = ${clean} AND id <> ${exclude} LIMIT 1`
    : await tx`SELECT 1 FROM public.school_registry WHERE lower(login_prefix) = ${clean} LIMIT 1`
  return rows.length > 0
}
