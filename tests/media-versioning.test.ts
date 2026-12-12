import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { deleteStoredImage, persistDataImage, readStoredImage, restoreStoredImage } from "../netlify/functions/media-handlers"

const files = vi.hoisted(() => new Map<string, { data: ArrayBuffer; metadata: { contentType: string } }>())
vi.mock("@netlify/blobs", () => ({ getStore: () => ({
  set: async (key: string, data: ArrayBuffer, options: { metadata: { contentType: string } }) => { files.set(key, { data, metadata: options.metadata }) },
  getWithMetadata: async (key: string) => files.get(key) ?? null,
  delete: async (key: string) => { files.delete(key) },
}) }))
// The cleanup path asks two different questions: "is this key still referenced
// by a row?" and "does an in-flight backup hold a lease on it?". Answering both
// with the same stub row made every delete look leased, so keep them distinct.
const leases = vi.hoisted(() => new Set<string>())
vi.mock("../netlify/functions/server", async (importOriginal) => ({
  ...await importOriginal<typeof import("../netlify/functions/server")>(),
  db: () => async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = Array.isArray(strings) ? strings.join("?") : String(strings)
    if (text.includes("media_leases")) return values.some((value) => leases.has(String(value))) ? [{ leased: true }] : []
    return [{ referenced: false }]
  },
}))
beforeEach(() => { vi.stubEnv("LOCAL_DATABASE_URL", "") })
afterEach(() => { vi.unstubAllEnvs(); files.clear(); leases.clear() })

describe("immutable image versions", () => {
  const id = "00000000-0000-4000-8000-000000000001"
  // A real 2x2 PNG. The upload path decodes every image with sharp, so a bare
  // magic-number string is rejected before any storage call is made.
  const first = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEklEQVQImWM4IadxQk6DAUIBACAWBDmCyun5AAAAAElFTkSuQmCC"

  it("re-encodes every accepted upload to webp", async () => {
    vi.stubEnv("SOXTA_DB_URL", "")
    const key = await persistDataImage(first, "news", id)
    expect(key).toMatch(/^media\/news\/[0-9a-f-]+\.webp$/)
    expect(await readStoredImage(key)).toMatchObject({ contentType: "image/webp" })
  })

  it("rejects bytes that only claim to be an image", async () => {
    vi.stubEnv("SOXTA_DB_URL", "")
    await expect(persistDataImage("data:image/png;base64,iVBORw0KGgo=", "news", id)).rejects.toThrow()
    expect(files.size).toBe(0)
  })

  it("does not overwrite the previous image before a database update succeeds", async () => {
    vi.stubEnv("SOXTA_DB_URL", "")
    const oldKey = await persistDataImage(first, "news", id)
    const original = await readStoredImage(oldKey)
    const newKey = await persistDataImage(first, "news", id)
    expect(newKey).not.toBe(oldKey)
    await deleteStoredImage(newKey) // simulated failed SQL update cleanup
    expect(await readStoredImage(oldKey)).toEqual(original)
    expect(files.has(newKey)).toBe(false)
  })

  it("stores request evidence in the same versioned namespace", async () => {
    vi.stubEnv("SOXTA_DB_URL", "")
    const key = await persistDataImage(first, "requests", id)
    expect(key).toMatch(/^media\/requests\/[0-9a-f-]+\.webp$/)
    // getMedia recovers the owning row id from the first 36 characters.
    expect(key.slice("media/requests/".length, "media/requests/".length + 36)).toBe(id)
  })

  it("keeps an image that an in-flight backup still holds a lease on", async () => {
    vi.stubEnv("SOXTA_DB_URL", "")
    const key = await persistDataImage(first, "news", id)
    leases.add(key)
    await deleteStoredImage(key)
    expect(files.has(key)).toBe(true)
  })

  it("restores embedded bytes into a new version instead of changing an existing key", async () => {
    vi.stubEnv("SOXTA_DB_URL", "")
    const original = await persistDataImage(first, "team", id)
    const embedded = await readStoredImage(original)
    const restored = await restoreStoredImage(original, embedded)
    expect(restored).not.toBe(original)
    expect(await readStoredImage(restored)).toEqual(embedded)
    expect(files.has(original)).toBe(true)
  })
})
