// Server-side WebSocket transport.
//
// On connect: assign id + color, send welcome. On input: store the player's
// latest intent. On ping: echo pong. On disconnect: remove player, notify
// others. State broadcasts are sent from the fixed-timestep loop (loop.js).
//
// Dead-connection detection: ws doesn't auto-ping, so we run a heartbeat —
// every 5s we mark each socket not-alive and ws.ping() it; any inbound traffic
// flips it back alive. A socket still not-alive on the next tick (missed a
// full interval) is terminated, which fires the normal close handler.

import { WebSocketServer } from 'ws'
import { MSG, buildWelcomeMessage, buildPlayerLeftMessage, buildPongMessage } from '../shared/protocol.js'

const HEARTBEAT_INTERVAL_MS = 5000

function handleInput(player, msg) {
  const input = player.input
  input.forward = !!msg.forward
  input.backward = !!msg.backward
  input.left = !!msg.left
  input.right = !!msg.right
  if (typeof msg.yaw === 'number' && Number.isFinite(msg.yaw)) input.yaw = msg.yaw
}

export function createServerNetwork({ port, players }) {
  const wss = new WebSocketServer({ port })

  wss.on('listening', () => console.log(`[server] WebSocket listening on ws://0.0.0.0:${port}`))

  wss.on('connection', (ws) => {
    const player = players.add(ws)

    ws.isAlive = true
    ws.on('pong', () => { ws.isAlive = true })

    ws.send(JSON.stringify(buildWelcomeMessage({
      playerId: player.id, color: player.color,
      spawnX: player.spawn.x, spawnZ: player.spawn.z,
    })))

    ws.on('message', (data) => {
      ws.isAlive = true
      let msg
      try { msg = JSON.parse(data.toString()) } catch { return }
      if (msg.type === MSG.INPUT) handleInput(player, msg)
      else if (msg.type === MSG.PING) ws.send(JSON.stringify(buildPongMessage(msg.t)))
    })

    ws.on('close', () => {
      players.remove(player.id)
      broadcastPlayerLeft(player.id)
    })

    ws.on('error', (err) => {
      console.error(`[server] Player ${player.id} socket error:`, err.message)
    })
  })

  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.readyState !== 1) continue
      if (ws.isAlive === false) { ws.terminate(); continue }
      ws.isAlive = false
      ws.ping()
    }
  }, HEARTBEAT_INTERVAL_MS)

  wss.on('close', () => clearInterval(heartbeatInterval))

  function broadcastPlayerLeft(playerId) {
    const msg = JSON.stringify(buildPlayerLeftMessage({ playerId }))
    for (const p of players.all()) {
      if (p.id !== playerId && p.ws.readyState === 1) p.ws.send(msg)
    }
  }

  return wss
}
