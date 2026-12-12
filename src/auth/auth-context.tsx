import { clearProtectedQueries } from "./query-privacy"
import { BACKGROUND_REQUEST_HEADER } from "../../shared/session-policy"
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { useQueryClient } from "@tanstack/react-query"

import { api, ApiError, AUTH_UNAUTHORIZED_EVENT, MAINTENANCE_MODE_EVENT } from "@/lib/api"
import { confirmedLogout } from "./confirmed-logout"
import { rememberSchool } from "@/components/school-selector"
import type { User } from "@/types"

import { tr } from "../../shared/text"
export type MaintenanceNotice = {
  enabled: boolean
  message: string
  startedAt: string | null
  updatedAt: string
}

type AuthContextValue = {
  user: User | null
  connectionError: string | null
  loading: boolean
  maintenance: MaintenanceNotice | null
  login: (username: string, password: string, otp?: string, schoolId?: string) => Promise<User>
  logout: () => Promise<void>
  refresh: () => Promise<void>
  retryMaintenance: () => Promise<void>
  openAdminLogin: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [connectionError,setConnectionError]=useState<string|null>(null)
  const [loading, setLoading] = useState(true)
  const [maintenance, setMaintenance] = useState<MaintenanceNotice | null>(null)

  useEffect(() => {
    function expireLocalSession() {
      // Never retain one user's protected query data for the next login.
      clearProtectedQueries(queryClient)
      setUser(null)
    }
    window.addEventListener(AUTH_UNAUTHORIZED_EVENT, expireLocalSession)
    return () => window.removeEventListener(AUTH_UNAUTHORIZED_EVENT, expireLocalSession)
  }, [queryClient])

  useEffect(() => {
    function enterMaintenance(event: Event) {
      clearProtectedQueries(queryClient)
      setUser(null)
      const detail = (event as CustomEvent<MaintenanceNotice>).detail
      setMaintenance(detail?.enabled ? detail : {
        enabled: true,
        message: tr("Platformada texnik ishlar olib borilmoqda."),
        startedAt: null,
        updatedAt: new Date().toISOString(),
      })
    }
    window.addEventListener(MAINTENANCE_MODE_EVENT, enterMaintenance)
    return () => window.removeEventListener(MAINTENANCE_MODE_EVENT, enterMaintenance)
  }, [queryClient])

  async function refresh(background = false, signal?: AbortSignal) {
    try {
      if (!background) {
        const result = await api<{ user: User | null; maintenance: MaintenanceNotice | null }>("/auth/session", { signal })
        if (signal?.aborted) return
        setConnectionError(null)
        if (result.maintenance?.enabled) {
          clearProtectedQueries(queryClient)
          setUser(null)
          setMaintenance(result.maintenance)
          return
        }
        if (!result.user) clearProtectedQueries(queryClient)
        setUser(previous => JSON.stringify(previous) === JSON.stringify(result.user) ? previous : result.user)
        setMaintenance(null)
        return
      }
      const result = await api<{ user: User }>("/auth/me", { signal, headers: { [BACKGROUND_REQUEST_HEADER]: "1" } })
      if (signal?.aborted) return
      setConnectionError(null)
      setUser(previous => JSON.stringify(previous) === JSON.stringify(result.user) ? previous : result.user)
      setMaintenance(null)
    } catch (error) {
      if (signal?.aborted) return
      if (error instanceof ApiError && error.code === "MAINTENANCE_MODE") {
        const detail = error.details as MaintenanceNotice | undefined
        setMaintenance(detail?.enabled ? detail : {
          enabled: true,
          message: error.message,
          startedAt: null,
          updatedAt: new Date().toISOString(),
        })
        clearProtectedQueries(queryClient)
        setUser(null)
        return
      }
      if (!(error instanceof ApiError) || error.status !== 401) throw error
      clearProtectedQueries(queryClient)
      setUser(null)
      const status = await api<{ maintenance: MaintenanceNotice }>("/maintenance/status", { signal })
      setMaintenance(status.maintenance.enabled ? status.maintenance : null)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    void refresh(false, controller.signal).catch(() => {
      if (!controller.signal.aborted) setConnectionError(tr("Serverga ulanib bo‘lmadi. Internetni tekshiring va qayta urinib ko‘ring."))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    let pending = false
    const check = async () => {
      if (pending || document.visibilityState !== "visible" || controller.signal.aborted) return
      pending = true
      try { await refresh(true, controller.signal) } catch { /* Keep the current page during a temporary outage. */ }
      finally { pending = false }
    }
    const timer = window.setInterval(() => void check(), 10_000)
    document.addEventListener("visibilitychange", check)
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", check) }
  }, [user?.id])

  const value = useMemo<AuthContextValue>(() => ({
    user,
    connectionError,
    loading,
    maintenance,
    async login(username, password, otp, schoolId) {
      const result = await api<{ user: User; schoolId?: string }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password, otp, ...(schoolId ? { schoolId } : {}) }),
      })
      // The server finds the school from the credentials; keep later requests there.
      if (result.schoolId) rememberSchool(result.schoolId)
      clearProtectedQueries(queryClient)
      setUser(result.user)
      setMaintenance(null)
      return result.user
    },
    async logout() {
      await confirmedLogout(
        () => api("/auth/logout", { method: "POST" }),
        (error) => error instanceof ApiError && error.status === 401,
        () => { clearProtectedQueries(queryClient); setUser(null) },
      )
    },
    refresh,
    async retryMaintenance() {
      const result = await api<{ maintenance: MaintenanceNotice }>("/maintenance/status")
      if (result.maintenance.enabled) {
        setMaintenance(result.maintenance)
        return
      }
      setMaintenance(null)
      await refresh()
    },
    openAdminLogin() {
      setMaintenance(null)
    },
  }), [connectionError, loading, maintenance, queryClient, user])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error(tr("useAuth must be used inside AuthProvider"))
  return value
}
