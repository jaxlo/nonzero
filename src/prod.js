// Production entry point: static files and the game server on ONE port.
//
// Serving both from the same origin means the browser needs no configuration
// to find the WebSocket (it is always <same host>/ws) and a reverse proxy
// such as Caddy or nginx can terminate TLS in front of a single upstream.
// The game logic itself is shared with the development server; see
// src/server/game.js, loop.js, network.js and load-level.js. The level is read
// from baked/scenes/ inside the directory of built files, so the server
// simulates on the very files it serves to the browser. This file adds only:
//
//   - a small static file server for the Vite build output (dist/), with
//     gzip and ETags (see serveStatic),
//   - routing of WebSocket upgrade requests on WS_PATH to the game,
//   - graceful shutdown on SIGINT/SIGTERM (what `podman stop` sends).
//
// Environment:
//   PORT              port to listen on (default 8080); 0 asks the OS for any
//                     free port, which the tests use, and the real port is logged
//   NONZERO_DIST_DIR  directory of built client files (default ../dist)
//
// Run `npm run build` before `npm run prod`, or use the Containerfile, which
// does both.

import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { WebSocketServer } from 'ws'

import { createGame } from './server/game.js'
import { loadLevelFromDisk } from './server/load-level.js'
import { attachGameNetwork } from './server/network.js'
import { startGameLoop } from './server/loop.js'
import {
  FIXED_DT, TICK_RATE_HZ, BROADCAST_RATE_HZ, WS_PATH, MAX_CLIENT_MESSAGE_BYTES,
} from './shared/constants.js'

const here = path.dirname(fileURLToPath(import.meta.url))

/**
 * Read a port from an environment variable. An unset or empty variable means
 * the default. Note the obvious `Number(value) || fallback` is WRONG here:
 * PORT=0 ("any free port") is falsy and would silently become the default,
 * which once made the test suite bind the real 8080 and talk to whatever else
 * was listening there.
 */
function portFromEnv(value, fallback) {
  if (value === undefined || value === '') return fallback
  const port = Number(value)
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT must be an integer between 0 and 65535, got "${value}"`)
  }
  return port
}

const PORT = portFromEnv(process.env.PORT, 8080)
const DIST_DIR = path.resolve(process.env.NONZERO_DIST_DIR || path.join(here, '..', 'dist'))

// ---------------------------------------------------------------------------
// Static files
// ---------------------------------------------------------------------------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
}

/**
 * Map a URL pathname to an absolute file inside DIST_DIR, or null if the
 * request tries to escape it.
 *
 * The URL parser already collapses "/../" segments, but percent-encoded or
 * backslash variants can survive it, so after decoding we resolve to an
 * absolute path and check that it still starts with DIST_DIR. This is the one
 * check that keeps "/..%5c..%5cpackage.json" from reading arbitrary files.
 */
function resolveStaticPath(pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null // malformed percent-encoding
  }
  const relative = decoded.replace(/^\/+/, '')
  const absolute = path.resolve(DIST_DIR, relative === '' ? 'index.html' : relative)
  const inside = absolute === DIST_DIR || absolute.startsWith(DIST_DIR + path.sep)
  return inside ? absolute : null
}

// Types worth compressing. The baked meshes are float arrays and compress
// about 4:1 (sump.mesh.bin: 10.5 MB to 2.6 MB), the bundled JS (Rapier's WASM
// inside it, as base64) 3:1; PNGs are compressed already.
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.wasm', '.svg', '.bin'])

// Gzipped bodies, by file path and ETag, made once on the first request that
// accepts gzip. dist/ is a fixed, small set of files, so the cache needs no
// eviction; a rebuilt file has a new ETag and is compressed again.
const gzipped = new Map()
const gzipAsync = promisify(gzip)

async function serveStatic(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' })
    return res.end()
  }

  // A fixed base URL: we only want the path, and we must not trust the Host
  // header to build it.
  const { pathname } = new URL(req.url, 'http://localhost')
  const filePath = resolveStaticPath(pathname)
  if (filePath === null) {
    res.writeHead(403)
    return res.end('Forbidden')
  }

  let data
  let etag
  try {
    const info = await stat(filePath)
    data = await readFile(filePath) // a directory fails here too (EISDIR)
    // Size and modification time: a rebuild changes them, and they cost no
    // hashing of 10 MB per request.
    etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`
  } catch {
    res.writeHead(404)
    return res.end('Not found')
  }

  // Vite puts a content hash in every asset filename, so assets can be cached
  // forever. Everything else (index.html, the baked level and colormap) must
  // be re-validated so a new deploy is picked up: `no-cache` plus the ETag,
  // so an unchanged file costs a 304 and not its whole body again.
  const immutable = pathname.startsWith('/assets/')
  const headers = {
    'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    ETag: etag,
  }
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers)
    return res.end()
  }
  if (COMPRESSIBLE.has(path.extname(filePath))) {
    headers.Vary = 'Accept-Encoding'
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      const key = `${filePath} ${etag}`
      if (!gzipped.has(key)) gzipped.set(key, gzipAsync(data))
      data = await gzipped.get(key)
      headers['Content-Encoding'] = 'gzip'
    }
  }
  headers['Content-Length'] = data.length
  res.writeHead(200, headers)
  res.end(req.method === 'HEAD' ? undefined : data)
}

// ---------------------------------------------------------------------------
// Game + HTTP + WebSocket on one port
// ---------------------------------------------------------------------------

const level = await loadLevelFromDisk(path.join(DIST_DIR, 'baked', 'scenes'))
const game = await createGame({ level })
const httpServer = createServer(serveStatic)

// `noServer` because the HTTP server is ours: we decide which upgrade requests
// become game connections (only WS_PATH) and refuse everything else.
const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_CLIENT_MESSAGE_BYTES })

httpServer.on('upgrade', (req, socket, head) => {
  const { pathname } = new URL(req.url, 'http://localhost')
  if (pathname !== WS_PATH) {
    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n')
    socket.destroy()
    return
  }
  wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
})

const detach = attachGameNetwork(wss, game)
const stop = startGameLoop(game)

httpServer.listen(PORT, () => {
  const { port } = httpServer.address() // the real port, also when PORT=0 asked for any free one
  console.log(`[prod] Listening on http://0.0.0.0:${port} (WebSocket on ${WS_PATH}, static files from ${DIST_DIR})`)
  console.log(
    `[prod] Simulating at ${TICK_RATE_HZ}Hz (FIXED_DT=${FIXED_DT.toFixed(4)}s), ` +
    `broadcasting state at ${BROADCAST_RATE_HZ}Hz`
  )
})

// ---------------------------------------------------------------------------
// Graceful shutdown
// ---------------------------------------------------------------------------

let shuttingDown = false
function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[prod] ${signal} received, shutting down`)

  stop()                            // no more ticks or broadcasts
  detach()                          // terminate game sockets, stop heartbeat
  wss.close()
  httpServer.closeAllConnections()  // drop idle keep-alive connections too
  httpServer.close(() => {
    game.destroy()
    process.exit(0)                 // 0: this was a clean, requested stop
  })

  // Safety net: if something refuses to close, do not hang the container
  // forever. unref() so this timer alone cannot keep the process alive.
  setTimeout(() => process.exit(1), 3000).unref()
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
