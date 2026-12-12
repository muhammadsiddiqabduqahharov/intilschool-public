import { describe, expect, it } from "vitest"
import { ApiError } from "../src/lib/api"
import { retryQuery } from "../src/lib/query-retry"

describe("query retry budget", () => {
  it("does not double a timeout or retry a rejected request", () => {
    for (const status of [400, 401, 403, 404, 408, 429]) {
      expect(retryQuery(0, new ApiError("failed", status))).toBe(false)
    }
    expect(retryQuery(0, new DOMException("cancelled", "AbortError"))).toBe(false)
  })
  it("allows one retry for transient connection and server failures", () => {
    for (const error of [new TypeError("network"), new ApiError("unavailable", 503)]) {
      expect(retryQuery(0, error)).toBe(true)
      expect(retryQuery(1, error)).toBe(false)
    }
  })
})
