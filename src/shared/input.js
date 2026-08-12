// Shared input sampling and serialization format.
//
// Per netcode.md §2:
//   "Sample input every fixed tick, not every render frame"
//   "Never send raw mouse deltas as 'state' — send discrete input commands"
//
// For step 1 (no networking) this is used by both the client (keyboard)
// and the server (test input) to produce a uniform InputSnapshot that
// gets applied to the physics world at each fixed tick.
//
// IMPORTANT: this module contains NO orientation knowledge — no sin/cos, no
// yaw->vector mapping. The facing basis is derived from the Rapier body's
// quaternion in shared/movement.js (the single source of truth) and passed
// in here. inputToImpulse() only knows how to combine a {forward, right}
// basis with the WASD intents. There is therefore structurally no way for
// movement and facing to disagree.

import { Vector3 } from 'three'
import { MOVEMENT_SPEED, IMPULSE_MULTIPLIER, FIXED_DT } from './constants.js'

/**
 * A snapshot of discrete input for a single fixed tick.
 *
 * yaw/pitch are carried so the body's orientation can be reconstructed from
 * the snapshot (and later serialized over the network); the movement basis
 * itself is NOT stored — it is derived from the authoritative body
 * quaternion in shared/movement.js.
 *
 * @typedef {Object} InputSnapshot
 * @property {number} tick         — the fixed-tick index this input belongs to
 * @property {boolean} forward     — W
 * @property {boolean} backward    — S
 * @property {boolean} left        — A
 * @property {boolean} right       — D
 * @property {number} yaw          — horizontal facing angle (radians)
 * @property {number} pitch        — vertical facing angle (radians)
 */

/**
 * Create an empty (all-false) input snapshot.
 * @param {number} tick
 * @returns {InputSnapshot}
 */
export function createEmptyInput(tick = 0) {
  return {
    tick,
    forward: false,
    backward: false,
    left: false,
    right: false,
    yaw: 0,
    pitch: 0,
  }
}

/**
 * Convert an InputSnapshot into a horizontal movement impulse (x, z) using a
 * pre-derived movement basis (forward / right). The basis is produced by
 * shared/orientation.js from the authoritative body quaternion — this
 * function does no trig and holds no convention knowledge; it only combines
 * the basis with the WASD intents.
 *
 *   move = forward * moveZ + right * moveX
 *
 * where moveZ is the forward/backward intent (W/S) and moveX is the
 * strafe intent (A/D). The result is scaled by speed, fixed dt, and the
 * impulse multiplier so the force is identical on client and server.
 *
 * @param {InputSnapshot} input
 * @param {{ forward: import('three').Vector3, right: import('three').Vector3 }} basis
 * @returns {{x: number, z: number}}  — impulse vector (y is handled by gravity)
 */
export function inputToImpulse(input, basis) {
  let moveX = 0 // strafe intent: +1 = right (D), -1 = left (A)
  let moveZ = 0 // forward intent: +1 = forward (W), -1 = backward (S)

  if (input.forward) moveZ += 1
  if (input.backward) moveZ -= 1
  if (input.left) moveX -= 1
  if (input.right) moveX += 1

  // Normalize diagonal movement so it isn't faster than cardinal movement.
  const lenSq = moveX * moveX + moveZ * moveZ
  if (lenSq > 0) {
    const len = Math.sqrt(lenSq)
    moveX /= len
    moveZ /= len
  }

  // Combine the (already world-space) basis vectors. No trig, no convention
  // knowledge — the basis is the single source of truth from orientation.js.
  const move = new Vector3()
    .addScaledVector(basis.forward, moveZ)
    .addScaledVector(basis.right, moveX)

  const scale = MOVEMENT_SPEED * FIXED_DT * IMPULSE_MULTIPLIER
  return {
    x: move.x * scale,
    z: move.z * scale,
  }
}
