import { afterEach, describe, expect, it, vi } from "vitest"

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe("API responsiveness", () => {
  it("bounds session startup to ten seconds while retaining the backup budget", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout")
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => Promise.resolve(response({}))))
    const { api } = await import("../src/lib/api")
    await api("/auth/me")
    await api("/maintenance/status")
    await api("/achievements")
    await api("/backups/export")
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([10000, 10000, 30000, 180000])
  })

  it("passes navigation cancellation through to the network request", async () => {
    const controller = new AbortController()
    vi.stubGlobal("fetch", vi.fn((_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => reject(options.signal.reason), { once: true })
    })))
    const { api } = await import("../src/lib/api")
    const request = api("/achievements", { signal: controller.signal })
    const result = expect(request).rejects.toMatchObject({ name: "AbortError" })
    controller.abort()
    await result
  })
})

function response(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  })
}

describe("API CSRF recovery", () => {
  it("refreshes a missing token and retries once when the server rejects an old token", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(response({ csrfToken: "csrf-1" }))
      .mockResolvedValueOnce(response({ error: { code: "INVALID_CSRF", message: "Token eskirgan" } }, 403))
      .mockResolvedValueOnce(response({ csrfToken: "csrf-2" }))
      .mockResolvedValueOnce(response({ saved: true }))
    vi.stubGlobal("fetch", fetchMock)

    const { api } = await import("../src/lib/api")
    await expect(api<{ saved: boolean }>("/league/subject-month", { method: "PUT", body: "{}" }))
      .resolves.toEqual({ saved: true })

    expect(fetchMock).toHaveBeenCalledTimes(4)
    expect(fetchMock.mock.calls[0][0]).toBe("/api/auth/me")
    expect(new Headers(fetchMock.mock.calls[1][1]?.headers).get("X-CSRF-Token")).toBe("csrf-1")
    expect(fetchMock.mock.calls[2][0]).toBe("/api/auth/me")
    expect(new Headers(fetchMock.mock.calls[3][1]?.headers).get("X-CSRF-Token")).toBe("csrf-2")
  })
})

describe("API session expiry", () => {
  it("notifies the app immediately when a protected request returns 401", async () => {
    const browserEvents = new EventTarget()
    vi.stubGlobal("window", browserEvents)
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({
      error: { code: "UNAUTHENTICATED", message: "Tizimga qayta kiring." },
    }, 401)))

    const { api, AUTH_UNAUTHORIZED_EVENT } = await import("../src/lib/api")
    const listener = vi.fn()
    browserEvents.addEventListener(AUTH_UNAUTHORIZED_EVENT, listener)

    await expect(api("/dashboard")).rejects.toMatchObject({ status: 401, code: "UNAUTHENTICATED" })
    expect(listener).toHaveBeenCalledOnce()
  })
})
