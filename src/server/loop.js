// Server-side fixed-timestep game loop.
//
// Per netcode.md §1: "Run physics on a fixed timestep, decoupled from
// render framerate."  The server has no render loop, but it still uses
// the accumulator pattern to ensure world.step() is always called with
// a fixed FIXED_DT — never a variable dt.
//
// Per netcode.md §11 step 1: "Fixed-timestep loop on both client and
// server, Rapier stepping identically in isolation (no networking yet) —
// verify stability first."

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { FIXED_DT } from '../shared/constants.js'

/**
 * Run the server's fixed-timestep loop.
 *
 * @param {RAPIER.World} world
 * @param {function(number): void} onTick  — called after each physics step with the tick index
 */
export function startServerLoop(world, onTick) {
  const acc = new FixedTimestepAccumulator()

  let lastTime = performance.now()

  function loop() {
    const now = performance.now()
    const realDeltaSeconds = (now - lastTime) / 1000
    lastTime = now

    // Accumulate real elapsed time
    acc.update(realDeltaSeconds)

    // Step the physics world in fixed chunks
    while (acc.shouldStep()) {
      // Step the physics world with the fixed dt (set via world.timestep)
      world.step()
      acc.consume()

      if (onTick) {
        onTick(acc.tick)
      }
    }

    // Sleep until approximately 1ms before the next tick is due.
    // The accumulator handles any drift / catch-up.
    const timeUntilNextTick = FIXED_DT - acc.accumulator
    const sleepMs = Math.max(0, timeUntilNextTick * 1000 - 1)
    setTimeout(loop, sleepMs)
  }

  setTimeout(loop, 0)
}
