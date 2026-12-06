// Shared input format, and the mapping from WASD intents to a movement direction.
//
// An InputSnapshot is the ONLY thing a client sends about its own player, and
// it is what both sides feed to applyMovementInput() every tick. The client
// applies it to its predicted body immediately (so movement feels instant),
// the server applies it to the authoritative body when it arrives, and the
// client can re-apply a stored snapshot during reconciliation. Sending the
// player's *position* instead would let a modified client teleport at will;
// sending intents keeps the server in charge of what they mean.
//
// This module deliberately contains no orientation knowledge: no sin/cos, no
// yaw-to-vector mapping. The facing basis is derived from the body's
// quaternion in shared/orientation.js (the single source of truth) and passed
// in here; this file only combines it with the WASD intents. There is
// therefore structurally no way for movement and facing to disagree.

/**
 * A snapshot of discrete input for a single fixed tick.
 *
 * @typedef {Object} InputSnapshot
 * @property {number} seq        the client's tick index; the server acknowledges inputs by it
 * @property {boolean} forward   W
 * @property {boolean} backward  S
 * @property {boolean} left      A
 * @property {boolean} right     D
 * @property {number} yaw        horizontal facing angle in radians (0 faces +Z)
 * @property {boolean} reset     R was pressed this tick: respawn at the spawn point (one-shot)
 * @property {boolean} jump      Space was pressed this tick: jump if standing (one-shot)
 * @property {number} [pitch]    vertical look angle; client-only, never sent or applied to the body
 */

/**
 * Create an empty (all-false) input snapshot.
 * @param {number} seq
 * @returns {InputSnapshot}
 */
export function createEmptyInput(seq = 0) {
  return {
    seq,
    forward: false,
    backward: false,
    left: false,
    right: false,
    yaw: 0,
    reset: false,
    jump: false,
    pitch: 0,
  }
}

/**
 * Combine the WASD intents with the player's ground basis into a world-space
 * horizontal direction: a unit vector, or the zero vector when no key is held.
 *
 *   direction = forward * advance + right * strafe
 *
 * where advance is +1 for W, -1 for S and strafe is +1 for D, -1 for A.
 * Diagonals are normalised so that W+D is no faster than W alone. The result
 * is a pure direction: speed and acceleration are applied by
 * shared/movement.js, which owns the tunables.
 *
 * @param {InputSnapshot} input
 * @param {{ forward: {x:number,z:number}, right: {x:number,z:number} }} basis
 *   horizontal unit vectors from orientation.js (THREE.Vector3 works too)
 * @returns {{ x: number, z: number }}
 */
export function inputToMoveDirection(input, basis) {
  let strafe = 0  // +1 = right (D), -1 = left (A)
  let advance = 0 // +1 = forward (W), -1 = backward (S)
  if (input.forward) advance += 1
  if (input.backward) advance -= 1
  if (input.right) strafe += 1
  if (input.left) strafe -= 1

  const lengthSq = strafe * strafe + advance * advance
  if (lengthSq === 0) return { x: 0, z: 0 }

  const inv = 1 / Math.sqrt(lengthSq)
  strafe *= inv
  advance *= inv

  return {
    x: basis.forward.x * advance + basis.right.x * strafe,
    z: basis.forward.z * advance + basis.right.z * strafe,
  }
}
