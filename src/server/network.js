// Server-side WebSocket handling: the bridge between sockets and the game.
//
// Attaches to ANY ws.WebSocketServer, whether it owns its own port (dev,
// src/server/index.js) or piggybacks on the HTTP server (prod, src/prod.js).
// Both entry points used to carry their own copy of this logic and drifted
// apart; now there is exactly one.
//
// Responsibilities:
//   - on connect:   register the player, send `welcome` (id, color, spawn)
//   - on message:   parse JSON; store the latest input, or answer a ping
//   - on close:     unregister, tell everyone else via `playerLeft`
//   - heartbeat:    detect dead connections that never sent a TCP FIN
//
// It does NOT send state broadcasts. Those come from the fixed-timestep loop
// through game.broadcast(), so state is published at a steady rate rather
// than whenever a socket happens to be serviced.

import { MSG, buildWelcomeMessage, buildPlayerLeftMessage, buildPongMessage } from '../shared/protocol.js'

// How often the server pings every socket. A client that produced no traffic
// at all (no message, no pong) for a whole interval is terminated. Without
// this, a laptop closing its lid mid-game would leave a ghost player standing
// in the world indefinitely, because TCP alone may never notice the peer is
// gone. Browsers answer WebSocket pings automatically, so a healthy client
// needs no code for this.
export const HEARTBEAT_INTERVAL_MS = 5000

const OPEN = 1 // WebSocket.readyState value for an open socket

/**
 * Copy the fields of an `input` message onto the player's held input.
 *
 * The client is untrusted: coerce the booleans explicitly and accept only a
 * finite number for yaw, so malformed JSON can never put NaN into the
 * physics world (NaN positions spread to everything they touch).
 */
function handleInput(player, msg) {
  const input = player.input
  input.forward = !!msg.forward
  input.backward = !!msg.backward
  input.left = !!msg.left
  input.right = !!msg.right
  if (typeof msg.yaw === 'number' && Number.isFinite(msg.yaw)) input.yaw = msg.yaw
}

/**
 * Wire a WebSocketServer to the game.
 *
 * @param {import('ws').WebSocketServer} wss
 * @param {import('./game.js').Game} game
 * @param {{ heartbeatMs?: number }} [options]
 * @returns {() => void} detach: stops the heartbeat, stops accepting new
 *   connections and terminates every connected client. Call it at shutdown
 *   (and in tests) before closing the WebSocketServer, because the server's
 *   close() waits for its clients to be gone.
 */
export function attachGameNetwork(wss, game, { heartbeatMs = HEARTBEAT_INTERVAL_MS } = {}) {
  const { players } = game

  function broadcastPlayerLeft(playerId) {
    const message = JSON.stringify(buildPlayerLeftMessage({ playerId }))
    for (const p of players.all()) {
      if (p.id !== playerId && p.ws.readyState === OPEN) p.ws.send(message)
    }
  }

  function onConnection(ws) {
    const player = players.add(ws)

    // Heartbeat bookkeeping: any inbound traffic proves the peer is alive.
    ws.isAlive = true
    ws.on('pong', () => { ws.isAlive = true })

    ws.send(JSON.stringify(buildWelcomeMessage({
      playerId: player.id,
      color: player.color,
      spawnX: player.spawn.x,
      spawnZ: player.spawn.z,
    })))

    ws.on('message', (data) => {
      ws.isAlive = true
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return // not JSON: ignore it rather than crash the server for everyone
      }
      if (msg === null || typeof msg !== 'object') return
      if (msg.type === MSG.INPUT) handleInput(player, msg)
      else if (msg.type === MSG.PING) ws.send(JSON.stringify(buildPongMessage(msg.t)))
      // Unknown message types are ignored on purpose: a newer client talking
      // to an older server should degrade, not disconnect.
    })

    ws.on('close', () => {
      players.remove(player.id)
      broadcastPlayerLeft(player.id)
    })

    ws.on('error', (err) => {
      // 'close' always follows 'error', so cleanup happens there; just log.
      console.error(`[server] Player ${player.id} socket error:`, err.message)
    })
  }

  wss.on('connection', onConnection)

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.readyState !== OPEN) continue
      if (ws.isAlive === false) {
        ws.terminate() // fires 'close', so the handler above removes the player
        continue
      }
      ws.isAlive = false
      ws.ping()
    }
  }, heartbeatMs)

  return function detach() {
    clearInterval(heartbeat)
    wss.off('connection', onConnection)
    for (const ws of wss.clients) ws.terminate()
  }
}
