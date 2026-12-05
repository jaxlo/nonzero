// Game rules that both the client and the server apply to a player every tick.
//
// Movement (shared/movement.js) is only part of what happens to a player in a
// tick. This module adds the gameplay rules around it and fixes the ORDER in
// which everything is applied, so the client's prediction and the server's
// authority run the exact same sequence:
//
//   before world.step():  applyPlayerInput(body, input, spawn)
//       1. if the input carries a reset (R was pressed), respawn
//       2. apply movement for this tick
//   after world.step():   settleAfterStep(body, spawn)
//       3. if the body has fallen off the world, respawn
//
// Respawning is a rule, not a server command, on purpose. Because the client
// applies the same rule to the same input, pressing R moves the local player
// to the spawn point instantly, and when the server's result for that input
// arrives it matches (see client/prediction.js), so there is no correction.
// The server still has the last word: a client that skipped the rule would
// simply be corrected back to where the server put it.
//
// The reset flag is one-shot: it is true for the single tick in which R was
// pressed. server/input-queue.js clears it when it re-applies a held input,
// so a late packet can never respawn a player twice.

import { applyMovementInput } from './movement.js'
import { FALL_RESET_Y } from './constants.js'

/**
 * Put a body back at its spawn point, standing still. Rotation is left
 * alone: the player keeps facing the way they were looking, which is less
 * disorienting than snapping the camera around.
 *
 * @param {import('@dimforge/rapier3d-compat').RigidBody} body
 * @param {{x:number, y:number, z:number}} spawn
 */
export function respawnBody(body, spawn) {
  body.setTranslation({ x: spawn.x, y: spawn.y, z: spawn.z }, true)
  body.setLinvel({ x: 0, y: 0, z: 0 }, true)
}

/** True when the body has fallen far enough below the floor to count as gone. */
export function hasFallenOut(body) {
  return body.translation().y < FALL_RESET_Y
}

/**
 * Everything that happens to a player BEFORE the physics step: a requested
 * reset, then this tick's movement. Call once per tick on both sides.
 *
 * @param {import('@dimforge/rapier3d-compat').RigidBody} body
 * @param {import('./input.js').InputSnapshot} input
 * @param {{x:number, y:number, z:number}} spawn
 */
export function applyPlayerInput(body, input, spawn) {
  if (input.reset === true) respawnBody(body, spawn)
  applyMovementInput(body, input)
}

/**
 * Everything that happens to a player AFTER the physics step. Call once per
 * tick on both sides, after world.step().
 *
 * @param {import('@dimforge/rapier3d-compat').RigidBody} body
 * @param {{x:number, y:number, z:number}} spawn
 * @returns {boolean} true if the player was respawned for falling out
 */
export function settleAfterStep(body, spawn) {
  if (!hasFallenOut(body)) return false
  respawnBody(body, spawn)
  return true
}
