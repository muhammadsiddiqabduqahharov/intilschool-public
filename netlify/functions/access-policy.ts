const PUBLIC_API_ROUTES = new Set([
  "GET /setup/status",
  "GET /maintenance/status",
  "GET /auth/session",
  "POST /setup/initialize",
  "POST /auth/login",
  "GET /public/site",
  "GET /public/images/hero",
  // Visitor pages: league, timetable and clubs (read-only, no private fields).
  "GET /public/league",
  "GET /public/timetable",
  "GET /public/clubs",
])

/**
 * Authentication is deny-by-default. Keep this allow-list deliberately small:
 * only first-run bootstrap and login may be reached without a session.
 */
export function isPublicApiRequest(path: string, method: string) {
  if (method.toUpperCase() === 'GET' && /^\/public\/(?:news|images\/(?:news|teacher))\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(path)) return true
  return PUBLIC_API_ROUTES.has(`${method.toUpperCase()} ${path}`)
}

export function isDirectBrowserNavigation(request: Request) {
  return request.method.toUpperCase() === "GET"
    && request.headers.get("sec-fetch-mode") === "navigate"
    && (request.headers.get("accept") ?? "").includes("text/html")
}
