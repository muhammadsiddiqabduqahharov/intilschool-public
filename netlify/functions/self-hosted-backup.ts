import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { join, resolve } from "node:path"

/*
 * On a Linux server (BACKUP_DIR set) backups are pg_dump files made by
 * scripts/backup.mjs — daily by a systemd timer, or on demand from the admin page.
 * On Netlify this stays unused and the provider's snapshots apply.
 */
export function selfHostedBackupDir(env: Record<string, string | undefined> = process.env) {
  return env.BACKUP_DIR || undefined
}

export type DumpFile = { file: string; size: number; createdAt: string }

/** Newest database copies first, with the size of the matching image archive included. */
export async function listDumps(directory: string, limit = 10): Promise<DumpFile[]> {
  if (!existsSync(directory)) return []
  const names = (await readdir(directory)).filter((name) => /^intilschool-\d{8}-\d{6}\.dump$/.test(name)).sort().reverse().slice(0, limit)
  return Promise.all(names.map(async (file) => {
    const info = await stat(join(directory, file))
    const media = join(directory, file.replace(/\.dump$/, "-media.tar.gz"))
    const mediaSize = existsSync(media) ? (await stat(media)).size : 0
    return { file, size: info.size + mediaSize, createdAt: info.mtime.toISOString() }
  }))
}

/** A copy counts as automatic protection while the daily timer keeps producing them. */
export function recentEnough(latest: DumpFile | undefined, now = Date.now()) {
  return Boolean(latest && now - Date.parse(latest.createdAt) < 26 * 60 * 60 * 1000)
}

export type BackupRun = { ok: true; file: string; size: number } | { ok: false; message: string }

/** Runs scripts/backup.mjs (the same script the timer uses) and reads its one-line JSON result. */
export function runBackupScript(env: NodeJS.ProcessEnv = process.env, timeoutMs = 30 * 60 * 1000): Promise<BackupRun> {
  const script = resolve(process.cwd(), "scripts/backup.mjs")
  if (!existsSync(script)) return Promise.resolve({ ok: false, message: "scripts/backup.mjs topilmadi. Server ilova papkasidan ishga tushirilganini tekshiring." })
  return new Promise((done) => {
    const child = spawn(process.execPath, [script], { env, stdio: ["ignore", "pipe", "pipe"] })
    let output = ""
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs)
    child.stdout.on("data", (chunk) => { output += chunk })
    child.on("error", (error) => { clearTimeout(timer); done({ ok: false, message: error.message }) })
    child.on("close", () => {
      clearTimeout(timer)
      try {
        const result = JSON.parse(output.trim().split("\n").pop() || "{}")
        done(result.ok ? { ok: true, file: String(result.file), size: Number(result.size) } : { ok: false, message: String(result.message ?? "Zaxira nusxa olinmadi.") })
      } catch {
        done({ ok: false, message: "Zaxira nusxa olinmadi." })
      }
    })
  })
}
