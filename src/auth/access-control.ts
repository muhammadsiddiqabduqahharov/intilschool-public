import type { Role } from "@/types"

export const ADMIN_ONLY_ROLES = ["ADMIN"] as const satisfies readonly Role[]
export const MANAGEMENT_ROLES = ["ADMIN", "STAFF"] as const satisfies readonly Role[]
export const MANAGEMENT_VIEW_ROLES = ["ADMIN", "STAFF", "COORDINATOR"] as const satisfies readonly Role[]
export const AWARD_ROLES = ["ADMIN", "COORDINATOR"] as const satisfies readonly Role[]

export function hasRole(role: Role, allowedRoles: readonly Role[]) {
  return allowedRoles.includes(role)
}
