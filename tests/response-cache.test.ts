import { describe, expect, it } from "vitest"

import { cached, cachedJsonResponse, invalidateCache } from "../netlify/functions/response-cache"
import { schoolScope } from "../netlify/functions/school-scope"

describe("response cache", () => {
  it("shares one load between concurrent misses and reuses it until expiry", async () => {
    let loads = 0
    const load = async () => { loads += 1; await new Promise((resolve) => setTimeout(resolve, 10)); return loads }
    const results = await Promise.all(Array.from({ length: 50 }, () => cached("rank:2026-09", 1000, load)))
    expect(new Set(results)).toEqual(new Set([1]))
    expect(await cached("rank:2026-09", 1000, load)).toBe(1)
    expect(loads).toBe(1)
    invalidateCache("rank:")
    expect(await cached("rank:2026-09", 1000, load)).toBe(2)
  })

  it("does not cache a failed load", async () => {
    await expect(cached("broken", 1000, async () => { throw new Error("db down") })).rejects.toThrow("db down")
    expect(await cached("broken", 1000, async () => "ok")).toBe("ok")
  })

  it("does not repopulate invalidated data from an older in-flight query", async () => {
    let finish!: (value: string) => void
    const old = cached('race', 1000, () => new Promise<string>(resolve => { finish = resolve }))
    invalidateCache('race')
    expect(await cached('race', 1000, async () => 'new')).toBe('new')
    finish('old')
    expect(await old).toBe('old')
    expect(await cached('race', 1000, async () => 'unexpected')).toBe('new')
  })

  it("isolates cache reads and invalidations between schools", async () => {
    const scope = <T>(id: string, work: () => T) => schoolScope.run({ id, schema: `school_${id}` }, work)
    expect(await scope('alpha', () => cached('roster', 1000, async () => 'A'))).toBe('A')
    expect(await scope('beta', () => cached('roster', 1000, async () => 'B'))).toBe('B')
    scope('alpha', () => invalidateCache())
    expect(await scope('beta', () => cached('roster', 1000, async () => 'wrong'))).toBe('B')
    expect(await scope('alpha', () => cached('roster', 1000, async () => 'updated A'))).toBe('updated A')
  })

  it("handles cluster invalidation IPC messages for a specific school", async () => {
    const scope = <T>(id: string, work: () => T) => schoolScope.run({ id, schema: `school_${id}` }, work)
    expect(await scope('worker-a', () => cached('public-clubs', 1000, async () => 'v1'))).toBe('v1')
    expect(await scope('worker-b', () => cached('public-clubs', 1000, async () => 'b1'))).toBe('b1')
    process.emit('message' as never, { type: 'intilschool:cache-invalidate', schoolId: 'worker-a', prefix: 'public-' } as never)
    expect(await scope('worker-a', () => cached('public-clubs', 1000, async () => 'v2'))).toBe('v2')
    expect(await scope('worker-b', () => cached('public-clubs', 1000, async () => 'wrong'))).toBe('b1')
  })

  it("returns ETag and 304 Not Modified on cached public JSON responses", async () => {
    const first = await cachedJsonResponse(new Request("http://localhost/api/public/clubs"), "public-etag-test", 1000, async () => ({ ok: 1 }))
    expect(first.status).toBe(200)
    const etag = first.headers.get("etag")
    expect(etag).toBeTruthy()
    expect(first.headers.get("cache-control")).toBe("private, max-age=0, must-revalidate")
    expect(await first.json()).toEqual({ ok: 1 })

    const second = await cachedJsonResponse(new Request("http://localhost/api/public/clubs", { headers: { "if-none-match": etag! } }), "public-etag-test", 1000, async () => ({ ok: 2 }))
    expect(second.status).toBe(304)

    const secondWeak = await cachedJsonResponse(new Request("http://localhost/api/public/clubs", { headers: { "if-none-match": `W/${etag!}` } }), "public-etag-test", 1000, async () => ({ ok: 2 }))
    expect(secondWeak.status).toBe(304)

    invalidateCache("public-etag-test")
    const third = await cachedJsonResponse(new Request("http://localhost/api/public/clubs", { headers: { "if-none-match": etag! } }), "public-etag-test", 1000, async () => ({ ok: 2 }))
    expect(third.status).toBe(200)
    expect(await third.json()).toEqual({ ok: 2 })
  })
})
