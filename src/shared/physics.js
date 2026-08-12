// Shared physics world creation.
// Both client and server call createPhysicsWorld() to get an identical
// Rapier World — same gravity, same floor collider — so that "Rapier
// stepping identically in isolation" holds true.
//
// Per netcode.md §7: "Keep client and server using the same collider/mesh
// data for static geometry (load from the same source asset)".

import RAPIER from '@dimforge/rapier3d-compat'
import { GRAVITY, FLOOR_SIZE, FLOOR_THICKNESS, FIXED_DT } from './constants.js'

/**
 * Initialise the Rapier WASM runtime (idempotent — safe to call on both
 * client and server).
 */
export async function initRapier() {
  await RAPIER.init({})
}

/**
 * Create a Rapier World with the shared gravity vector and a static floor
 * collider.  Both client and server use this so the physics setup is
 * identical.
 *
 * @returns {RAPIER.World}
 */
export function createPhysicsWorld() {
  const world = new RAPIER.World(
    new RAPIER.Vector3(GRAVITY.x, GRAVITY.y, GRAVITY.z)
  )

  // Set the fixed timestep — identical on both client and server.
  // Per netcode.md §1: "Never call world.step() with a variable dt"
  world.timestep = FIXED_DT

  // Static floor — large cuboid centered at y=0
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(FLOOR_SIZE, FLOOR_THICKNESS, FLOOR_SIZE)
  )

  return world
}

/**
 * Create a player rigid body + capsule collider in the given world.
 *
 * @param {RAPIER.World} world
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {RAPIER.RigidBody}
 */
export function createPlayerBody(world, x = 0, y = 10, z = 0) {
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic())

  world.createCollider(
    RAPIER.ColliderDesc.capsule(
      0.5, // halfHeight
      0.5  // radius
    ),
    body
  )

  body.setTranslation(new RAPIER.Vector3(x, y, z))
  return body
}
