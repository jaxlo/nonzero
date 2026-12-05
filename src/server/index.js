// Development entry point: a standalone WebSocket game server.
//
// In development the browser gets index.html and the JS modules from Vite
// (port 5173) while the game runs here on WS_PORT. Vite proxies the WS_PATH
// WebSocket route to this process (see vite.config.js), so the browser only
// ever talks to one origin. In production, src/prod.js serves both from one
// port instead. Both entry points share game.js, loop.js, network.js and
// load-level.js; this file only wires them to a port.
//
// The level is read from public/baked/scenes/, where `npm run bake` writes it
// and from where Vite serves the same files to the browser.
//
// Run with `npm run server`, or `npm run dev` to start Vite alongside it.

import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { createGame } from './game.js'
import { loadLevelFromDisk } from './load-level.js'
import { attachGameNetwork } from './network.js'
import { startGameLoop } from './loop.js'
import {
  FIXED_DT, TICK_RATE_HZ, BROADCAST_RATE_HZ, WS_PORT, WS_PATH, MAX_CLIENT_MESSAGE_BYTES,
} from '../shared/constants.js'

const level = await loadLevelFromDisk(fileURLToPath(new URL('../../public/baked/scenes', import.meta.url)))
const game = await createGame({ level })

// `path` makes ws reject upgrades on any other URL, matching production.
const wss = new WebSocketServer({ port: WS_PORT, path: WS_PATH, maxPayload: MAX_CLIENT_MESSAGE_BYTES })
const detach = attachGameNetwork(wss, game)
const stop = startGameLoop(game)

wss.on('listening', () => {
  console.log(`[server] WebSocket listening on ws://0.0.0.0:${WS_PORT}${WS_PATH}`)
  console.log(
    `[server] Simulating at ${TICK_RATE_HZ}Hz (FIXED_DT=${FIXED_DT.toFixed(4)}s), ` +
    `broadcasting state at ${BROADCAST_RATE_HZ}Hz`
  )
})

function shutdown(signal) {
  console.log(`[server] ${signal} received, shutting down`)
  stop()
  detach()
  wss.close(() => {
    game.destroy()
    process.exit(0)
  })
}
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
