import { ApiError } from "./api"

// A timeout already spent the request budget. Retrying it doubles the time
// the screen waits. Rejected requests need user action, not an identical retry.
export function retryQuery(failureCount: number, error: unknown) {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
  if (error instanceof Error && error.name === "AbortError") return false
  return failureCount < 1
}
