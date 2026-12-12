import { lazy, Suspense, type ComponentType, type LazyExoticComponent } from "react"
import { Navigate, Route, Routes, useLocation } from "react-router-dom"

import { HOME_PATH, NAVIGATION, type NavLabelKey } from "@/app/navigation"
import { PAGE_LOADERS } from "@/app/page-loaders"
import { FullPageLoading, ProtectedRoute, PublicOnlyRoute, RoleGate } from "@/app/route-guards"
import { useAuth } from "@/auth/auth-context"
import { ConnectionErrorPage } from "@/components/shared/connection-error-page"
const AppShell = lazy(() => import("@/layout/app-shell").then((module) => ({ default: module.AppShell })))

const LoginPage = lazy(() => import("@/pages/login-page").then((module) => ({ default: module.LoginPage })))
const PublicSchoolPage = lazy(() => import('@/pages/public-school-page').then(module=>({default:module.PublicSchoolPage})))
// Visitor pages of the school site, open without signing in.
const PUBLIC_SECTIONS = ['/yangiliklar', '/ustozlar', '/reyting', '/dars-jadvali', '/togaraklar']
const ChangePasswordPage = lazy(() => import("@/pages/change-password-page").then((module) => ({ default: module.ChangePasswordPage })))

const PAGES = Object.fromEntries(
  Object.entries(PAGE_LOADERS).map(([key, load]) => [key, lazy(() => load().then((Component) => ({ default: Component })))]),
) as Record<NavLabelKey, LazyExoticComponent<ComponentType>>

export function AppRouter() {
  const { connectionError, user } = useAuth()
  const {pathname}=useLocation()
  const isPublicPage=pathname==='/'||PUBLIC_SECTIONS.includes(pathname)||pathname.startsWith('/yangiliklar/')
  if (connectionError && !isPublicPage) return <ConnectionErrorPage message={connectionError} />

  return (
    <Suspense fallback={<FullPageLoading />}>
      <Routes>
        <Route path="/" element={<PublicSchoolPage/>}/>
        <Route path="/yangiliklar/:id" element={<PublicSchoolPage/>}/>
        {PUBLIC_SECTIONS.map((path) => <Route key={path} path={path} element={<PublicSchoolPage/>}/>)}
        {!user && <Route path="/league" element={<Navigate to="/reyting" replace />} />}
        <Route path="/login" element={<PublicOnlyRoute><LoginPage /></PublicOnlyRoute>} />
        <Route element={<ProtectedRoute allowPasswordChange />}>
          <Route path="/change-password" element={<ChangePasswordPage />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            {NAVIGATION.flatMap((group) => group.items).map((item) => {
              const Page = PAGES[item.labelKey]
              return <Route key={item.path} path={item.path} element={<RoleGate item={item}><Page /></RoleGate>} />
            })}
          </Route>
        </Route>
        <Route path="*" element={<Navigate to={HOME_PATH} replace />} />
      </Routes>
    </Suspense>
  )
}
