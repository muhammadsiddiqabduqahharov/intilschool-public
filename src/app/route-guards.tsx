import type { ReactNode } from "react"
import { Navigate, Outlet, useLocation } from "react-router-dom"

import { HOME_PATH, canSee, type NavItem } from "@/app/navigation"
import { useAuth } from "@/auth/auth-context"
import { safeReturnPath } from "@/auth/navigation"
import { LoadingBlock } from "@/components/shared/states"
import { MaintenancePage } from "@/pages/maintenance-page"

export function FullPageLoading() {
  return (
    <div className="grid min-h-svh place-items-center bg-background p-4">
      <div className="w-full max-w-sm"><LoadingBlock /></div>
    </div>
  )
}

/** Signed-in area. Enforces maintenance and mandatory password change. */
export function ProtectedRoute({ allowPasswordChange = false }: { allowPasswordChange?: boolean }) {
  const { user, loading, maintenance } = useAuth()
  const location = useLocation()
  if (loading) return <FullPageLoading />
  if (maintenance) return <MaintenancePage />
  if (!user) {
    const from = safeReturnPath(`${location.pathname}${location.search}${location.hash}`)
    return <Navigate to="/login" replace state={{ from }} />
  }
  if (user.mustChangePassword && !allowPasswordChange) return <Navigate to="/change-password" replace />
  if (!user.mustChangePassword && allowPasswordChange) return <Navigate to={HOME_PATH} replace />
  return <Outlet />
}

/** Renders a page only for roles its navigation entry allows. The API enforces the same rule. */
export function RoleGate({ item, children }: { item: NavItem; children: ReactNode }) {
  const { user } = useAuth()
  return user && canSee(item, user.role) ? children : <Navigate to={HOME_PATH} replace />
}

export function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { user, loading, maintenance } = useAuth()
  const location = useLocation()
  if (loading) return <FullPageLoading />
  if (maintenance) return <MaintenancePage />
  if (user) {
    const from = safeReturnPath((location.state as { from?: unknown } | null)?.from)
    return <Navigate to={user.mustChangePassword ? "/change-password" : from} replace />
  }
  return children
}
