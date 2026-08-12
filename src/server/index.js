// Server entry point — standalone physics simulation (no networking yet).
//
// Per netcode.md §11 step 1:
//   "Fixed-timestep loop on both client and server, Rapier stepping
//    identically in isolation (no networking yet) — verify stability first."
//
// The server creates its own Rapier World (same gravity, same floor, same
// player body as the client) and steps it at a fixed 30Hz.  State is logged
// periodically so we can verify stability and compare against the client.

import { initServerPhysics } from './physics.js'
import { startServerLoop } from './loop.js'
import { createServerPlayer } from './player.js'
import { FIXED_DT, TICK_RATE_HZ, GRAVITY } from '../shared/constants.js'

// --- Bootstrap ---

const { world, playerBody } = await initServerPhysics()
const player = createServerPlayer('server-test', playerBody)

// --- Stability verification ---

let lastLogTick = 0
const LOG_INTERVAL_TICKS = TICK_RATE_HZ // log every second (30 ticks at 30Hz)

console.log(`[server] Starting fixed-timestep loop at ${TICK_RATE_HZ}Hz (FIXED_DT=${FIXED_DT.toFixed(4)}s)`)

startServerLoop(world, (tick) => {
  // Log periodically to verify stability
  if (tick - lastLogTick >= LOG_INTERVAL_TICKS) {
    lastLogTick = tick
    const pos = playerBody.translation()
    const linvel = playerBody.linvel()
    // console.log(
    //   `[server] tick=${tick} ` +
    //   `pos=(${pos.x.toFixed(4)}, ${pos.y.toFixed(4)}, ${pos.z.toFixed(4)}) ` +
    //   `vel=(${linvel.x.toFixed(4)}, ${linvel.y.toFixed(4)}, ${linvel.z.toFixed(4)})`
    // )
  }
})
