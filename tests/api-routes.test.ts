import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"

import handler, { MAX_BODY_BYTES, boundedRequest, exceedsBodyLimit } from "../netlify/functions/api"
import type { Context } from '@netlify/functions'
import { matchRoute } from "../netlify/functions/routes"
import { API_SECURITY_HEADERS, hardenApiResponse } from "../netlify/functions/server"

const uuid = "00000000-0000-4000-8000-000000000001"

describe("declarative API routing", () => {
  it("dispatches exact and parameterised routes", () => {
    expect(matchRoute("/dashboard", "GET").kind).toBe("found")
    const user = matchRoute(`/users/${uuid}`, "PATCH")
    expect(user.kind === "found" && user.params).toEqual([uuid])
    const chunk = matchRoute(`/backups/transfers/${uuid}/3`, "PUT")
    expect(chunk.kind === "found" && chunk.params).toEqual([uuid, "3"])
    const managedSchool = matchRoute(`/schools/manage/${uuid}`, "PATCH")
    expect(managedSchool.kind === "found" && managedSchool.params).toEqual([uuid])
  })

  it("does not let a static segment be captured as an id", () => {
    expect(matchRoute("/subjects/quick-create", "POST").kind).toBe("found")
    expect(matchRoute("/subjects/quick-create", "PATCH").kind).toBe("method-not-allowed")
    expect(matchRoute("/users/not-a-uuid", "GET").kind).toBe("not-found")
  })

  it("answers a known path with the wrong method as 405 with Allow", () => {
    const result = matchRoute("/news", "DELETE")
    expect(result.kind).toBe("method-not-allowed")
    expect(result.kind === "method-not-allowed" && result.allow.sort()).toEqual(["GET", "POST"])
  })

  it("keeps unknown and traversal-like paths unmatched", () => {
    expect(matchRoute("/teacher-awards", "GET").kind).toBe("not-found")
    expect(matchRoute("/teacher-awards", "POST").kind).toBe("not-found")
    expect(matchRoute("/unknown", "GET").kind).toBe("not-found")
    expect(matchRoute("/media/media/news/../../secret.png", "GET").kind).toBe("not-found")
    expect(matchRoute("/account/sessions/ABC", "DELETE").kind).toBe("not-found")
  })

  it("routes every path the previous if-chain handled", () => {
    const source = readFileSync("netlify/functions/routes.ts", "utf8")
    for (const path of ["/setup/status", "/auth/login", "/operations/rollover", "/backups/restore", "/backups/verify", "/portfolio/students", "/admin/maintenance"]) {
      expect(source, path).toContain(`"${path}"`)
    }
  })
})

describe("API transport hardening", () => {
  it('counts actual bytes even when Content-Length is absent or understated',async()=>{
    for(const length of [undefined,'1']){
      const req=new Request('https://intilschool.example/api/auth/login',{method:'POST',
        headers:length?{'content-length':length}:{},body:'x'.repeat(MAX_BODY_BYTES+1)})
      const response=await handler(req,{} as Context)
      expect(response.status).toBe(413)
      expect((await response.json()).error.code).toBe('PAYLOAD_TOO_LARGE')
    }
  })

  it('replays a bounded Unicode JSON body without corrupting it',async()=>{
    const payload={title:'O‘quvchi — ғ, 学'}
    const req=new Request('https://intilschool.example/api/news',{method:'POST',body:JSON.stringify(payload)})
    expect(await (await boundedRequest(req)).json()).toEqual(payload)
  })
  it("rejects bodies declared larger than the ceiling", () => {
    const request = (length: string) => new Request("https://intilschool.example/api/news", { method: "POST", headers: { "content-length": length } })
    expect(exceedsBodyLimit(request(String(MAX_BODY_BYTES)))).toBe(false)
    expect(exceedsBodyLimit(request(String(MAX_BODY_BYTES + 1)))).toBe(true)
    expect(exceedsBodyLimit(request("-5"))).toBe(true)
    expect(exceedsBodyLimit(new Request("https://intilschool.example/api/news"))).toBe(false)
  })

  it("adds security headers without overriding deliberate ones, even on redirects", () => {
    const redirect = hardenApiResponse(Response.redirect("https://intilschool.example/login", 302))
    for (const [name, value] of Object.entries(API_SECURITY_HEADERS)) expect(redirect.headers.get(name)).toBe(value)
    expect(redirect.status).toBe(302)

    const image = hardenApiResponse(new Response("x", { headers: { "Cache-Control": "private, max-age=86400" } }))
    expect(image.headers.get("Cache-Control")).toBe("private, max-age=86400")
    expect(image.headers.get("X-Frame-Options")).toBe("DENY")
  })

  it("keeps a strict content security policy on the static site", () => {
    for (const file of ["netlify.toml"]) {
      const config = readFileSync(file, "utf8")
      expect(config, file).toContain("frame-ancestors 'none'")
      expect(config, file).toContain("object-src 'none'")
      expect(config, file).toContain("script-src 'self';")
      expect(config, file).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/)
    }
  })
})
