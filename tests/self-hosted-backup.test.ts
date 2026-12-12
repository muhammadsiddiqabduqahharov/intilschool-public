import { mkdtemp, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

import { listDumps, recentEnough, selfHostedBackupDir } from "../netlify/functions/self-hosted-backup"

describe("self-hosted backups", () => {
  it("apply only when BACKUP_DIR is set (a Linux server, not Netlify)", () => {
    expect(selfHostedBackupDir({})).toBeUndefined()
    expect(selfHostedBackupDir({ BACKUP_DIR: "/var/lib/intilschool/backups" })).toBe("/var/lib/intilschool/backups")
  })

  it("list database copies newest first, counting the image archive and ignoring unfinished files", async () => {
    const directory = await mkdtemp(join(tmpdir(), "intil-backups-"))
    await writeFile(join(directory, "intilschool-20260917-023000.dump"), "a".repeat(10))
    await writeFile(join(directory, "intilschool-20260918-023000.dump"), "b".repeat(20))
    await writeFile(join(directory, "intilschool-20260918-023000-media.tar.gz"), "c".repeat(5))
    await writeFile(join(directory, "intilschool-20260919-023000.dump.partial"), "d")
    await writeFile(join(directory, ".backup.lock"), "")
    const dumps = await listDumps(directory)
    expect(dumps.map((dump) => dump.file)).toEqual(["intilschool-20260918-023000.dump", "intilschool-20260917-023000.dump"])
    expect(dumps[0].size).toBe(25)
  })

  it("return nothing for a missing folder", async () => {
    expect(await listDumps(join(tmpdir(), "intil-no-such-folder"))).toEqual([])
  })

  it("count as automatic protection only while the daily copy is fresh", async () => {
    const directory = await mkdtemp(join(tmpdir(), "intil-backups-"))
    const file = join(directory, "intilschool-20260918-023000.dump")
    await writeFile(file, "x")
    const [fresh] = await listDumps(directory)
    expect(recentEnough(fresh)).toBe(true)
    const old = new Date(Date.now() - 27 * 60 * 60 * 1000)
    await utimes(file, old, old)
    const [stale] = await listDumps(directory)
    expect(recentEnough(stale)).toBe(false)
    expect(recentEnough(undefined)).toBe(false)
  })
})
