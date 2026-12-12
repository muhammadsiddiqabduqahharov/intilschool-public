import { translateServerText } from "@/i18n/runtime"
import { BACKGROUND_REQUEST_HEADER } from "../../shared/session-policy"
import { tr } from "../../shared/text"
export class ApiError extends Error {
  status: number
  code: string
  details?: unknown
  /** Form field the server rejected, when it names one. */
  field?: string

  constructor(message: string, status: number, code = "REQUEST_FAILED", details?: unknown, field?: string) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.details = details
    this.field = field
    Object.setPrototypeOf(this, ApiError.prototype)
  }
}

export function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) return error.message
  if (error instanceof Error && error.message) return error.message
  if (typeof error === "string" && error.length > 0) return error
  return fallback
}


let csrfToken = ""
let csrfRefresh: Promise<void> | null = null

export const AUTH_UNAUTHORIZED_EVENT = "intilschool:unauthorized"
export const MAINTENANCE_MODE_EVENT = "intilschool:maintenance"

function handleUnauthorized(response: Response) {
  if (response.status !== 401) return
  csrfToken = ""
  if (typeof window !== "undefined") window.dispatchEvent(new Event(AUTH_UNAUTHORIZED_EVENT))
}

function errorFromPayload(payload: any, status: number) {
  return new ApiError(
    translateServerText(payload?.error?.message ?? tr("So‘rov bajarilmadi. Qayta urinib ko‘ring.")),
    status,
    payload?.error?.code,
    payload?.maintenance ?? payload?.schools,
    typeof payload?.error?.field === "string" ? payload.error.field : undefined,
  )
}

function handleMaintenance(payload: any) {
  if (payload?.error?.code !== "MAINTENANCE_MODE" || typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(MAINTENANCE_MODE_EVENT, { detail: payload?.maintenance }))
}

async function refreshCsrfToken() {
  csrfRefresh ??= (async () => {
    const response = await timedFetch("/api/auth/me", { credentials: "same-origin" })
    handleUnauthorized(response)
    const payload = await response.json().catch(() => null)
    handleMaintenance(payload)
    if (!response.ok) {
      throw errorFromPayload(payload, response.status)
    }
    if (typeof payload?.csrfToken !== "string" || !payload.csrfToken) {
      throw new ApiError(tr("Xavfsizlik tokeni olinmadi. Sahifani yangilang."), 500, "CSRF_TOKEN_MISSING")
    }
    csrfToken = payload.csrfToken
  })().finally(() => {
    csrfRefresh = null
  })
  return csrfRefresh
}

function requiresCsrf(path: string, method: string) {
  return !["GET", "HEAD", "OPTIONS"].includes(method)
    && path !== "/auth/login"
    && path !== "/setup/initialize"
}

async function request<T>(path: string, options: RequestInit, retryInvalidCsrf: boolean): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase()
  const csrfRequired = requiresCsrf(path, method)
  if (csrfRequired && !csrfToken) await refreshCsrfToken()

  const headers = new Headers(options.headers)
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json")
  if (csrfRequired) headers.set("X-CSRF-Token", csrfToken)

  const response = await timedFetch(`/api${path}`, {
    credentials: "same-origin",
    ...options,
    headers,
  })
  handleUnauthorized(response)
  const contentType = response.headers.get("content-type") ?? ""
  const payload = contentType.includes("application/json") ? await response.json() : null
  // Confirmations such as "Sertifikat tasdiqlandi va 65 XP qo‘shildi." arrive in Uzbek; show them in the chosen language.
  if (payload && typeof payload === "object" && typeof payload.message === "string") payload.message = translateServerText(payload.message)
  handleMaintenance(payload)
  if (typeof payload?.csrfToken === "string") csrfToken = payload.csrfToken
  if (!response.ok) {
    if (csrfRequired && retryInvalidCsrf && response.status === 403 && payload?.error?.code === "INVALID_CSRF") {
      csrfToken = ""
      await refreshCsrfToken()
      return request<T>(path, options, false)
    }
    throw errorFromPayload(payload, response.status)
  }
  return payload as T
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  return request<T>(path, options, true)
}

/** For automatic refreshes: the server must not treat polling as the person being active. */
export function backgroundApi<T>(path: string): Promise<T> {
  return request<T>(path, { headers: { [BACKGROUND_REQUEST_HEADER]: "1" } }, true)
}

export async function downloadExport(path: string, fallbackName = "export.csv") {
  const response = await timedFetch(path.startsWith("/api") ? path : `/api${path}`, { credentials: "same-origin" })
  handleUnauthorized(response)
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new ApiError(payload?.error?.message ?? tr("Eksport yuklanmadi."), response.status, payload?.error?.code)
  }
  const blob = await response.blob()
  const disposition = response.headers.get("content-disposition") ?? ""
  const fileName = disposition.match(/filename="([^"]+)"/)?.[1] ?? fallbackName
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  URL.revokeObjectURL(url)
}

export async function downloadOperationalExport() {
  return downloadExport("/backups/export", "intilschool-export.json")
}

async function timedFetch(url:string,options:RequestInit={}){
  // Bulk password issuing changes every account before it answers; giving up early would lose the only copy of the list.
  const timeout=AbortSignal.timeout(url.includes('/backups/') || url.endsWith('/staff-credentials') || url.endsWith('/credentials') ? 180000 : url === '/api/auth/me' || url === '/api/auth/session' || url === '/api/maintenance/status' ? 10000 : 30000)
  try{return await fetch(url,{...options,signal:options.signal?AbortSignal.any([options.signal,timeout]):timeout})}
  catch(error){if(timeout.aborted)throw new ApiError(tr("Server javob bermadi. Qayta urinib ko‘ring."),408,'TIMEOUT');throw error}
}
