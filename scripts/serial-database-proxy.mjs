import { connect, createServer } from 'node:net'

// NetlifyDB's local database is a single embedded PostgreSQL session behind a
// wire-protocol gateway. The Netlify dev server runs every function call in its
// own worker thread, so every request opens its own connection; the gateway
// then interleaves their Parse/Bind messages and queries fail at random with
// "bind message supplies N parameters, but prepared statement requires M".
//
// This proxy sits between the app and the gateway and lets exactly one
// connection talk at a time. A connection keeps its turn until every query
// cycle it sent has been answered with ReadyForQuery and the session is idle
// ('I'), so a whole transaction always runs without another client's
// statements slipping into it. Local development only.

const SSL_REQUEST = 80877103
const GSS_REQUEST = 80877104
const CANCEL_REQUEST = 80877102

export async function startSerialDatabaseProxy(connectionString) {
  const upstream = new URL(connectionString)
  const upstreamHost = upstream.hostname || '127.0.0.1'
  const upstreamPort = Number(upstream.port || 5432)
  const waiting = []
  let holder = null

  function grantNext() {
    while (!holder && waiting.length > 0) {
      const session = waiting.shift()
      if (session.closed) continue
      holder = session
      session.flush()
    }
  }

  function release(session) {
    if (holder === session) holder = null
    const index = waiting.indexOf(session)
    if (index !== -1) waiting.splice(index, 1)
    grantNext()
  }

  const server = createServer((client) => {
    const up = connect(upstreamPort, upstreamHost)
    client.setNoDelay(true)
    up.setNoDelay(true)

    const session = {
      closed: false,
      started: false,
      pending: 0,
      queued: [],
      // The gateway also mishandles pipelining inside one connection (postgres.js
      // sends Promise.all queries back to back), so only one query cycle is in
      // flight at a time: the next Parse/Bind waits for the previous ReadyForQuery.
      flush() {
        while (session.queued.length > 0 && session.pending === 0) {
          const { bytes, endsCycle } = session.queued.shift()
          if (endsCycle) session.pending = 1
          up.write(bytes)
        }
      },
    }
    let clientBuffer = Buffer.alloc(0)
    let upstreamBuffer = Buffer.alloc(0)

    function enqueue(bytes, endsCycle) {
      session.queued.push({ bytes, endsCycle })
      if (holder === session) session.flush()
      else if (!waiting.includes(session)) {
        waiting.push(session)
        grantNext()
      }
    }

    client.on('data', (chunk) => {
      clientBuffer = Buffer.concat([clientBuffer, chunk])
      while (true) {
        if (!session.started) {
          if (clientBuffer.length < 8) return
          const length = clientBuffer.readInt32BE(0)
          if (clientBuffer.length < length) return
          const message = clientBuffer.subarray(0, length)
          clientBuffer = clientBuffer.subarray(length)
          const code = message.readInt32BE(4)
          if (code === SSL_REQUEST || code === GSS_REQUEST) {
            client.write('N')
          } else if (code === CANCEL_REQUEST) {
            up.write(message)
          } else {
            session.started = true
            // Authentication ends with ReadyForQuery, so startup is one cycle.
            enqueue(message, true)
          }
          continue
        }
        if (clientBuffer.length < 5) return
        const length = clientBuffer.readInt32BE(1)
        if (clientBuffer.length < length + 1) return
        const message = clientBuffer.subarray(0, length + 1)
        clientBuffer = clientBuffer.subarray(length + 1)
        const type = String.fromCharCode(message[0])
        // Simple Query and Sync are the only messages answered with ReadyForQuery.
        enqueue(message, type === 'Q' || type === 'S')
      }
    })

    up.on('data', (chunk) => {
      client.write(chunk)
      upstreamBuffer = Buffer.concat([upstreamBuffer, chunk])
      while (upstreamBuffer.length >= 5) {
        const length = upstreamBuffer.readInt32BE(1)
        if (upstreamBuffer.length < length + 1) break
        if (upstreamBuffer[0] === 0x5a) {
          const status = String.fromCharCode(upstreamBuffer[5])
          session.pending = 0
          if (holder === session) {
            if (session.queued.length > 0) session.flush()
            // Inside a transaction ('T' or 'E') the turn is kept until it ends.
            else if (status === 'I') release(session)
          }
        }
        upstreamBuffer = upstreamBuffer.subarray(length + 1)
      }
    })

    function close() {
      if (session.closed) return
      session.closed = true
      client.destroy()
      up.destroy()
      release(session)
    }
    client.on('close', close)
    client.on('error', close)
    up.on('close', close)
    up.on('error', close)
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const proxied = new URL(connectionString)
  proxied.hostname = '127.0.0.1'
  proxied.port = String(server.address().port)
  return { connectionString: proxied.toString(), close: () => new Promise((resolve) => server.close(() => resolve())) }
}
