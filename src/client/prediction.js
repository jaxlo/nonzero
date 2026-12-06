// Client-side prediction and reconciliation for the local player.
//
// The problem being solved
// ------------------------
// The server is the authority, but waiting for it would make every key press
// feel late by a full round trip. So the client runs the SAME movement code on
// its own copy of the player (prediction) and shows the result immediately.
// Later the server's result for the same input arrives; usually it agrees,
// and when it does not, the client has to adopt the server's version without
// throwing away the inputs it has already applied since (reconciliation).
//
// How this version works: exact replay by sequence number
// -------------------------------------------------------
// Every predicted tick is stored as { seq, input, state }. The server applies
// each input exactly once (see server/input-queue.js) and every state message
// says which seq it last applied (`ack`). Reconciliation is then precise:
//
//   1. Entries older than `ack` are confirmed and can be forgotten.
//   2. The entry for `ack` is compared with the server's state. Within
//      RECONCILE_POSITION_EPSILON and with the very same velocity: done,
//      nothing to correct. The velocity is compared too because a held
//      input at the top of a jump (design.md D23) can change it by a whole
//      tick of gravity while moving the player by a tenth of a millimetre;
//      left alone, that difference would only show as a larger correction
//      later. On a healthy link the velocities are the same bits.
//   3. Otherwise rewind: set the character to the server's position AND
//      velocity, then re-apply every stored input after `ack` with
//      world.step() between them, exactly as they were first predicted. The
//      player ends up where the server will end up once it has processed
//      those same inputs.
//
// "State" is the character's whole motion state (shared/physics.js):
// position and velocity. Velocity must be restored too: the next tick's
// movement starts from it, and its vertical part says whether the player is
// standing or falling (shared/movement.js), so a replay from the right
// position with the wrong velocity would diverge on the first replayed tick.
//
// Why this removes the constant snapping of the old design: the old reconciler
// matched server states to predictions by estimated time, so it compared states
// that were produced from DIFFERENT inputs or a different number of ticks, and
// almost always found a "mismatch". With sequence numbers the comparison is
// between results of the same inputs, so on a healthy link it matches to the
// last bit and nothing moves. Corrections only happen for a real cause: a late
// packet made the server hold or drop an input. (Other players are not a
// cause: characters pass through each other, see shared/movement.js.)
//
// Corrections return the shift they caused so the renderer can hide small ones
// (see client/loop.js); physics is never smoothed, only what is drawn.

import { applyPlayerInput, settleAfterStep } from '../shared/rules.js'
import { getCharacterState, setCharacterState } from '../shared/physics.js'
import { RECONCILE_POSITION_EPSILON, PREDICTION_HISTORY_MAX, SPAWN_HEIGHT } from '../shared/constants.js'

/**
 * @param {object} deps
 * @param {import('@dimforge/rapier3d-compat').World} deps.world  the client's world (the level and this character)
 * @param {import('../shared/physics.js').Character} deps.character  the local player's character
 * @param {{x:number,y:number,z:number}} [deps.spawn]  this player's spawn point (set from the welcome message)
 */
export function createPredictor({ world, character, spawn = { x: 0, y: SPAWN_HEIGHT, z: 0 } }) {
  const body = character.body
  /** @type {{ seq: number, input: object, state: ReturnType<typeof getCharacterState> }[]} oldest first */
  let history = []
  const stats = { corrections: 0, largestCorrection: 0, totalCorrection: 0, largestMismatch: 0 }

  /**
   * One simulated tick for this character, identical to the server's
   * per-player sequence. Returns true if it was teleported (a reset or a
   * respawn), so the renderer can snap instead of interpolating across the jump.
   */
  function simulate(input) {
    applyPlayerInput(character, input, spawn)
    world.step()
    const respawned = settleAfterStep(character, spawn)
    return input.reset === true || respawned
  }

  return {
    /**
     * Predict one tick: apply the input through the shared rules, step the
     * world, remember the result.
     * @param {import('../shared/input.js').InputSnapshot & { seq: number }} input
     * @returns {boolean} true if this tick teleported the character (reset/respawn)
     */
    step(input) {
      const teleported = simulate(input)
      history.push({ seq: input.seq, input, state: getCharacterState(character) })
      if (history.length > PREDICTION_HISTORY_MAX) history.shift()
      return teleported
    },

    /** The spawn point the reset and fall rules use. Comes from the welcome message. */
    setSpawn(point) {
      spawn = { x: point.x, y: point.y, z: point.z }
    },

    /**
     * Reconcile against the server's state for the local player.
     *
     * @param {{x:number,y:number,z:number,vx:number,vy:number,vz:number}} serverState
     * @param {number} ack  seq of the last input the server applied before producing serverState
     * @returns {{dx:number, dy:number, dz:number, mismatch:number} | null}
     *   how far the predicted PRESENT moved because of the correction, or null
     *   when nothing needed correcting (or nothing could be compared yet)
     */
    reconcile(serverState, ack) {
      // 1. Forget everything the server has confirmed before `ack`.
      while (history.length > 0 && history[0].seq < ack) history.shift()

      // Nothing comparable: the server has not applied any of our stored
      // inputs yet (ack = -1 right after joining), or it acked something we
      // no longer have. Wait for a later state rather than guess.
      if (history.length === 0 || history[0].seq !== ack) return null

      // 2. Compare prediction and authority for the SAME input.
      const predicted = history.shift().state // settled either way
      const mismatch = Math.hypot(serverState.x - predicted.x, serverState.y - predicted.y, serverState.z - predicted.z)
      stats.largestMismatch = Math.max(stats.largestMismatch, mismatch)
      const sameVelocity = serverState.vx === predicted.vx && serverState.vy === predicted.vy && serverState.vz === predicted.vz
      if (mismatch <= RECONCILE_POSITION_EPSILON && sameVelocity) return null

      // 3. Rewind to the server's result, then replay every input after it.
      const before = body.translation()
      const presentBefore = { x: before.x, y: before.y, z: before.z }

      setCharacterState(character, serverState)
      for (const entry of history) {
        simulate(entry.input)
        entry.state = getCharacterState(character) // so later comparisons use the corrected prediction
      }

      const after = body.translation()
      const correction = {
        dx: after.x - presentBefore.x,
        dy: after.y - presentBefore.y,
        dz: after.z - presentBefore.z,
        mismatch,
      }
      const size = Math.hypot(correction.dx, correction.dy, correction.dz)
      stats.corrections++
      stats.largestCorrection = Math.max(stats.largestCorrection, size)
      stats.totalCorrection += size
      return correction
    },

    /** Drop all stored predictions (on (re)join, when the server restarts our body). */
    reset() {
      history = []
    },

    /** Predicted ticks not yet acknowledged: how far ahead of the server we run. */
    get pending() { return history.length },

    stats,
  }
}
