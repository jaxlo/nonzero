// Shared fixed-timestep accumulator.
//
// Both the client and the server step their physics world with the same
// FIXED_DT, never with the time that happened to pass since the last frame.
// Physics engines give different answers for different step sizes, so a
// variable dt would make the client's prediction impossible to reproduce on
// the server. The accumulator pattern turns irregular real time (frames at
// 60, 120 or 144 Hz, a server wake-up that came late) into an exact number of
// whole FIXED_DT steps, and leaves the fractional remainder for rendering.
//
// Usage:
//   const acc = new FixedTimestepAccumulator()
//   function frame(realDeltaSeconds) {
//     acc.update(realDeltaSeconds)
//     while (acc.shouldStep()) {
//       stepSimulation()          // world.step() with FIXED_DT
//       acc.consume()
//     }
//     render(acc.alpha())         // how far we are into the next step, in [0, 1)
//   }
//
// The callers (client/loop.js, server/loop.js) add two guards on top: a clamp
// on how much real time one frame may add, and a cap on steps per frame, so a
// long stall does not spiral into ever-longer catch-up frames.

import { FIXED_DT } from './constants.js'

export class FixedTimestepAccumulator {
  constructor() {
    this.accumulator = 0
    this.tick = 0 // number of steps consumed so far; the client uses it as the input seq
  }

  /** Add real elapsed time (seconds) to the accumulator. */
  update(realDeltaSeconds) {
    this.accumulator += realDeltaSeconds
  }

  /** True when at least one whole fixed step of time has accumulated. */
  shouldStep() {
    return this.accumulator >= FIXED_DT
  }

  /** Consume one FIXED_DT and advance the tick counter. */
  consume() {
    this.accumulator -= FIXED_DT
    this.tick++
  }

  /**
   * Fraction of the next step that has already elapsed, in [0, 1). Rendering
   * interpolates between the previous and current physics states by this
   * amount so 30 Hz physics looks smooth at any frame rate.
   */
  alpha() {
    return this.accumulator / FIXED_DT
  }

  /** Drop any accumulated time (after a long stall, to avoid catching up). */
  reset() {
    this.accumulator = 0
  }
}

export { FIXED_DT }
