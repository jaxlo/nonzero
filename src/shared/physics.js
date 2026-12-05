// Shared physics world creation.
//
// Both the client and the server build their Rapier world through this file,
// so the two worlds agree on everything that affects a player's motion:
// gravity, the fixed timestep, the floor, and the player collider shape.
// That agreement is what makes client-side prediction possible: the client
// steps its copy of the player forward with the same code and the same
// numbers, so under normal conditions it lands exactly where the server does.
//
// What the two worlds do NOT share: the server world contains every player's
// body, while a client world contains only its own player (remote players are
// drawn from interpolated server snapshots and have no body on the client).
// A collision between two players is therefore something only the server
// sees, and the client learns about it through a reconciliation correction.

import RAPIER from '@dimforge/rapier3d-compat'
import {
  GRAVITY, FLOOR_SIZE, FLOOR_THICKNESS, FIXED_DT,
  PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT,
} from './constants.js'

/**
 * Initialise the Rapier WASM runtime. Idempotent, so both the client and
 * the server (and tests that create several worlds) can call it freely.
 */
export async function initRapier() {
  await RAPIER.init({})
}

/**
 * Create a Rapier World with the shared gravity vector and the static floor.
 *
 * @returns {RAPIER.World}
 */
export function createPhysicsWorld() {
  const world = new RAPIER.World(new RAPIER.Vector3(GRAVITY.x, GRAVITY.y, GRAVITY.z))

  // Rapier is only deterministic when every step uses the same dt. The loop
  // code on both sides guarantees this by stepping in whole FIXED_DT chunks.
  world.timestep = FIXED_DT

  // The floor is a box whose TOP surface sits exactly at y = 0, which is
  // where the client draws its floor grid. A cuboid's size is given in
  // half-extents and it is centred on its translation, so the centre has to
  // be lowered by one half-thickness. (Centred at the origin, the top would
  // be at y = +FLOOR_THICKNESS and every capsule would visibly float.)
  world.createCollider(
    RAPIER.ColliderDesc.cuboid(FLOOR_SIZE, FLOOR_THICKNESS, FLOOR_SIZE)
      .setTranslation(0, -FLOOR_THICKNESS, 0)
  )

  return world
}

/**
 * Create a player rigid body with its capsule collider.
 *
 * The capsule stands upright: a cylinder of half-height
 * PLAYER_CAPSULE_HALF_HEIGHT capped by two hemispheres of radius
 * PLAYER_CAPSULE_RADIUS, so the body's centre rests at
 * HALF_HEIGHT + RADIUS above the floor. The client meshes use the same two
 * constants so what you see is what collides.
 *
 * @param {RAPIER.World} world
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {RAPIER.RigidBody}
 */
export function createPlayerBody(world, x = 0, y = 10, z = 0) {
  // Rotations are locked so contacts and impulses can never tip or spin the
  // capsule. Its orientation is written explicitly from the player's yaw by
  // shared/movement.js, which makes the body's quaternion the single source
  // of truth for which way the player faces.
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().lockRotations())

  // Friction is zero because the controller in shared/movement.js sets the
  // horizontal velocity explicitly every tick. Floor friction would only fight
  // that (shaving ~mu*g*dt off the speed each step) and make MOVEMENT_SPEED a
  // lie. The Min combine rule means "use the smaller of the two colliders'
  // friction", so the floor's default friction cannot override the zero.
  world.createCollider(
    RAPIER.ColliderDesc.capsule(PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS)
      .setFriction(0)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min),
    body
  )

  body.setTranslation(new RAPIER.Vector3(x, y, z))
  return body
}
