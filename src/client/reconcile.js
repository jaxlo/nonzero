// Client-side prediction reconciliation: clock-matched, tick-replayed.
//
// The client predicts every tick and records {tick, input, state, time}. When
// a server state arrives:
//   1. Convert serverTime to client time via the clock offset (captured before
//      the clock is updated for this state, to avoid one-way-latency bias).
//   2. Find the nearest predicted history entry (time-based, not tick-based —
//      client/server tick counters are independent).
//   3. If position agrees within tolerance, cull confirmed history and return.
//   4. If diverged (or first state): snap position+velocity to authority, then
//      replay buffered inputs to the present. Rotation is NOT snapped — the
//      body's rotation is locked and the client's yaw is authoritative.
//   5. Cull confirmed history.
//
// The first state always snaps to correct the spawn-position discrepancy.

import RAPIER from '@dimforge/rapier3d-compat'
import { applyMovementInput } from '../shared/movement.js'
import { SNAP_POSITION_THRESHOLD, PREDICTION_HISTORY_MAX, FIXED_DT } from '../shared/constants.js'

function readState(body) {
  const t = body.translation()
  const v = body.linvel()
  return { x: t.x, y: t.y, z: t.z, vx: v.x, vy: v.y, vz: v.z }
}

export function createReconciler({ world, body, clock }) {
  const history = [] // { tick, input, state, time }, newest last
  let lastServerTick = -1
  let firstState = true
  let corrected = false

  function cullUpTo(index) {
    if (index >= 0 && index < history.length) history.splice(0, index + 1)
  }

  return {
    record(tick, input, b) {
      history.push({ tick, input, state: readState(b), time: performance.now() / 1000 })
      if (history.length > PREDICTION_HISTORY_MAX) {
        history.splice(0, history.length - PREDICTION_HISTORY_MAX)
      }
    },

    reconcile(state, localPlayerId, skew) {
      const me = state.players?.[localPlayerId]
      if (!me) return

      const serverTick = state.tick
      if (typeof serverTick !== 'number' || serverTick <= lastServerTick) return

      const C = skew !== undefined ? skew : clock.offset()
      if (C === null) return

      // Find the history entry nearest to the server's instant in client time.
      const targetTime = state.serverTime + C
      let nearest = -1, nearestDelta = Infinity
      for (let i = 0; i < history.length; i++) {
        const d = Math.abs(history[i].time - targetTime)
        if (d < nearestDelta) { nearestDelta = d; nearest = i }
      }
      if (nearest === -1 || nearestDelta > 2 * FIXED_DT) return

      lastServerTick = serverTick
      const predicted = history[nearest].state
      const isFirst = firstState
      firstState = false

      if (!isFirst) {
        const dx = me.x - predicted.x, dy = me.y - predicted.y, dz = me.z - predicted.z
        if (Math.sqrt(dx * dx + dy * dy + dz * dz) <= SNAP_POSITION_THRESHOLD) {
          cullUpTo(nearest)
          return
        }
      }

      // Snap position + velocity to authority, then replay buffered inputs.
      body.setTranslation(new RAPIER.Vector3(me.x, me.y, me.z), true)
      body.setLinvel(new RAPIER.Vector3(me.vx, me.vy, me.vz), true)

      history[nearest].state = readState(body)
      for (let i = nearest + 1; i < history.length; i++) {
        applyMovementInput(body, history[i].input)
        world.step()
        history[i].state = readState(body)
      }

      corrected = true
      cullUpTo(nearest)
    },

    consumeCorrection() {
      const c = corrected
      corrected = false
      return c
    },
  }
}
