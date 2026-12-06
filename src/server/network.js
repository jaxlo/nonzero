// Server-side WebSocket handling: the bridge between sockets and the game.
//
// Attaches to ANY ws.WebSocketServer, whether it owns its own port (dev,
// src/server/index.js) or piggybacks on the HTTP server (prod, src/prod.js).
// Both entry points used to carry their own copy of this logic and drifted
// apart; now there is exactly one.
//
// Responsibilities:
//   - on connect:   register the player; send them `welcome` (their id, color,
//                   spawn, the roster, when the day started and which level
//                   this is); tell everyone else `playerJoined`. The roster
//                   carries each player's emote while it may still be
//                   playing (rosterEmote below), so a newcomer sees push-ups
//                   that began before they came.
//   - on message:   validate (shared/protocol.js); queue an input, answer a
//                   ping, or relay an emote to everyone else, stamped with
//                   the server time (design.md D27). Emotes are rate-limited
//                   per player (EMOTE_MIN_INTERVAL): they cost a message to
//                   every other player, and a client could otherwise ask for
//                   that hundreds of times a second.
//   - on close:     unregister; tell everyone else `playerLeft`
//   - heartbeat:    detect dead connections that never sent a TCP FIN
//
// It does NOT send state broadcasts. Those come from the fixed-timestep loop
// through game.broadcast(), so state is published at a steady rate rather
// than whenever a socket happens to be serviced.

import {
  MSG, EMOTE_MIN_INTERVAL, EMOTE_START_WINDOW, parseClientMessage,
  buildWelcomeMessage, buildPlayerJoinedMessage, buildPlayerLeftMessage, buildPongMessage, buildEmoteRelayMessage,
} from '../shared/protocol.js'

// How often the server pings every socket. A client that produced no traffic
// at all (no message, no pong) for a whole interval is terminated. Without
// this, a laptop closing its lid mid-game would leave a ghost player standing
// in the world indefinitely, because TCP alone may never notice the peer is
// gone. Browsers answer WebSocket pings automatically, so a healthy client
// needs no code for this.
export const HEARTBEAT_INTERVAL_MS = 5000

const OPEN = 1 // WebSocket.readyState value for an open socket

/**
 * A player's last emote, { emote, serverTime }, if it may still be playing:
 * they stood still within EMOTE_START_WINDOW of it (as a client requires
 * before it starts one) and have not moved since. Otherwise null. Whether
 * a wave is already over is the client's to judge, from the clip's length.
 */
function rosterEmote(player) {
  const last = player.emote
  return last && player.movedAt < last.serverTime + EMOTE_START_WINDOW ? last : null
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

  /** Send a message to every player except `exceptId`. */
  function broadcastToOthers(exceptId, message) {
    const data = JSON.stringify(message)
    for (const p of players.all()) {
      if (p.id !== exceptId && p.ws.readyState === OPEN) p.ws.send(data)
    }
  }

  function onConnection(ws) {
    // The roster is read BEFORE adding the newcomer, so it lists everyone else.
    const roster = [...players.all()].map((p) => ({ playerId: p.id, color: p.color, skin: p.skin, emote: rosterEmote(p) }))
    const player = players.add(ws)

    // Heartbeat bookkeeping: any inbound traffic proves the peer is alive.
    ws.isAlive = true
    ws.on('pong', () => { ws.isAlive = true })

    ws.send(JSON.stringify(buildWelcomeMessage({
      playerId: player.id,
      color: player.color,
      skin: player.skin,
      spawn: player.spawn,
      players: roster,
      dayStart: game.dayStart,
      level: game.level,
    })))
    broadcastToOthers(player.id, buildPlayerJoinedMessage({ playerId: player.id, color: player.color, skin: player.skin }))

    // When this player's last emote was relayed, on the server clock.
    let lastEmoteAt = -Infinity

    ws.on('message', (data) => {
      ws.isAlive = true
      const msg = parseClientMessage(data.toString())
      if (msg === null) return // malformed or unknown: ignore, never crash
      if (msg.type === MSG.INPUT) player.inputs.push(msg)
      else if (msg.type === MSG.PING) ws.send(JSON.stringify(buildPongMessage(msg.t)))
      else if (msg.type === MSG.EMOTE) {
        const serverTime = game.now()
        if (serverTime - lastEmoteAt < EMOTE_MIN_INTERVAL) return
        lastEmoteAt = serverTime
        player.emote = { emote: msg.emote, serverTime }
        broadcastToOthers(player.id, buildEmoteRelayMessage({ playerId: player.id, emote: msg.emote, serverTime }))
      }
    })

    ws.on('close', () => {
      players.remove(player.id)
      broadcastToOthers(player.id, buildPlayerLeftMessage({ playerId: player.id }))
    })

    ws.on('error', (err) => {
      // 'close' always follows 'error', so cleanup happens there; just log.
      game.log(`[server] Player ${player.id} socket error: ${err.message}`)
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
