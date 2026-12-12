import type { Role } from "./server"

type ResultViewer = {
  id: string
  role: Role
}

/**
 * Personal XP, achievements and staff recognition are private by default.
 * School management can inspect them for administration; every other role can
 * only inspect the record that belongs to the active session.
 */
export function canViewPersonalResults(viewer: ResultViewer, targetUserId: string) {
  return viewer.id === targetUserId || viewer.role === "ADMIN" || viewer.role === "STAFF" || viewer.role === "COORDINATOR"
}

