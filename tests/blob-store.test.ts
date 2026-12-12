import { afterAll, describe, expect, it } from "vitest"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { mediaStore } from "../netlify/functions/blob-store"

describe("self-hosted media store", async () => {
  const dir = await mkdtemp(join(tmpdir(), "intil-media-"))
  const store = mediaStore({ MEDIA_DIR: dir })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it("round-trips bytes and metadata, as a buffer and as a stream", async () => {
    const bytes = new TextEncoder().encode("rasm").buffer as ArrayBuffer
    await store.set("media/news/a.png", bytes, { metadata: { contentType: "image/png" } })
    const buffered = await store.getWithMetadata("media/news/a.png", { type: "arrayBuffer" })
    expect(new TextDecoder().decode(buffered!.data)).toBe("rasm")
    expect(buffered!.metadata).toEqual({ contentType: "image/png" })
    const streamed = await store.getWithMetadata("media/news/a.png", { type: "stream" })
    expect(await new Response(streamed!.data).text()).toBe("rasm")
  })

  it("answers null for missing or deleted keys", async () => {
    expect(await store.getWithMetadata("media/news/none.png", { type: "stream" })).toBeNull()
    await store.delete("media/news/a.png")
    expect(await store.getWithMetadata("media/news/a.png", { type: "arrayBuffer" })).toBeNull()
  })

  it("never writes outside the media directory", async () => {
    await expect(store.set("../escape.png", new ArrayBuffer(1))).rejects.toThrow()
  })
})
