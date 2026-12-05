// Server-side fixed-timestep driver.
//
// This file owns *when* the game ticks; src/server/game.js owns *what* a tick
// does. Both the server and the client use the same accumulator pattern
// (shared/timestep.js): real elapsed time is added to an accumulator and the
// simulation is stepped in whole FIXED_DT chunks, never with a variable dt.
// A physics engine stepped with a varying dt produces different results for
// the same inputs, which would make client prediction impossible to
// reconcile against the server.
//
// Node has no requestAnimationFrame, so the loop re-arms a setTimeout for the
// remainder of the current tick. setTimeout fires late by up to a millisecond
// or so; the accumulator absorbs that lateness by occasionally stepping twice
// in one wake-up, so the long-run tick rate stays exact.

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { FIXED_DT } from '../shared/constants.js'

// Guards against the "spiral of death": if one wake-up is late by more than
// the simulation can catch up on (GC pause, machine suspended, debugger
// break), stepping to catch up makes the next wake-up even later. Instead we
// clamp how much real time one wake-up may add, cap the steps per wake-up,
// and if still behind, drop the remainder. Dropping time means the server
// ran slightly slow for that instant, which is far better than a runaway
// loop that never catches up.
export const MAX_FRAME_DELTA = 0.1 // seconds
export const MAX_STEPS_PER_FRAME = 5

/**
 * Start ticking `game` at TICK_RATE_HZ. Returns a function that stops it.
 *
 * The timing primitives are injectable so tests can drive the loop with a
 * virtual clock; the defaults are the real ones.
 *
 * @param {{ tick: () => void }} game
 * @param {object} [options]
 * @param {() => number} [options.now]       milliseconds, monotonic
 * @param {typeof setTimeout} [options.schedule]
 * @param {typeof clearTimeout} [options.cancel]
 * @returns {() => void} stop
 */
export function startGameLoop(game, {
  now = () => performance.now(),
  schedule = setTimeout,
  cancel = clearTimeout,
} = {}) {
  const acc = new FixedTimestepAccumulator()
  let lastTime = now()
  let timer = null
  let stopped = false

  function wakeUp() {
    if (stopped) return
    const t = now()
    acc.update(Math.min((t - lastTime) / 1000, MAX_FRAME_DELTA))
    lastTime = t

    let steps = 0
    while (acc.shouldStep() && steps < MAX_STEPS_PER_FRAME) {
      game.tick()
      acc.consume()
      steps++
    }
    // Still behind after the cap: shed the backlog rather than carry it over.
    if (acc.shouldStep()) acc.reset()

    // Sleep until the next tick is due. Never negative; 0 means "as soon as
    // the event loop is free", which also lets socket messages be processed.
    const sleepMs = Math.max(0, (FIXED_DT - acc.accumulator) * 1000)
    timer = schedule(wakeUp, sleepMs)
  }

  timer = schedule(wakeUp, 0)

  return function stop() {
    stopped = true
    cancel(timer)
  }
}
