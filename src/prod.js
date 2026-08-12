// Production entry point — combines the static-file server and the game server
// so the browser connects to the same origin for both HTTP and WebSocket.
import { createServer } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extname } from 'node:path'
import { URL } from 'node:url'
import { WebSocketServer } from 'ws'

import { initServerPhysics } from './server/physics.js'
import { createPlayersRegistry } from './server/players.js'
import { createServerNetwork } from './server/network.js'
import { startServerLoop } from './server/loop.js'
import { WS_PORT, FIXED_DT, TICK_RATE_HZ, BROADCAST_RATE_HZ } from './shared/constants.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const DIST_DIR = path.join(__dirname, '..', 'dist')

// ── MIME types ──────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.gif':  'image/gif',
  '.svg':  'image/svg+xml',
}

// ── Static file handler ─────────────────────────────────────
function serveStatic(req, res) {
  const pathname = new URL(req.url, `http://${req.headers.host}`).pathname
  const filepath = path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname.slice(1))

  // Directory-traversal protection
  if (!filepath.startsWith(DIST_DIR)) {
    res.writeHead(403); return res.end()
  }

  fs.readFile(filepath, (err, data) => {
    if (err) {
      res.writeHead(404)
      return res.end('Not found')
    }
    res.setHeader('Content-Type', MIME[extname(filepath)] || 'application/octet-stream')
    res.writeHead(200)
    res.end(data)
  })
}

// ── Bootstrap game server internals ─────────────────────────
const { world } = await initServerPhysics()
const players = createPlayersRegistry(world)

// ── Single HTTP server ──────────────────────────────────────
const httpServer = createServer((req, res) => serveStatic(req, res))

// Shared WebSocket server — multiplexes on the same port
const wss = new WebSocketServer({ noServer: true })

httpServer.on('upgrade', (request, socket, head) => {
  // Only accept WebSocket upgrades on the game-server path
  const url = new URL(request.url, `http://${request.headers.host}`)
  if (url.pathname === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request)
    })
  } else {
    socket.destroy()
  }
})

// ── Connect game server modules to our shared transports ────
// We patch createServerNetwork and startServerLoop to use our shared instances.
// Instead of importing those functions, we inline the registration here so
// there's no module-level side-effect double-starting.

const HEARTBEAT_INTERVAL_MS = 5000

wss.on('connection', (ws) => {
  const player = players.add(ws)

  ws.isAlive = true
  ws.on('pong', () => { ws.isAlive = true })

  const { buildWelcomeMessage, MSG, buildPlayerLeftMessage, buildPongMessage } = await import('./shared/protocol.js')

  ws.send(JSON.stringify(buildWelcomeMessage({
    playerId: player.id, color: player.color,
    spawnX: player.spawn.x, spawnZ: player.spawn.z,
  })))

  ws.on('message', (data) => {
    ws.isAlive = true
    let msg
    try { msg = JSON.parse(data.toString()) } catch { return }

    const input = player.input
    if (msg.type === MSG.INPUT) {
      input.forward = !!msg.forward
      input.backward = !!msg.backward
      input.left = !!msg.left
      input.right = !!msg.right
      if (typeof msg.yaw === 'number' && Number.isFinite(msg.yaw)) input.yaw = msg.yaw
    }
    else if (msg.type === MSG.PING) {
      ws.send(JSON.stringify(buildPongMessage(msg.t)))
    }
  })

  ws.on('close', () => {
    players.remove(player.id)
    broadcastPlayerLeft(player.id)
  })

  ws.on('error', (err) => {
    console.error(`[server] Player ${player.id} socket error:`, err.message)
  })
})

function broadcastPlayerLeft(playerId) {
  const { buildPlayerLeftMessage } = await import('./shared/protocol.js')
  const msg = JSON.stringify(buildPlayerLeftMessage({ playerId }))
  for (const p of players.all()) {
    if (p.id !== playerId && p.ws.readyState === 1) p.ws.send(msg)
  }
}

const heartbeatInterval = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.readyState !== 1) continue
    if (ws.isAlive === false) { ws.terminate(); continue }
    ws.isAlive = false
    ws.ping()
  }
}, HEARTBEAT_INTERVAL_MS)

wss.on('close', () => clearInterval(heartbeatInterval))

// Start the fixed-timestep simulation loop
startServerLoop(world, players)

// ── Boot ────────────────────────────────────────────────────
httpServer.listen(process.env.PORT || 8080, () => {
  console.log(`[prod] Serving static files + game server on http://0.0.0.0:${process.env.PORT || 8080}`)
  console.log(`[prod] WebSocket endpoint: ws://0.0.0.0:${process.env.PORT || 8080}/ws`)
  console.log(`[prod] Starting fixed-timestep loop at ${TICK_RATE_HZ}Hz (FIXED_DT=${FIXED_DT.toFixed(4)}s), broadcasting at ${BROADCAST_RATE_HZ}Hz`)
})

// ── Graceful shutdown ───────────────────────────────────────
process.on('SIGINT', async () => {
  console.log('[prod] Shutting down…')
  clearInterval(heartbeatInterval)

  httpServer.close()
  wss.close()
  world.signalStepStart() // unblock step() if stuck
  world.dispose()

  // Wait briefly then force exit
  setTimeout(() => process.exit(1), 2000)
})
