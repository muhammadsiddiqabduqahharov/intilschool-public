import { describe, expect, it } from "vitest"

import { constantEqual, csrfTokenForSession, normalizeUsername, temporaryPassword, verifyRequestOrigin, withSessionCookies } from "../netlify/functions/server"
import { isDirectBrowserNavigation, isPublicApiRequest } from "../netlify/functions/access-policy"

describe("authentication helpers", () => {
  it("keeps API access deny-by-default", () => {
    expect(isPublicApiRequest("/auth/login", "POST")).toBe(true)
    expect(isPublicApiRequest("/setup/status", "GET")).toBe(true)
    expect(isPublicApiRequest("/setup/initialize", "POST")).toBe(true)

    expect(isPublicApiRequest("/auth/me", "GET")).toBe(false)
    expect(isPublicApiRequest("/auth/logout", "POST")).toBe(false)
    expect(isPublicApiRequest("/dashboard", "GET")).toBe(false)
    expect(isPublicApiRequest("/news", "GET")).toBe(false)
    expect(isPublicApiRequest("/media/media/news/file.webp", "GET")).toBe(false)
    expect(isPublicApiRequest("/unknown-future-route", "GET")).toBe(false)
  })

  it("distinguishes an address-bar navigation from an application fetch", () => {
    const navigation = new Request("https://intilschool.example/api/dashboard", {
      headers: { accept: "text/html,application/xhtml+xml", "sec-fetch-mode": "navigate" },
    })
    const fetchRequest = new Request("https://intilschool.example/api/dashboard", {
      headers: { accept: "*/*", "sec-fetch-mode": "cors" },
    })
    expect(isDirectBrowserNavigation(navigation)).toBe(true)
    expect(isDirectBrowserNavigation(fetchRequest)).toBe(false)
  })

  it("normalizes usernames consistently", () => {
    expect(normalizeUsername("  Admin.TEST  ")).toBe("admin.test")
  })

  it("uses timing-safe equality safely", () => {
    expect(constantEqual("same-token", "same-token")).toBe(true)
    expect(constantEqual("same-token", "other-token")).toBe(false)
    expect(constantEqual("short", "much-longer")).toBe(false)
  })

  it("generates strong temporary passwords", () => {
    const password = temporaryPassword()
    expect(password.length).toBeGreaterThanOrEqual(20)
    expect(password).toMatch(/[A-Z]/)
    expect(password).toMatch(/[a-z]/)
    expect(password).toMatch(/[0-9]/)
    expect(password).toMatch(/[^A-Za-z0-9]/)
  })

  it("keeps the CSRF token stable within one session", () => {
    expect(csrfTokenForSession("session-a")).toBe(csrfTokenForSession("session-a"))
    expect(csrfTokenForSession("session-a")).not.toBe(csrfTokenForSession("session-b"))
  })

  it("does not trust a localhost origin when the target is production", () => {
    const productionRequest = new Request("https://intilschool.example/api/users", {
      headers: { host: "intilschool.example", origin: "http://localhost:5173" },
    })
    const localRequest = new Request("http://localhost:8001/api/users", {
      headers: { host: "localhost:8001", origin: "http://localhost:5173" },
    })
    expect(verifyRequestOrigin(productionRequest)).toBe(false)
    expect(verifyRequestOrigin(localRequest)).toBe(true)
  })

  it("sets a host-only secure session cookie in production", () => {
    const request = new Request("https://intilschool.example/api/auth/login")
    const response = withSessionCookies(new Response("{}"), request, "secret-token")
    const cookieHeader = response.headers.get("set-cookie") ?? ""
    expect(cookieHeader).toContain("__Host-intilschool_session=")
    expect(cookieHeader).not.toContain("m360_session")
    expect(cookieHeader).toContain("HttpOnly")
    expect(cookieHeader).toContain("Secure")
    expect(cookieHeader).toContain("SameSite=Strict")
  })

  it("honors a trusted HTTPS forwarding signal for secure cookies", () => {
    const request = new Request("http://internal.netlify/api/auth/login", {
      headers: { "x-forwarded-proto": "https" },
    })
    const response = withSessionCookies(new Response("{}"), request, "secret-token")
    const cookieHeader = response.headers.get("set-cookie") ?? ""
    expect(cookieHeader).toContain("__Host-intilschool_session=")
    expect(cookieHeader).toContain("Secure")
  })
})
