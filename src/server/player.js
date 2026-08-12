// Server-side player management.
//
// Per netcode.md §4: "The server applies each player's input to their
// respective rigid body in the authoritative Rapier world, in tick order."
//
// For step 1 (no networking, just gravity) the server maintains a single
// test player with no input.  This module is structured so that adding
// networked players later is a natural extension.

import { createEmptyInput } from '../shared/input.js'
import { applyMovementInput } from '../shared/movement.js'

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
 * Delegates to shared/movement.js#applyMovementInput, which writes the
 * player's yaw into the body's quaternion (the single source of truth for
 * facing) and applies the movement impulse derived from it. This keeps the
 * server's "input -> body" path identical to the client's, so Rapier steps
 * identically in isolation on both sides.
 *
 * Per netcode.md §4: inputs are applied before world.step().
 *
 * @param {ServerPlayer} player
 */
export function applyInputToPlayer(player) {
  applyMovementInput(player.body, player.input)
}
