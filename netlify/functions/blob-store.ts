import { currentSchool } from "./school-scope"
import { createReadStream } from "node:fs"
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join, resolve, sep } from "node:path"
import { Readable } from "node:stream"
import { randomUUID } from "node:crypto"
import { getStore } from "@netlify/blobs"

type Metadata = Record<string, unknown>
type Item<T> = { data: T; metadata: Metadata }

/** The part of the Netlify Blobs API the media code uses. */
export interface MediaStore {
  set(key: string, data: ArrayBuffer, options?: { metadata?: Metadata }): Promise<unknown>
  getWithMetadata(key: string, options: { type: "stream" }): Promise<Item<ReadableStream> | null>
  getWithMetadata(key: string, options: { type: "arrayBuffer" }): Promise<Item<ArrayBuffer> | null>
  delete(key: string): Promise<unknown>
}

/**
 * Media on a self-hosted server lives in MEDIA_DIR on disk. Writes go to a
 * temporary file and are renamed into place, so a crash never leaves half an image.
 */
class FileStore implements MediaStore {
  constructor(private readonly root: string) {}

  private path(key: string) {
    const target = resolve(this.root, key)
    // Keys are generated server-side, but never let one escape the media directory.
    if (!target.startsWith(resolve(this.root) + sep)) throw new Error("Media key outside the media directory")
    return target
  }

  async set(key: string, data: ArrayBuffer, options: { metadata?: Metadata } = {}) {
    const target = this.path(key)
    await mkdir(dirname(target), { recursive: true })
    const temporary = `${target}.${randomUUID()}.tmp`
    await writeFile(temporary, Buffer.from(data))
    await writeFile(`${target}.meta.json`, JSON.stringify(options.metadata ?? {}))
    await rename(temporary, target)
  }

  async getWithMetadata(key: string, options: { type: "stream" | "arrayBuffer" }): Promise<Item<ReadableStream> & Item<ArrayBuffer> | null> {
    const target = this.path(key)
    let metadata: Metadata
    try {
      metadata = JSON.parse(await readFile(`${target}.meta.json`, "utf8")) as Metadata
    } catch {
      return null
    }
    try {
      if (options.type === "stream") {
        await stat(target)
        return { data: Readable.toWeb(createReadStream(target)) as unknown as ReadableStream, metadata } as never
      }
      const bytes = await readFile(target)
      return { data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), metadata } as never
    } catch {
      return null
    }
  }

  async delete(key: string) {
    const target = this.path(key)
    await rm(target, { force: true })
    await rm(`${target}.meta.json`, { force: true })
  }
}

const fileStores = new Map<string, FileStore>()

export function mediaStore(env: Record<string, string | undefined> = process.env): MediaStore {
  if (env.MEDIA_DIR) {
    const root = currentSchool().schema === "public" ? env.MEDIA_DIR : join(env.MEDIA_DIR, currentSchool().id)
    if (!fileStores.has(root)) fileStores.set(root, new FileStore(root))
    return fileStores.get(root)!
  }
  return getStore(currentSchool().schema === "public" ? "intilschool-media" : `intilschool-media-${currentSchool().id}`) as unknown as MediaStore
}
