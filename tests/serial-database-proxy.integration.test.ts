import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import postgres from "postgres"
import { NetlifyDB } from "@netlify/database-dev"
// @ts-expect-error — plain ESM runner helper without type declarations
import { startSerialDatabaseProxy } from "../scripts/serial-database-proxy.mjs"

// Reproduces the dev server: every request is a separate worker with its own
// single-connection client, all talking to NetlifyDB's local gateway at once.
describe.skipIf(process.env.RUN_DB_TESTS !== "1")("serial database proxy", () => {
  let database: NetlifyDB
  let proxy: { connectionString: string; close: () => Promise<void> }
  let direct = ""

  beforeAll(async () => {
    database = new NetlifyDB({ directory: await mkdtemp(join(tmpdir(), "intil-proxy-")), logger: () => {} })
    direct = await database.start()
    await database.query("CREATE TABLE counters (id INT PRIMARY KEY, value INT NOT NULL)")
    await database.query("INSERT INTO counters VALUES (1, 0)")
    proxy = await startSerialDatabaseProxy(direct)
  }, 120_000)
  afterAll(async () => { await proxy?.close(); await database?.stop() }, 30_000)

  async function burst(url: string, workers: number) {
    const clients = Array.from({ length: workers }, () => postgres(url, { max: 1, prepare: false, idle_timeout: 1 }))
    const results = await Promise.allSettled(clients.map(async (sql, index) => {
      // Promise.all pipelines several parameterised queries on one connection,
      // exactly like the dashboard handlers do.
      const [[row], [pair], [triple]] = await Promise.all([
        sql`SELECT ${index}::int AS n, ${`worker-${index}`}::text AS label`,
        sql`SELECT ${index}::int + ${1}::int AS n`,
        sql`SELECT ${index}::int AS a, ${2}::int AS b, ${"x"}::text AS c`,
      ])
      if (row.n !== index || row.label !== `worker-${index}`) throw new Error("mixed up result")
      if (pair.n !== index + 1 || triple.a !== index || triple.b !== 2 || triple.c !== "x") throw new Error("mixed up pipelined result")
      await sql.begin(async (tx) => {
        const [current] = await tx`SELECT value FROM counters WHERE id = ${1} FOR UPDATE`
        await tx`UPDATE counters SET value = ${Number(current.value) + 1} WHERE id = ${1}`
      })
    }))
    await Promise.all(clients.map((sql) => sql.end({ timeout: 1 })))
    return results
  }

  it("keeps concurrent workers' queries and transactions apart", async () => {
    const results = await burst(proxy.connectionString, 40)
    const failures = results.filter((result) => result.status === "rejected")
    expect(failures.map((failure) => String((failure as PromiseRejectedResult).reason))).toEqual([])
    const [counter] = (await database.query("SELECT value FROM counters WHERE id = 1")).rows
    // Every read-modify-write ran inside its own transaction, so none was lost.
    expect(Number(counter.value)).toBe(40)
  }, 120_000)
})
