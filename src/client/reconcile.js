// Client-side prediction reconciliation: "snap-to-server, no replay".
//
// The client predicts the local player every tick for responsiveness and
// records the predicted state (position + rotation) tagged with the client
// clock time. When an authoritative server state arrives for tick T (stamped
// with serverTime), we:
//
//   1. Convert the state's instant to the client clock: target = serverTime + C
//      (C = clock offset, see clock.js).
//   2. Find the predicted history entry recorded at ~that same instant.
//   3. Compare it to the server's authoritative state. If position/rotation
//      diverge beyond threshold, SNAP the local body to the server state.
//
// Crucially we compare at the SAME instant (via the clock), not "server-now"
// vs "client-now" — otherwise the 100ms-ish staleness of the server snapshot
// would look like constant divergence and rubberband every packet. There is
// no replay of buffered inputs here (that's a future task); after a snap the
// prediction simply continues from the corrected state with the current
// input.

import RAPIER from '@dimforge/rapier3d-compat'
import { orientationFromYawPitch, yawFromQuaternion } from '../shared/orientation.js'
import {
  SNAP_POSITION_THRESHOLD,
  SNAP_ROTATION_THRESHOLD,
  PREDICTION_HISTORY_MAX,
} from '../shared/constants.js'

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

/**
 * @param {{ offset: () => number|null }} clock
 * @returns {{
 *   record: (body: RAPIER.RigidBody) => void,
 *   reconcile: (state: any, localPlayerId: string, body: RAPIER.RigidBody) => void,
 * }}
 */
export function createReconciler(clock) {
  // Predicted-state history: { t: clientNowSec, x, y, z, rotY }, newest last.
  const history = []

  return {
    record(body) {
      const t = body.translation()
      history.push({
        t: performance.now() / 1000,
        x: t.x,
        y: t.y,
        z: t.z,
        rotY: yawFromQuaternion(body.rotation()),
      })
      // Cap the buffer to ~3s of history.
      if (history.length > PREDICTION_HISTORY_MAX) {
        history.splice(0, history.length - PREDICTION_HISTORY_MAX)
      }
    },

    reconcile(state, localPlayerId, body) {
      const me = state.players?.[localPlayerId]
      if (!me) return

      const C = clock.offset()
      if (C === null) return // no clock sync yet — can't compare at the same instant

      // The client-clock time that corresponds to the server state's instant.
      const target = state.serverTime + C

      // Find the predicted history entry nearest to that instant. The array
      // is sorted by t, so a linear scan for the minimum |t - target| is fine
      // for a ~90-entry buffer.
      let nearest = null
      let nearestDelta = Infinity
      for (const entry of history) {
        const d = Math.abs(entry.t - target)
        if (d < nearestDelta) {
          nearestDelta = d
          nearest = entry
        }
      }
      if (!nearest) return

      // Only compare if we actually have a history entry close to that
      // instant (within ~2 ticks); otherwise the state is too old/new to
      // meaningfully compare.
      if (nearestDelta > 2 / 30) return

      const dx = me.x - nearest.x
      const dy = me.y - nearest.y
      const dz = me.z - nearest.z
      const posDist = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const rotDelta = Math.abs(wrapAngle(me.rotY - nearest.rotY))

      if (posDist <= SNAP_POSITION_THRESHOLD && rotDelta <= SNAP_ROTATION_THRESHOLD) {
        // Agrees within tolerance — just cull the consumed history.
        cullBefore(target)
        return
      }

      // Diverged — snap the body to the authoritative state.
      body.setTranslation(new RAPIER.Vector3(me.x, me.y, me.z), true)
      const q = orientationFromYawPitch(me.rotY, 0)
      body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true)

      // After a snap, the future predicted history is stale (predicted from the
      // pre-snap trajectory) — clear it and let fresh predictions refill.
      history.length = 0
    },
  }

  /** Drop history entries older than (or equal to) a given client-clock time. */
  function cullBefore(time) {
    let i = 0
    while (i < history.length && history[i].t < time) i++
    if (i > 0) history.splice(0, i)
  }
}
