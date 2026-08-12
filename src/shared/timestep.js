// Shared fixed-timestep utilities.
// Both client and server use the same accumulator pattern so that
// Rapier steps with an identical FIXED_DT regardless of real-frame time.
//
// Per netcode.md §1:
//   "Accumulate real time and step in fixed chunks"
//   "Never call world.step() with a variable dt"

import { FIXED_DT } from './constants.js'

/**
 * A reusable fixed-timestep accumulator.
 *
 * Usage:
 *   const acc = new FixedTimestepAccumulator()
 *   function loop(realDeltaSeconds) {
 *     acc.update(realDeltaSeconds)
 *     while (acc.shouldStep()) {
 *       stepSimulation(FIXED_DT)
 *       acc.consume()
 *     }
 *     render(acc.alpha())
 *   }
 */
export class FixedTimestepAccumulator {
  constructor() {
    this.accumulator = 0
    this.tick = 0
  }

  /** Add real elapsed time (in seconds) to the accumulator. */
  update(realDeltaSeconds) {
    this.accumulator += realDeltaSeconds
  }

  /** True when enough accumulated time has passed for one fixed step. */
  shouldStep() {
    return this.accumulator >= FIXED_DT
  }

  /** Consume one FIXED_DT from the accumulator and advance the tick counter. */
  consume() {
    this.accumulator -= FIXED_DT
    this.tick++
  }

  /** Interpolation alpha in [0, 1) for the render frame. */
  alpha() {
    return this.accumulator / FIXED_DT
  }

  /** Reset the accumulator (e.g. on init or after a large hitch). */
  reset() {
    this.accumulator = 0
  }
}

export { FIXED_DT }
