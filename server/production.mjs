// INTILSCHOOL production server for a Linux host.
//
//   npm run build && npm run build:server
//   DATABASE_URL=postgres://… MEDIA_DIR=/var/lib/intilschool/media node server/production.mjs
//
// One worker per CPU core (node:cluster) serves the built frontend from memory
// (pre-compressed with Brotli and gzip) and the API bundle. Put nginx in front
// for TLS and PgBouncer in front of PostgreSQL; see deploy/README.md.
import cluster from 'node:cluster'
import { createServer } from 'node:http'
import { availableParallelism } from 'node:os'
import { readFile, readdir, stat } from 'node:fs/promises'
import { extname, join, relative, sep } from 'node:path'
import { Readable } from 'node:stream'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const PORT = Number(process.env.PORT ?? 3000)
const HOST = process.env.HOST ?? '127.0.0.1'
const WORKERS = Math.max(1, Number(process.env.WORKERS ?? availableParallelism()))
// Behind nginx the client address arrives in X-Forwarded-For; trust it only when told to.
const TRUST_PROXY = process.env.TRUST_PROXY === '1'

process.env.NODE_ENV ??= 'production'

async function startWorker() {
  const { default: api } = await import('../build/server/api.mjs')
  const { staticRules, headersFor } = await loadHeaderRules()
  const assets = await loadAssets(join(root, 'dist'))
  const index = assets.get('/index.html')
  if (!index) throw new Error('dist/index.html topilmadi: avval `npm run build` bajaring.')
  const release = await readFile(join(root, 'release.json'), 'utf8').then(JSON.parse).catch(() => null)

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const isBackupRoute = url.pathname === '/api/backups' || url.pathname.startsWith('/api/backups/')
      req.setTimeout(isBackupRoute ? 30 * 60_000 : 60_000, () => {
        if (!res.headersSent) {
          res.writeHead(408, { 'content-type': 'text/plain; charset=utf-8' })
          res.end('Request timeout')
        }
        req.destroy()
      })
      if (url.pathname === '/version') {
        res.writeHead(release ? 200 : 503, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        return res.end(JSON.stringify(release ? { releaseId: release.releaseId, sourceSha256: release.sourceSha256 } : { error: 'release manifest unavailable' }))
      }
      // Liveness: the process answers. Readiness (/readyz): it can also reach the database.
      if (url.pathname === '/healthz') {
        res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
        return res.end('ok')
      }
      if (url.pathname === '/readyz') {
        const ready = await databaseReady(api)
        res.writeHead(ready ? 200 : 503, { 'content-type': 'text/plain', 'cache-control': 'no-store' })
        return res.end(ready ? 'ready' : 'database unavailable')
      }
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return await serveApi(api, req, res)
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { allow: 'GET, HEAD' })
        return res.end()
      }
      const asset = assets.get(url.pathname) ?? (extname(url.pathname) ? null : index)
      if (!asset) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8', ...headersFor(url.pathname, staticRules) })
        return res.end('Topilmadi')
      }
      serveAsset(req, res, asset, headersFor(asset === index ? '/index.html' : url.pathname, staticRules))
    } catch (error) {
      console.error('Server xatosi', error)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('Server xatosi')
    }
  })
  // Keep-alive longer than nginx's upstream timeout avoids reset connections under load.
  server.keepAliveTimeout = 65_000
  server.headersTimeout = 66_000
  server.requestTimeout = 0
  server.listen(PORT, HOST)

  process.on('SIGTERM', () => {
    server.close(() => process.exit(0))
    server.closeIdleConnections()
    setTimeout(() => process.exit(0), 10_000).unref()
  })
}

/** One database round trip through the API (setup status reads the users table), bounded to 3 s. */
async function databaseReady(api) {
  let timer
  try {
    const response = await Promise.race([
      api(new Request('http://localhost/api/setup/status'), { ip: '127.0.0.1' }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 3000) }),
    ])
    return response.status === 200
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

async function serveApi(api, req, res) {
  const origin = `${req.headers['x-forwarded-proto'] === 'https' && TRUST_PROXY ? 'https' : 'http'}://${req.headers.host ?? 'localhost'}`
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    // The API also inspects forwarding headers for secure-cookie selection.
    // Do not pass caller-supplied proxy claims when this host trusts no proxy.
    if (!TRUST_PROXY && ['x-forwarded-proto', 'x-forwarded-for', 'x-nf-client-connection-ip'].includes(name)) continue
    if (Array.isArray(value)) for (const item of value) headers.append(name, item)
    else if (value != null) headers.set(name, value)
  }
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const request = new Request(new URL(req.url ?? '/', origin), {
    method: req.method,
    headers,
    body: hasBody ? Readable.toWeb(req) : undefined,
    duplex: hasBody ? 'half' : undefined,
  })
  const forwarded = TRUST_PROXY ? String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() : ''
  const response = await api(request, { ip: forwarded || req.socket.remoteAddress || 'unknown' })
  const outgoing = {}
  response.headers.forEach((value, name) => {
    if (name === 'set-cookie') return
    outgoing[name] = value
  })
  const cookies = response.headers.getSetCookie?.() ?? []
  if (cookies.length) outgoing['set-cookie'] = cookies
  res.writeHead(response.status, outgoing)
  if (!response.body || req.method === 'HEAD') return res.end()
  Readable.fromWeb(response.body).pipe(res)
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.map': 'application/json', '.xml': 'application/xml; charset=utf-8',
}
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt', '.webmanifest', '.map', '.xml'])

/** Reads the built frontend once and keeps Brotli/gzip copies, so each request is a memory copy. */
async function loadAssets(directory) {
  const assets = new Map()
  async function walk(current) {
    for (const entry of await readdir(current, { withFileTypes: true })) {
      const full = join(current, entry.name)
      if (entry.isDirectory()) { await walk(full); continue }
      const body = await readFile(full)
      const extension = extname(entry.name).toLowerCase()
      const compressible = COMPRESSIBLE.has(extension) && body.length > 512
      assets.set('/' + relative(directory, full).split(sep).join('/'), {
        body,
        type: TYPES[extension] ?? 'application/octet-stream',
        etag: `"${createHash('sha1').update(body).digest('base64url')}"`,
        br: compressible ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }) : null,
        gzip: compressible ? gzipSync(body, { level: 9 }) : null,
        modified: (await stat(full)).mtime.toUTCString(),
      })
    }
  }
  await walk(directory)
  return assets
}

function serveAsset(req, res, asset, headers) {
  const base = { ...headers, 'content-type': asset.type, etag: asset.etag, 'last-modified': asset.modified, vary: 'Accept-Encoding' }
  if (String(req.headers['if-none-match'] ?? '').split(',').some(t => t.trim().replace(/^W\//i, '') === asset.etag)) {
    res.writeHead(304, base)
    return res.end()
  }
  const accepts = String(req.headers['accept-encoding'] ?? '')
  const [body, encoding] = asset.br && /\bbr\b/.test(accepts) ? [asset.br, 'br']
    : asset.gzip && /\bgzip\b/.test(accepts) ? [asset.gzip, 'gzip'] : [asset.body, null]
  res.writeHead(200, { ...base, ...(encoding ? { 'content-encoding': encoding } : {}), 'content-length': body.length })
  res.end(req.method === 'HEAD' ? undefined : body)
}

/** Security and cache headers come from netlify.toml, so both deployments send the same ones. */
async function loadHeaderRules() {
  const text = await readFile(join(root, 'netlify.toml'), 'utf8')
  const rules = []
  let current = null
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (line === '[[headers]]') { current = { pattern: '', values: {} }; rules.push(current); continue }
    if (!current) continue
    if (line.startsWith('[[') && line !== '[[headers]]') { current = null; continue }
    const pair = line.match(/^("?)([A-Za-z0-9-]+)\1\s*=\s*"(.*)"$/)
    if (!pair) continue
    if (pair[2] === 'for') current.pattern = pair[3]
    else current.values[pair[2]] = pair[3]
  }
  const staticRules = rules.filter((rule) => !rule.pattern.startsWith('/api'))
  const headersFor = (path, list) => {
    const result = {}
    for (const rule of list) {
      const matches = rule.pattern.endsWith('/*') ? path.startsWith(rule.pattern.slice(0, -1)) || path === rule.pattern.slice(0, -2) : path === rule.pattern
      if (matches) Object.assign(result, rule.values)
    }
    // The page itself must never be cached: a new release has to reach every browser.
    if (path === '/index.html') result['Cache-Control'] = 'no-cache'
    return result
  }
  return { staticRules, headersFor }
}

// Start last: the worker uses the constants and helpers defined above.
if (cluster.isPrimary) {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL o‘rnatilmagan. deploy/env.example faylini ko‘ring.')
    process.exit(1)
  }
  console.log(`INTILSCHOOL: ${WORKERS} ta worker, http://${HOST}:${PORT}`)
  for (let index = 0; index < WORKERS; index += 1) cluster.fork()
  cluster.on('message', (sender, msg) => {
    if (!msg || typeof msg !== 'object' || msg.type !== 'intilschool:cache-invalidate') return
    for (const worker of Object.values(cluster.workers ?? {})) {
      if (worker && worker.id !== sender.id && worker.isConnected()) worker.send(msg)
    }
  })
  let stopping = false
  // A worker that dies is replaced — unless workers keep dying at startup
  // (bad config, missing build): then stop instead of restarting forever.
  const recentExits = []
  cluster.on('exit', (worker, code, signal) => {
    if (stopping) return
    const now = Date.now()
    recentExits.push(now)
    while (recentExits.length && now - recentExits[0] > 60_000) recentExits.shift()
    if (recentExits.length > WORKERS * 3) {
      console.error('Workerlar ketma-ket to‘xtamoqda — server to‘xtatildi. Yuqoridagi xatoni tuzating.')
      process.exit(1)
    }
    console.error(`Worker ${worker.process.pid} to‘xtadi (${signal ?? code}); qayta ishga tushirilmoqda.`)
    setTimeout(() => cluster.fork(), 1000)
  })
  const shutdown = () => {
    stopping = true
    for (const worker of Object.values(cluster.workers ?? {})) worker?.process.kill('SIGTERM')
    setTimeout(() => process.exit(0), 15_000).unref()
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
} else {
  await startWorker()
}
