// Game rules that both the client and the server apply to a player every tick.
//
// Movement (shared/movement.js) is only part of what happens to a player in a
// tick. This module adds the gameplay rules around it and fixes the ORDER in
// which everything is applied, so the client's prediction and the server's
// authority run the exact same sequence:
//
//   before world.step():  applyPlayerInput(character, input, spawn)
//       1. if the input carries a reset (R was pressed), respawn
//       2. apply movement for this tick (this decides the next position)
//   world.step()          the character arrives at that position
//   after world.step():   settleAfterStep(character, spawn)
//       3. if the character has fallen off the world, respawn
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
import { setCharacterState } from './physics.js'
import { FALL_RESET_Y } from './constants.js'

/**
 * Put a character back at its spawn point, standing still. Rotation is left
 * alone: the player keeps facing the way they were looking, which is less
 * disorienting than snapping the camera around.
 *
 * @param {import('./physics.js').Character} character
 * @param {{x:number, y:number, z:number}} spawn
 */
export function respawnCharacter(character, spawn) {
  setCharacterState(character, { x: spawn.x, y: spawn.y, z: spawn.z, vx: 0, vy: 0, vz: 0 })
}

/** True when the character has fallen far enough below the floor to count as gone. */
export function hasFallenOut(character) {
  return character.body.translation().y < FALL_RESET_Y
}

/**
 * Everything that happens to a player BEFORE the physics step: a requested
 * reset, then this tick's movement. Call once per tick on both sides.
 *
 * @param {import('./physics.js').Character} character
 * @param {import('./input.js').InputSnapshot} input
 * @param {{x:number, y:number, z:number}} spawn
 */
export function applyPlayerInput(character, input, spawn) {
  if (input.reset === true) respawnCharacter(character, spawn)
  applyMovementInput(character, input)
}

/**
 * Everything that happens to a player AFTER the physics step. Call once per
 * tick on both sides, after world.step().
 *
 * @param {import('./physics.js').Character} character
 * @param {{x:number, y:number, z:number}} spawn
 * @returns {boolean} true if the player was respawned for falling out
 */
export function settleAfterStep(character, spawn) {
  if (!hasFallenOut(character)) return false
  respawnCharacter(character, spawn)
  return true
}
