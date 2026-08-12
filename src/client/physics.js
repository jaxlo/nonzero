// Client-side physics world setup.
//
// Per netcode.md §3: "The client is running a full local physics world"
// for prediction.  For step 1 (no networking), the client simulates its
// own player body with keyboard input — no server state to reconcile
// against yet.
//
// The physics world is created via the shared factory so that the setup
// (gravity, floor, collider shapes) is identical to the server.

import { initRapier, createPhysicsWorld, createPlayerBody } from '../shared/physics.js'
import { GRAVITY } from '../shared/constants.js'

/**
 * Initialise the client's Rapier physics world.
 *
 * @returns {Promise<{ world: RAPIER.World, playerBody: RAPIER.RigidBody }>}
 */
export async function initClientPhysics() {
  await initRapier()

  const world = createPhysicsWorld()

  // Create the player's predicted rigid body — starts above the floor
  const playerBody = createPlayerBody(world, 0, 10, 0)

  console.log(`[client] Physics world created with gravity (${GRAVITY.x}, ${GRAVITY.y}, ${GRAVITY.z})`)
  console.log('[client] Player body created at (0, 10, 0) — will fall under gravity')

  return { world, playerBody }
}
