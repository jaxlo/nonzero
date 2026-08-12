// Server-side player management.
//
// Per netcode.md §4: "The server applies each player's input to their
// respective rigid body in the authoritative Rapier world, in tick order."
//
// For step 1 (no networking, just gravity) the server maintains a single
// test player with no input.  This module is structured so that adding
// networked players later is a natural extension.

import RAPIER from '@dimforge/rapier3d-compat'
import { createEmptyInput, inputToImpulse } from '../shared/input.js'

/**
 * A server-side player record.
 * @typedef {Object} ServerPlayer
 * @property {string} id
 * @property {RAPIER.RigidBody} body
 * @property {InputSnapshot} input
 */

/**
 * Create a new server player.
 *
 * @param {string} id
 * @param {RAPIER.RigidBody} body
 * @returns {ServerPlayer}
 */
export function createServerPlayer(id, body) {
  return {
    id,
    body,
    input: createEmptyInput(0),
  }
}

/**
 * Apply a player's input to their rigid body for the current tick.
 *
 * Per netcode.md §4: inputs are applied before world.step().
 * The impulse is scaled by MOVEMENT_SPEED * FIXED_DT * IMPULSE_MULTIPLIER
 * (computed in shared/input.js) so the force is identical on both sides.
 *
 * @param {ServerPlayer} player
 */
export function applyInputToPlayer(player) {
  const impulse = inputToImpulse(player.input)
  player.body.applyImpulse(
    new RAPIER.Vector3(impulse.x, 0, impulse.z),
    true
  )
}
