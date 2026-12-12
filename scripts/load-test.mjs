// Load test for a running INTILSCHOOL server. No dependencies.
//
//   node scripts/load-test.mjs --url http://127.0.0.1:3000 --user b.nazarov --password '…' \
//     --concurrency 500 --duration 60
//
// Signs in once, then N virtual users loop over the traffic a signed-in pupil
// really produces (page shell, session check, dashboard polling, rankings,
// skills). Prints throughput, latency percentiles and every non-2xx answer.
// Run it from a separate machine against a staging copy — never production data.
import http from 'node:http'
import https from 'node:https'

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, list) => {
  if (value.startsWith('--')) pairs.push([value.slice(2), list[index + 1]])
  return pairs
}, []))
const base = new URL(args.url ?? 'http://127.0.0.1:3000')
const concurrency = Number(args.concurrency ?? 100)
const durationMs = Number(args.duration ?? 30) * 1000
const client = base.protocol === 'https:' ? https : http
const agent = new client.Agent({ keepAlive: true, maxSockets: concurrency })

function send(method, path, { cookie = '', body, headers = {} } = {}) {
  return new Promise((resolve) => {
    const started = performance.now()
    const payload = body ? JSON.stringify(body) : undefined
    const request = client.request(new URL(path, base), {
      method, agent,
      headers: { origin: base.origin, 'accept-encoding': 'br, gzip', ...(cookie ? { cookie } : {}), ...(payload ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) } : {}), ...headers },
    }, (response) => {
      const chunks = []
      response.on('data', (chunk) => chunks.push(chunk))
      response.on('end', () => resolve({ status: response.statusCode, ms: performance.now() - started, headers: response.headers, body: Buffer.concat(chunks) }))
    })
    request.on('error', (error) => resolve({ status: `ERR ${error.code ?? error.message}`, ms: performance.now() - started }))
    request.setTimeout(30_000, () => request.destroy(new Error('TIMEOUT')))
    if (payload) request.write(payload)
    request.end()
  })
}

const login = await send('POST', '/api/auth/login', { body: { username: args.user, password: args.password } })
if (login.status !== 200) {
  console.error('Kirish muvaffaqiyatsiz:', login.status, login.body?.toString().slice(0, 200))
  process.exit(1)
}
const cookie = [].concat(login.headers['set-cookie'] ?? []).map((value) => value.split(';')[0]).join('; ')
const month = new Date().toISOString().slice(0, 7)

// Weighted like real use: polling and the shell dominate, heavy pages are rarer.
const scenario = [
  ['GET', '/', 2, {}],
  ['GET', '/api/auth/me', 3, {}],
  ['GET', '/api/dashboard/insights', 4, { 'x-intilschool-background': '1' }],
  ['GET', '/api/dashboard', 2, { 'x-intilschool-background': '1' }],
  ['GET', `/api/league?month=${month}`, 2, {}],
  ['GET', '/api/skills/framework', 1, {}],
  ['GET', '/api/skills/profile', 1, {}],
  ['GET', '/api/achievements', 1, {}],
].flatMap(([method, path, weight, headers]) => Array.from({ length: weight }, () => ({ method, path, headers })))

const latencies = []
const statuses = new Map()
const perPath = new Map()
const deadline = Date.now() + durationMs
let completed = 0

async function virtualUser(offset) {
  let step = offset
  while (Date.now() < deadline) {
    const { method, path, headers } = scenario[step % scenario.length]
    step += 1
    const result = await send(method, path, { cookie, headers })
    completed += 1
    latencies.push(result.ms)
    statuses.set(result.status, (statuses.get(result.status) ?? 0) + 1)
    const stats = perPath.get(path) ?? []
    stats.push(result.ms)
    perPath.set(path, stats)
  }
}

console.log(`${base.origin}: ${concurrency} ta parallel foydalanuvchi, ${durationMs / 1000} soniya…`)
const started = Date.now()
await Promise.all(Array.from({ length: concurrency }, (_, index) => virtualUser(index)))
const seconds = (Date.now() - started) / 1000

const percentile = (list, p) => {
  const sorted = [...list].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0
}
console.log(`\nJami so‘rovlar: ${completed}  ·  ${(completed / seconds).toFixed(0)} so‘rov/soniya`)
console.log(`Kechikish (ms): p50 ${percentile(latencies, 50).toFixed(1)} · p95 ${percentile(latencies, 95).toFixed(1)} · p99 ${percentile(latencies, 99).toFixed(1)}`)
console.log('Javob kodlari:', Object.fromEntries(statuses))
console.log('\nYo‘l bo‘yicha p95 (ms):')
for (const [path, list] of perPath) console.log(`  ${path.padEnd(32)} ${percentile(list, 95).toFixed(1).padStart(8)}  (${list.length})`)
agent.destroy()
