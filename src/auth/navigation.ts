export function safeReturnPath(value: unknown) {
  if (typeof value !== "string") return "/dashboard"
  // Only a same-origin application path is accepted. This prevents an auth
  // redirect from ever becoming an open redirect to an external website.
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/login")) return "/dashboard"
  return value
}

