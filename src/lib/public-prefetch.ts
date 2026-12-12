import type { QueryClient } from "@tanstack/react-query"

const PUBLIC_PATHS = new Set(["/", "/reyting", "/dars-jadvali", "/togaraklar", "/yangiliklar", "/ustozlar"])

async function readPublicJson(path: string, schoolId: string) {
  const url = new URL(`/api/public${path}`, "https://intilschool.local")
  if (schoolId) url.searchParams.set("school", schoolId)
  const response = await fetch(`${url.pathname}${url.search}`, { credentials: "omit", signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(response.status === 404 ? "NOT_FOUND" : "UNAVAILABLE")
  return response.json()
}

/** Starts public route API requests concurrently before async language/page chunks finish loading. */
export function prefetchPublicRoute(queryClient: QueryClient) {
  if (typeof window === "undefined") return
  const pathname = window.location.pathname
  const isNewsArticle = pathname.startsWith("/yangiliklar/")
  if (!PUBLIC_PATHS.has(pathname) && !isNewsArticle) return
  const schoolId = new URLSearchParams(window.location.search).get("school")?.trim() ?? ""
  const schoolKey = schoolId || "primary"

  void queryClient.prefetchQuery({
    queryKey: ["public-site", schoolKey],
    queryFn: () => readPublicJson("/site", schoolId),
    staleTime: 30_000,
  })
  if (pathname === "/" || pathname === "/reyting") {
    void queryClient.prefetchQuery({
      queryKey: ["public-league", schoolKey, ""],
      queryFn: () => readPublicJson("/league?month=", schoolId),
      staleTime: 60_000,
    })
  } else if (pathname === "/dars-jadvali") {
    void queryClient.prefetchQuery({
      queryKey: ["public-timetable", schoolKey],
      queryFn: () => readPublicJson("/timetable", schoolId),
      staleTime: 60_000,
    })
  } else if (pathname === "/togaraklar") {
    void queryClient.prefetchQuery({
      queryKey: ["public-clubs", schoolKey],
      queryFn: () => readPublicJson("/clubs", schoolId),
      staleTime: 60_000,
    })
  }
}
