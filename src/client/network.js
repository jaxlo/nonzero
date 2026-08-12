// Client-side WebSocket transport.
//
// Uses the browser's built-in WebSocket; the `ws` package is server-only.

import { MSG } from '../shared/protocol.js'

// Derive the WebSocket URL from the page origin.
//
//   - Dev (http):           ws://hostname:port/ws
//   - Prod (same-origin):   wss://page-host/ws  (e.g. behind Caddy/nginx)
//   - Override:             VITE_WS_URL env var (full URL, e.g. wss://example.com/ws)
function defaultUrl(port) {
  try {
    const envUrl = import.meta?.env?.VITE_WS_URL
    if (envUrl) return envUrl
  } catch { /* import.meta.env unavailable outside bundler */ }

  if (typeof location === 'undefined') return `ws://localhost:${port}/ws`

  // Same-origin: inherit scheme + host from the page, add the port + /ws path.
  // Caddy/reverse-proxies typically forward all requests from :443 → upstream :8080,
  // so wss://example.com works even though the app listens on a different port.
  return `wss://${location.host}/ws`
}

export function createNetwork({ url, port } = {}) {
  const wsUrl = url || defaultUrl(port || 8787)
  const ws = new WebSocket(wsUrl)

  const handlers = {
    [MSG.WELCOME]: null, [MSG.STATE]: null,
    [MSG.PLAYER_LEFT]: null, [MSG.PONG]: null,
  }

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

  ws.onerror = () => console.error('[client] WebSocket error')

  return {
    on(type, cb) { handlers[type] = cb },
    onWelcome(cb) { handlers[MSG.WELCOME] = cb },
    onState(cb) { handlers[MSG.STATE] = cb },
    onPlayerLeft(cb) { handlers[MSG.PLAYER_LEFT] = cb },
    onPong(cb) { handlers[MSG.PONG] = cb },
    onDisconnect(cb) { handlers._disconnect = cb },

    send(msg) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
    },

    isConnected() { return ws.readyState === WebSocket.OPEN },
  }
}
