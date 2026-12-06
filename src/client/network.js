// Client-side WebSocket transport.
//
// Uses the browser's built-in WebSocket; the `ws` package is server-only.
//
// The URL to connect to is derived from the page's own origin, so one build
// works in every environment without configuration:
//
//   page origin               WebSocket URL
//   http://localhost:5173     ws://localhost:5173/ws    (Vite proxies it to the game server)
//   https://example.com       wss://example.com/ws      (one origin; TLS ends at the reverse proxy)
//
// `ws:` is to `http:` what `wss:` is to `https:`, and the two cannot be mixed:
// a plain-HTTP page that asks for wss:// gets a TLS handshake failure. The
// VITE_WS_URL build-time variable overrides the derivation entirely, for
// example when the game server lives on another host.

import { MSG } from '../shared/protocol.js'
import { WS_PATH } from '../shared/constants.js'

/**
 * Build the WebSocket URL for a page served from `loc` (a Location-like
 * object with `protocol` and `host`). Exported so it can be unit-tested in
 * Node without a browser.
 *
 * @param {{ protocol: string, host: string }} loc
 * @param {string|undefined} [override] a full URL that wins when set
 * @returns {string}
 */
export function deriveWebSocketUrl(loc, override) {
  if (override) return override
  const scheme = loc.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${scheme}//${loc.host}${WS_PATH}`
}

/**
 * Open the connection and dispatch incoming messages by type.
 * Handlers are registered with the on*() methods; one handler per type.
 */
export function createNetwork({ url } = {}) {
  // import.meta.env is injected by Vite; the optional chaining keeps this
  // module importable outside Vite (tests), where import.meta.env is undefined.
  const wsUrl = url || deriveWebSocketUrl(globalThis.location, import.meta.env?.VITE_WS_URL)
  const ws = new WebSocket(wsUrl)

  const handlers = {}

  ws.onopen = () => console.log(`[client] Connected to ${wsUrl}`)

  ws.onmessage = (e) => {
    let msg
    try { msg = JSON.parse(e.data) } catch { return }
    handlers[msg.type]?.(msg)
  }

  ws.onclose = () => {
    console.warn('[client] Disconnected from server')
    handlers._disconnect?.()
  }

  ws.onerror = () => console.error(`[client] WebSocket error (${wsUrl})`)

  return {
    on(type, cb) { handlers[type] = cb },
    onWelcome(cb) { handlers[MSG.WELCOME] = cb },
    onPlayerJoined(cb) { handlers[MSG.PLAYER_JOINED] = cb },
    onPlayerLeft(cb) { handlers[MSG.PLAYER_LEFT] = cb },
    onState(cb) { handlers[MSG.STATE] = cb },
    onPong(cb) { handlers[MSG.PONG] = cb },
    onEmote(cb) { handlers[MSG.EMOTE] = cb },
    onDisconnect(cb) { handlers._disconnect = cb },

    send(msg) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
    },

    isConnected() { return ws.readyState === WebSocket.OPEN },
  }
}
