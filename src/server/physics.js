// Server-side physics world setup.
//
// The server runs the AUTHORITATIVE Rapier world: every connected player gets
// a dynamic body here (created on connect in players.js), and the server
// applies each player's latest input every tick. Static geometry (the floor)
// is created via the shared factory so it is identical to the client.

import { initRapier, createPhysicsWorld } from '../shared/physics.js'
import { GRAVITY } from '../shared/constants.js'

/**
 * Initialise the server's authoritative physics world.
 *
 * @returns {Promise<{ world: RAPIER.World }>}
 */
export async function initServerPhysics() {
  await initRapier()
  const world = createPhysicsWorld()

  console.log(`[server] Physics world created with gravity (${GRAVITY.x}, ${GRAVITY.y}, ${GRAVITY.z})`)

  return { world }
}
