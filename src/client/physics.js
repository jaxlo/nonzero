// Client-side physics world setup.
//
// The client runs a full local Rapier world for PREDICTION of its own player:
// the same level and timestep as the server (shared/physics.js), and exactly
// one character, the local player. Remote players are drawn from interpolated
// server snapshots and have no character here (client/remote-players.js).

import { initRapier, createPhysicsWorld, createCharacter } from '../shared/physics.js'
import { SPAWN_HEIGHT } from '../shared/constants.js'

/**
 * @param {import('../shared/physics.js').Level} level  the static geometry; must be the server's
 * @returns {Promise<{ world: import('@dimforge/rapier3d-compat').World, character: import('../shared/physics.js').Character }>}
 */
export async function initClientPhysics(level) {
  await initRapier()
  const world = createPhysicsWorld(level)
  // Placed at the origin until the welcome message tells us our real spawn.
  const character = createCharacter(world, 0, SPAWN_HEIGHT, 0)
  return { world, character }
}
