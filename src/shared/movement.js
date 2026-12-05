// The single entry point that turns an InputSnapshot into motion of a player
// body. Both the client (prediction) and the server (authority) call this
// every tick, so the "input -> body" path is identical on both sides.
//
// How the player moves: a velocity-driven dynamic body
// ----------------------------------------------------
// The player is a dynamic Rapier body (so gravity and collisions apply), but
// its HORIZONTAL velocity is set directly each tick rather than pushed with
// forces. Each tick we compute the velocity the player wants (the WASD
// direction times MOVEMENT_SPEED) and move the current horizontal velocity
// toward it by at most MOVEMENT_ACCELERATION * FIXED_DT. The vertical
// component is left alone so gravity, landing and falling work normally.
//
// Why not applyImpulse() every tick? An impulse adds momentum, so holding a
// key would keep adding speed every tick with nothing to take it away: the
// previous implementation reached 90 units/s within a second and flew off the
// 40-unit floor. Setting velocity gives a hard top speed, a predictable stop
// when keys are released, and makes the server's job of judging a client's
// movement trivial (it never trusts anything but the booleans).
//
// Why not Rapier's KinematicCharacterController? It is a fine choice for
// stairs, slopes and moving platforms, but a dynamic body gets collisions
// with other players for free and keeps this file small enough to read.
//
// Orientation: the body's quaternion is the source of truth
// ---------------------------------------------------------
//   1. Write the input's yaw into the body's rotation, as a quaternion built
//      by orientation.js (the only place the angle convention lives). Pitch
//      is intentionally NOT written: the capsule only yaws; pitch is a
//      camera-only concern.
//   2. Read the rotation back and derive the ground movement basis from it.
//      Because the body's rotations are locked (shared/physics.js), physics
//      can never perturb its orientation, so what we read is what we wrote.
//   3. Hand the basis to inputToMoveDirection(), which knows nothing about
//      angles. It only combines forward/right with the WASD intents.

import {
  orientationFromYawPitch,
  getGroundBasisFromQuaternion,
  assertValidBasis,
} from './orientation.js'
import { inputToMoveDirection } from './input.js'
import { MOVEMENT_SPEED, MOVEMENT_ACCELERATION, FIXED_DT } from './constants.js'

/**
 * Apply one tick of a player's input to their rigid body.
 *
 * Must be called before world.step(). Deterministic: the same body state and
 * the same input always produce the same velocity, which is what lets the
 * client predict and replay what the server will compute.
 *
 * @param {import('@dimforge/rapier3d-compat').RigidBody} body
 * @param {import('./input.js').InputSnapshot} input
 * @returns {{ vx: number, vz: number }} the horizontal velocity that was set (for tests and logging)
 */
export function applyMovementInput(body, input) {
  // 1. Face the way the player is looking. Only yaw: the capsule never pitches.
  const orientation = orientationFromYawPitch(input.yaw, 0)
  body.setRotation({ x: orientation.x, y: orientation.y, z: orientation.z, w: orientation.w }, true)

  // 2. Derive the horizontal movement basis from the body's actual rotation,
  //    never from a separate yaw float that could drift out of sync.
  const basis = getGroundBasisFromQuaternion(body.rotation())
  assertValidBasis(basis, 'movement') // dev-only: catches a broken convention immediately

  // 3. Where the player wants to go, at full speed.
  const direction = inputToMoveDirection(input, basis)
  const targetVx = direction.x * MOVEMENT_SPEED
  const targetVz = direction.z * MOVEMENT_SPEED

  // 4. Move the current horizontal velocity toward the target, but by no more
  //    than one tick's worth of acceleration. The same rule covers speeding
  //    up, turning and braking, so releasing every key decelerates smoothly
  //    to a stop instead of freezing in place.
  const current = body.linvel()
  const dvx = targetVx - current.x
  const dvz = targetVz - current.z
  const needed = Math.hypot(dvx, dvz)
  const maxChange = MOVEMENT_ACCELERATION * FIXED_DT
  let vx, vz
  if (needed <= maxChange) {
    vx = targetVx
    vz = targetVz
  } else {
    const scale = maxChange / needed
    vx = current.x + dvx * scale
    vz = current.z + dvz * scale
  }

  // 5. Write it back, keeping whatever vertical velocity gravity has produced.
  body.setLinvel({ x: vx, y: current.y, z: vz }, true)

  return { vx, vz }
}
