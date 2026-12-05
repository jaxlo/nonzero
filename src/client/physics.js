// Client-side physics world setup.
//
// The client runs a full local Rapier world for PREDICTION of its own player:
// the same floor, gravity and timestep as the server (shared/physics.js), and
// exactly one dynamic body, the local player. Remote players are drawn from
// interpolated server snapshots and have no body here (client/remote-players.js).

import { initRapier, createPhysicsWorld, createPlayerBody } from '../shared/physics.js'
import { SPAWN_HEIGHT } from '../shared/constants.js'

/**
 * @returns {Promise<{ world: import('@dimforge/rapier3d-compat').World, playerBody: import('@dimforge/rapier3d-compat').RigidBody }>}
 */
export async function initClientPhysics() {
  await initRapier()
  const world = createPhysicsWorld()
  // Placed at the origin until the welcome message tells us our real spawn.
  const playerBody = createPlayerBody(world, 0, SPAWN_HEIGHT, 0)
  return { world, playerBody }
}
