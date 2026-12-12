import { inPrimarySchool } from "./school-scope"
import { db, json, type Role } from "./server"
import type { TransactionSql } from 'postgres'

export type MaintenanceState = {
  global?: boolean
  enabled: boolean
  message: string
  startedAt: string | null
  updatedAt: string
}

const DEFAULT_MESSAGE = "Platformada rejalashtirilgan texnik ishlar olib borilmoqda. Iltimos, birozdan keyin qayta urinib ko‘ring."


export function canAccessDuringMaintenance(role: Role, enabled: boolean, global = false, isGlobalAdmin = false) {
  return !enabled || (global ? isGlobalAdmin : role === "ADMIN")
}

export async function getMaintenanceState(_options: { fresh?: boolean } = {}): Promise<MaintenanceState> {

  const primary = inPrimarySchool(() => db())
  const [ready] = await primary`SELECT to_regclass('public.global_platform_settings') IS NOT NULL AS ready`
  if (ready.ready) {
    const [global] = await primary`SELECT * FROM global_platform_settings WHERE singleton=TRUE`
    if (global?.maintenance_enabled) return { global: true, enabled: true, message: String(global.maintenance_message), startedAt: global.maintenance_started_at ? new Date(global.maintenance_started_at).toISOString() : null, updatedAt: new Date(global.updated_at).toISOString() }
  }
  const sql = db()
  const [row] = await sql`
    SELECT maintenance_enabled, maintenance_message, maintenance_started_at, updated_at
    FROM platform_settings
    WHERE singleton = TRUE
    LIMIT 1
  `
  const value: MaintenanceState = row ? {
    enabled: Boolean(row.maintenance_enabled),
    message: String(row.maintenance_message || DEFAULT_MESSAGE),
    startedAt: row.maintenance_started_at ? new Date(String(row.maintenance_started_at)).toISOString() : null,
    updatedAt: new Date(String(row.updated_at)).toISOString(),
  } : {
    enabled: false,
    message: DEFAULT_MESSAGE,
    startedAt: null,
    updatedAt: new Date().toISOString(),
  }
  return value
}

export async function setMaintenanceState(input: { enabled: boolean; message: string; actorId: string }, sql: TransactionSql | ReturnType<typeof db> = db()) {
  await sql`
    INSERT INTO platform_settings (
      singleton, maintenance_enabled, maintenance_message, maintenance_started_at, updated_by, updated_at
    ) VALUES (
      TRUE, ${input.enabled}, ${input.message}, ${input.enabled ? new Date() : null}, ${input.actorId}, NOW()
    )
    ON CONFLICT (singleton) DO UPDATE SET
      maintenance_enabled = EXCLUDED.maintenance_enabled,
      maintenance_message = EXCLUDED.maintenance_message,
      maintenance_started_at = CASE
        WHEN EXCLUDED.maintenance_enabled THEN COALESCE(platform_settings.maintenance_started_at, NOW())
        ELSE NULL
      END,
      updated_by = EXCLUDED.updated_by,
      updated_at = NOW()
  `
}

export function maintenanceResponse(state: MaintenanceState) {
  return json({
    error: {
      code: "MAINTENANCE_MODE",
      message: state.message,
    },
    maintenance: state,
  }, {
    status: 503,
    headers: { "Retry-After": "60" },
  })
}

export async function maintenanceStatus() {
  const state = await getMaintenanceState()
  return json({ maintenance: state })
}
