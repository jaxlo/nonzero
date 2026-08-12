// Server-side fixed-timestep game loop.
//
// Each tick:
//   1. Apply every player's latest input to their authoritative body (the
//      shared applyMovementInput path, identical to the client's prediction).
//   2. Step the authoritative Rapier world at the fixed dt.
//   3. Every BROADCAST_EVERY_TICKS, snapshot all players and broadcast a
//      state message at the lower broadcast rate (10Hz) to save bandwidth.
//
// The server has no render loop, but still uses the accumulator pattern so
// world.step() is always called with the fixed FIXED_DT — never a variable dt.

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { FIXED_DT, BROADCAST_EVERY_TICKS, BROADCAST_RATE_HZ } from '../shared/constants.js'
import { applyMovementInput } from '../shared/movement.js'
import { yawFromQuaternion } from '../shared/orientation.js'
import { buildStateMessage } from '../shared/protocol.js'

/**
 * Run the server's fixed-timestep loop.
 *
 * @param {RAPIER.World} world
 * @param {ReturnType<import('./players.js').createPlayersRegistry>} players
 * @param {function(number): void} [onTick] — called after each physics step with the tick index
 */
export function startServerLoop(world, players, onTick) {
  const acc = new FixedTimestepAccumulator()
  let lastTime = performance.now()

  /**
   * Snapshot every player into a state message and broadcast it. Called at
   * the broadcast rate (every BROADCAST_EVERY_TICKS ticks).
   */
  function broadcastState(tick) {
    const serverTime = performance.now() / 1000
    const playersObj = {}
    for (const p of players.all()) {
      const t = p.body.translation()
      playersObj[p.id] = {
        x: t.x,
        y: t.y,
        z: t.z,
        rotY: yawFromQuaternion(p.body.rotation()),
        color: p.color,
      }
    }
    const msg = JSON.stringify(buildStateMessage({ serverTime, tick, players: playersObj }))
    for (const p of players.all()) {
      if (p.ws.readyState === 1) {
        p.ws.send(msg)
      }
    }
  }

  function loop() {
    const now = performance.now()
    const realDeltaSeconds = (now - lastTime) / 1000
    lastTime = now

    // Accumulate real elapsed time
    acc.update(realDeltaSeconds)

    // Step physics in fixed chunks
    while (acc.shouldStep()) {
      // 1. Apply each player's latest input to their authoritative body.
      for (const p of players.all()) {
        applyMovementInput(p.body, p.input)
      }

      // 2. Step the physics world with the fixed dt.
      world.step()

      const tick = acc.tick

      // 3. Broadcast at the lower rate.
      if (tick % BROADCAST_EVERY_TICKS === 0) {
        broadcastState(tick)
      }

      acc.consume()

      if (onTick) {
        onTick(tick)
      }
    }

    // Sleep until approximately 1ms before the next tick is due; the
    // accumulator handles any drift / catch-up.
    const timeUntilNextTick = FIXED_DT - acc.accumulator
    const sleepMs = Math.max(0, timeUntilNextTick * 1000 - 1)
    setTimeout(loop, sleepMs)
  }

  setTimeout(loop, 0)
}

export { BROADCAST_RATE_HZ }
