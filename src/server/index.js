// Server entry point — authoritative multiplayer server.
//
// Wires together the authoritative Rapier world, the player registry, the
// WebSocket transport, and the fixed-timestep loop. There is no networking
// "yet" no longer — this is the real server: clients connect, send input, and
// receive state snapshots at the broadcast rate.

import { initServerPhysics } from './physics.js'
import { createPlayersRegistry } from './players.js'
import { createServerNetwork } from './network.js'
import { startServerLoop } from './loop.js'
import { FIXED_DT, TICK_RATE_HZ, BROADCAST_RATE_HZ, WS_PORT } from '../shared/constants.js'

// --- Bootstrap ---

const { world } = await initServerPhysics()

// The authoritative player registry, bound to the world.
const players = createPlayersRegistry(world)

// WebSocket transport — assigns ids/colors, receives input, handles disconnect.
createServerNetwork({ port: WS_PORT, players })

console.log(
  `[server] Starting fixed-timestep loop at ${TICK_RATE_HZ}Hz ` +
  `(FIXED_DT=${FIXED_DT.toFixed(4)}s), broadcasting state at ${BROADCAST_RATE_HZ}Hz`
)

startServerLoop(world, players)
