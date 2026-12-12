import { createHash } from "node:crypto"
import { currentSchool } from "./school-scope"
/**
 * A small per-process cache for heavy, read-mostly answers that many people
 * request at once (rankings, reference data). Concurrent misses for the same
 * key share one database query instead of stampeding the database.
 * Only use it for data where a few seconds of staleness is acceptable.
 * In multi-worker cluster mode, invalidations are also broadcast via IPC so
 * sibling workers drop matching keys immediately.
 */
type Entry = { expires: number; value: unknown }

const entries = new Map<string, Entry>()
const inflight = new Map<string, Promise<unknown>>()
const MAX_ENTRIES = 500
const CACHE_SYNC_MSG = "intilschool:cache-invalidate"
const LISTENER_KEY = Symbol.for("intilschool.responseCacheClusterListener")

function clearLocalCache(schoolId: string, prefix = "") {
  const fullPrefix = `${schoolId}:${prefix}`
  for (const key of entries.keys()) if (key.startsWith(fullPrefix)) entries.delete(key)
  for (const key of inflight.keys()) if (key.startsWith(fullPrefix)) inflight.delete(key)
}

const g = globalThis as Record<symbol, boolean | undefined>
if (!g[LISTENER_KEY] && typeof process !== "undefined" && typeof process.on === "function") {
  g[LISTENER_KEY] = true
  process.on("message", (msg: unknown) => {
    if (!msg || typeof msg !== "object") return
    const record = msg as { type?: unknown; schoolId?: unknown; prefix?: unknown }
    if (record.type === CACHE_SYNC_MSG && typeof record.schoolId === "string") {
      clearLocalCache(record.schoolId, typeof record.prefix === "string" ? record.prefix : "")
    }
  })
}

export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  key = `${currentSchool().id}:${key}`
  const now = Date.now()
  const hit = entries.get(key)
  if (hit && hit.expires > now) return hit.value as T
  const running = inflight.get(key)
  if (running) return running as Promise<T>
  const pending = load()
    .then((value) => {
      // A write may invalidate this load while the query is still running.
      if (inflight.get(key) === pending) {
        if (entries.size >= MAX_ENTRIES) entries.delete(entries.keys().next().value!)
        entries.set(key, { expires: Date.now() + ttlMs, value })
      }
      return value
    })
    .finally(() => { if (inflight.get(key) === pending) inflight.delete(key) })
  inflight.set(key, pending)
  return pending
}

export function invalidateCache(prefix = "", schoolId = currentSchool().id) {
  clearLocalCache(schoolId, prefix)
  if (typeof process !== "undefined" && typeof process.send === "function") {
    try {
      process.send({ type: CACHE_SYNC_MSG, schoolId, prefix })
    } catch {
      // Ignore closed IPC channels during worker shutdown.
    }
  }
}

export function invalidateLeagueCache(schoolId = currentSchool().id) {
  invalidateCache("league:", schoolId)
  invalidateCache("public-league:", schoolId)
  invalidateCache("public-active-months:", schoolId)
  invalidateCache("public-site", schoolId)
}

const PUBLIC_CACHE_HEADERS = {
  "Cache-Control": "private, max-age=0, must-revalidate",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
} as const

export function etagMatches(header: string | null | undefined, etag: string): boolean {
  if (!header) return false
  const clean = etag.replace(/^W\//i, "").trim()
  return header.split(",").some((part) => {
    const token = part.trim()
    return token === "*" || token.replace(/^W\//i, "") === clean
  })
}

export function etagJsonResponse(request: Request | undefined, payload: unknown, headers: Record<string, string> = {}) {
  const body = JSON.stringify(payload)
  const etag = `"${createHash("sha1").update(body).digest("base64url")}"`
  const baseHeaders = { "Content-Type": "application/json; charset=utf-8", ETag: etag, ...PUBLIC_CACHE_HEADERS, ...headers }
  if (etagMatches(request?.headers.get("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers: baseHeaders })
  }
  return new Response(body, { status: 200, headers: baseHeaders })
}

export async function cachedJsonResponse<T>(
  request: Request | undefined,
  key: string,
  ttlMs: number,
  load: () => Promise<T>,
  headers: Record<string, string> = {},
): Promise<Response> {
  const entry = await cached(key, ttlMs, async () => {
    const body = JSON.stringify(await load())
    const etag = `"${createHash("sha1").update(body).digest("base64url")}"`
    return { body, etag }
  })
  const baseHeaders = { "Content-Type": "application/json; charset=utf-8", ETag: entry.etag, ...PUBLIC_CACHE_HEADERS, ...headers }
  if (etagMatches(request?.headers.get("if-none-match"), entry.etag)) {
    return new Response(null, { status: 304, headers: baseHeaders })
  }
  return new Response(entry.body, { status: 200, headers: baseHeaders })
}
