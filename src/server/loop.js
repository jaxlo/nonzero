// Server-side fixed-timestep game loop.
//
// Each tick: apply every player's latest input, step the authoritative Rapier
// world, and broadcast state at the lower rate (10Hz). Uses the accumulator
// pattern so world.step() is always called with FIXED_DT.

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { FIXED_DT, BROADCAST_EVERY_TICKS, BROADCAST_RATE_HZ } from '../shared/constants.js'
import { applyMovementInput } from '../shared/movement.js'
import { yawFromQuaternion } from '../shared/orientation.js'
import { buildStateMessage } from '../shared/protocol.js'

// Prevent spiral-of-death: clamp the per-frame delta and cap steps per iteration.
const MAX_FRAME_DELTA = 0.1
const MAX_STEPS_PER_FRAME = 5

export function startServerLoop(world, players, onTick) {
  const acc = new FixedTimestepAccumulator()
  let lastTime = performance.now()

  function broadcastState(tick) {
    const playersObj = {}
    for (const p of players.all()) {
      const t = p.body.translation()
      const v = p.body.linvel()
      playersObj[p.id] = {
        x: t.x, y: t.y, z: t.z,
        vx: v.x, vy: v.y, vz: v.z,
        rotY: yawFromQuaternion(p.body.rotation()),
        color: p.color,
      }
    }
    const msg = JSON.stringify(buildStateMessage({
      serverTime: performance.now() / 1000, tick, players: playersObj,
    }))
    for (const p of players.all()) {
      if (p.ws.readyState === 1) p.ws.send(msg)
    }
  }

  function loop() {
    const now = performance.now()
    acc.update(Math.min((now - lastTime) / 1000, MAX_FRAME_DELTA))
    lastTime = now

    let steps = 0
    while (acc.shouldStep() && steps < MAX_STEPS_PER_FRAME) {
      for (const p of players.all()) applyMovementInput(p.body, p.input)
      world.step()

      const tick = acc.tick
      if (tick % BROADCAST_EVERY_TICKS === 0) broadcastState(tick)

      acc.consume()
      if (onTick) onTick(tick)
      steps++
    }

    const sleepMs = Math.max(0, (FIXED_DT - acc.accumulator) * 1000 - 1)
    setTimeout(loop, sleepMs)
  }

  setTimeout(loop, 0)
}

export { BROADCAST_RATE_HZ }
