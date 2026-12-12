import { schoolRequest } from "./school-handlers"
import type { Config, Context } from "@netlify/functions"

import { isDirectBrowserNavigation, isPublicApiRequest } from "./access-policy"
import { canAccessDuringMaintenance, getMaintenanceState, maintenanceResponse } from "./maintenance"
import { matchRoute } from "./routes"
import { AccessError, failure, getSession, hardenApiResponse, json } from "./server"

/**
 * Upper bound for any request body. The largest legitimate payloads are a
 * 1.3 MB image sent as a data URL (≈1.8 MB of JSON) and a 700 KB recovery
 * chunk. Handlers keep their own tighter limits; this stops oversized bodies
 * before a session lookup or JSON parse can spend memory on them.
 */
export const MAX_BODY_BYTES = 4 * 1024 * 1024

function routePath(request: Request) {
  return new URL(request.url).pathname
    .replace(/^\/\.netlify\/functions\/api/, "")
    .replace(/^\/api/, "") || "/"
}

export function exceedsBodyLimit(request: Request, limit = MAX_BODY_BYTES) {
  const declared = request.headers.get("content-length")
  if (declared == null) return false
  const bytes = Number(declared)
  return !Number.isFinite(bytes) || bytes < 0 || bytes > limit
}

// Content-Length can be absent or false. Count the stream before any handler
export async function boundedRequest(request: Request, limit = MAX_BODY_BYTES) {
  const method = request.method.toUpperCase()
  if (method === "GET" || method === "HEAD" || !request.body) return request
  if (exceedsBodyLimit(request, limit)) throw new AccessError(413, "PAYLOAD_TOO_LARGE", "So‘rov hajmi ruxsat etilganidan katta.")
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > limit) {
        void reader.cancel().catch(() => {})
        throw new AccessError(413, "PAYLOAD_TOO_LARGE", "So‘rov hajmi ruxsat etilganidan katta.")
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return new Request(request.url, {
    method,
    headers: request.headers,
    body: Buffer.concat(chunks),
  } as RequestInit)
}

async function dispatch(request: Request, context: Context) {
  const path = routePath(request)
  const method = request.method.toUpperCase()

  try {
    if (method === "OPTIONS") return new Response(null, { status: 204 })
    if (exceedsBodyLimit(request)) return failure(413, "So‘rov hajmi ruxsat etilganidan katta.", "PAYLOAD_TOO_LARGE")

    // Fail closed before routing. Individual handlers still enforce roles,
    // mandatory password changes and CSRF; this gate guarantees that an API
    // added in the future cannot accidentally become public.
    const isPublic = isPublicApiRequest(path, method)
    const session = isPublic ? null : await getSession(request)
    if (!isPublic && !session) {
      // A person who types a protected API URL into the address bar should
      // land on the login screen. Programmatic fetches keep the correct 401
      // contract so the SPA can clear stale sessions safely.
      if (isDirectBrowserNavigation(request)) return Response.redirect(new URL("/login", request.url), 302)
      return failure(401, "Tizimga qayta kiring.", "UNAUTHENTICATED")
    }
    // Signing out stays available to everyone: refusing it would strand a
    // non-administrator with a live session they cannot end.
    if (session && !(path === "/auth/logout" && method === "POST")) {
      const maintenance = await getMaintenanceState()
      if (!canAccessDuringMaintenance(session.user.role, maintenance.enabled, maintenance.global, session.user.isGlobalAdmin)) {
        return await maintenanceResponse(maintenance)
      }
    }

    const route = matchRoute(path, method)
    if (route.kind === "found") {
      const response = await route.handler(request, context, route.params)
      if (response) return response
      console.error("INTILSCHOOL API handler returned no response", { path, method })
      return failure(500, "Kutilmagan xatolik yuz berdi. Qayta urinib ko‘ring.", "INTERNAL_ERROR")
    }
    if (route.kind === "method-not-allowed") {
      return json(
        { error: { code: "METHOD_NOT_ALLOWED", message: "Bu manzil uchun so‘rov usuli ruxsat etilmagan." } },
        { status: 405, headers: { Allow: route.allow.join(", ") } },
      )
    }
    return failure(404, "API manzili topilmadi.", "NOT_FOUND")
  } catch (error) {
    if ((error as Error).message === "FUTURE_SUBSTITUTION_CONFLICT") return failure(409, "Kelajakdagi o‘rinbosarlik bilan to‘qnashuv. Avval o‘rinbosarni yangilang.", "SUBSTITUTION_CONFLICT")
    if (error instanceof AccessError) return failure(error.status, error.message, error.code)
    if ((error as Error).message === "INACTIVE_SUBJECT") return failure(409, "Bu fan nofaol. Avval fanlar bo‘limida uni faollashtiring.", "INACTIVE_SUBJECT")
    console.error("INTILSCHOOL API error", { path, method, error })
    return failure(500, "Kutilmagan xatolik yuz berdi. Qayta urinib ko‘ring.", "INTERNAL_ERROR")
  }
}

export default async function handler(request: Request, context: Context) {
  let bounded: Request
  try {
    bounded = await boundedRequest(request)
  } catch (error) {
    if (error instanceof AccessError) return hardenApiResponse(failure(error.status, error.message, error.code))
    return hardenApiResponse(failure(400, "So‘rovni o‘qib bo‘lmadi.", "INVALID_BODY"))
  }
  try {
    return hardenApiResponse(await schoolRequest(bounded, () => dispatch(bounded, context), context))
  } catch (error) {
    if (error instanceof AccessError) return hardenApiResponse(failure(error.status, error.message, error.code))
    console.error("INTILSCHOOL school routing error", { path: routePath(request), method: request.method, error })
    return hardenApiResponse(failure(500, "Kutilmagan xatolik yuz berdi. Qayta urinib ko‘ring.", "INTERNAL_ERROR"))
  }
}

export const config: Config = {
  path: "/api/*",
}

