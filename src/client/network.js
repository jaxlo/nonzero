// Client-side WebSocket transport.
//
// Connects to the authoritative server, dispatches incoming messages to
// registered handlers (welcome / state / playerLeft), and exposes send() for
// outgoing input. Uses the browser's built-in WebSocket — the `ws` package is
// server-only.

import { MSG } from '../shared/protocol.js'

/**
 * Derive the WebSocket URL from the current page host, defaulting to the
 * configured dev server port. Works for `localhost` dev and any host the page
 * is served from.
 *
 * @param {number} port
 * @returns {string}
 */
function defaultUrl(port) {
  const host = typeof location !== 'undefined' ? location.hostname : 'localhost'
  return `ws://${host}:${port}`
}

/**
 * Create the client network connection.
 *
 * @param {object} [opts]
 * @param {string} [opts.url]
 * @param {number} [opts.port]
 * @returns {{
 *   onWelcome: (cb: (msg: any) => void) => void,
 *   onState: (cb: (msg: any) => void) => void,
 *   onPlayerLeft: (cb: (msg: any) => void) => void,
 *   onDisconnect: (cb: () => void) => void,
 *   send: (msg: any) => void,
 *   isConnected: () => boolean,
 * }}
 */
export function createNetwork({ url, port } = {}) {
  const wsUrl = url || defaultUrl(port || 8787)
  const ws = new WebSocket(wsUrl)

  let welcomeCb = null
  let stateCb = null
  let playerLeftCb = null
  let disconnectCb = null

  ws.onopen = () => {
    console.log(`[client] Connected to ${wsUrl}`)
  }

  ws.onmessage = (e) => {
    let msg
    try {
      msg = JSON.parse(e.data)
    } catch {
      console.warn('[client] Received malformed message, ignoring')
      return
    }
    switch (msg.type) {
      case MSG.WELCOME:
        welcomeCb?.(msg)
        break
      case MSG.STATE:
        stateCb?.(msg)
        break
      case MSG.PLAYER_LEFT:
        playerLeftCb?.(msg)
        break
      default:
        // Unknown message type — ignore.
        break
    }
  }

  ws.onclose = () => {
    console.warn('[client] Disconnected from server')
    disconnectCb?.()
  }

  ws.onerror = (err) => {
    console.error('[client] WebSocket error', err)
  }

  return {
    onWelcome(cb) {
      welcomeCb = cb
    },
    onState(cb) {
      stateCb = cb
    },
    onPlayerLeft(cb) {
      playerLeftCb = cb
    },
    onDisconnect(cb) {
      disconnectCb = cb
    },

    /** Send a message only while the socket is open. */
    send(msg) {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify(msg))
      }
    },

    isConnected() {
      return ws.readyState === 1
    },
  }
}
