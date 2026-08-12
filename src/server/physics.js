// Server-side physics world setup.
//
// Per netcode.md §7: "Server: Dynamic, authoritative" for the local player.
// The server creates its own Rapier World using the shared factory so that
// the physics setup (gravity, floor, colliders) is identical to the client.

import { initRapier, createPhysicsWorld, createPlayerBody } from '../shared/physics.js'
import { GRAVITY } from '../shared/constants.js'

/**
 * Initialise the server's physics simulation.
 *
 * @returns {{ world: RAPIER.World, playerBody: RAPIER.RigidBody }}
 */
export async function initServerPhysics() {
  await initRapier()

  const world = createPhysicsWorld()

  // Create the server's test player — starts above the floor and falls
  // under gravity.  No input is applied (per user's "just gravity" choice)
  // so we can verify that Rapier steps identically in isolation on both
  // sides.
  const playerBody = createPlayerBody(world, 0, 10, 0)

  console.log(`[server] Physics world created with gravity (${GRAVITY.x}, ${GRAVITY.y}, ${GRAVITY.z})`)
  console.log('[server] Player body created at (0, 10, 0) — will fall under gravity')

  return { world, playerBody }
}
