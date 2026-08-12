// Server-side WebSocket transport.
//
// Creates a `ws` WebSocketServer and wires connection lifecycle to the player
// registry: on connect -> assign id + color and send a welcome; on input ->
// store the player's latest movement intent; on disconnect -> remove the
// player and tell everyone else they left. State broadcasts are sent from
// the fixed-timestep loop (loop.js), not here.

import { WebSocketServer } from 'ws'
import { MSG, buildWelcomeMessage, buildPlayerLeftMessage } from '../shared/protocol.js'

/**
 * Apply a validated input message to a player's stored input (held and re-applied
 * every tick until the next input arrives).
 *
 * @param {{ input: import('../shared/input.js').InputSnapshot }} player
 * @param {any} msg
 */
function handleInput(player, msg) {
  const input = player.input
  input.forward = !!msg.forward
  input.backward = !!msg.backward
  input.left = !!msg.left
  input.right = !!msg.right
  if (typeof msg.yaw === 'number' && Number.isFinite(msg.yaw)) {
    input.yaw = msg.yaw
  }
}

/**
 * Create and start the WebSocket server.
 *
 * @param {{ port: number, players: ReturnType<import('./players.js').createPlayersRegistry> }} opts
 * @returns {import('ws').WebSocketServer}
 */
export function createServerNetwork({ port, players }) {
  const wss = new WebSocketServer({ port })

  wss.on('listening', () => {
    console.log(`[server] WebSocket listening on ws://0.0.0.0:${port}`)
  })

  wss.on('connection', (ws) => {
    const player = players.add(ws)

    // Tell the client who they are (id + color) before anything else.
    ws.send(JSON.stringify(buildWelcomeMessage({ playerId: player.id, color: player.color })))

    ws.on('message', (data) => {
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return // ignore malformed packets
      }
      if (msg.type === MSG.INPUT) {
        handleInput(player, msg)
      }
    })

    ws.on('close', () => {
      const id = player.id
      players.remove(id)
      broadcastPlayerLeft(id)
    })

    ws.on('error', (err) => {
      console.error(`[server] Player ${player.id} socket error:`, err.message)
    })
  })

  /** Tell all remaining clients to drop the remote mesh for a departing player. */
  function broadcastPlayerLeft(playerId) {
    const msg = JSON.stringify(buildPlayerLeftMessage({ playerId }))
    for (const p of players.all()) {
      if (p.id !== playerId && p.ws.readyState === 1) {
        p.ws.send(msg)
      }
    }
  }

  return wss
}
