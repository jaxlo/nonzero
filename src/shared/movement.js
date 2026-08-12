// The single entry point that turns an InputSnapshot into a physics impulse.
//
// Both the client (prediction) and the server (authority) call this so the
// "input -> body" path is identical on both sides. Crucially, it makes the
// Rapier rigid body's *quaternion* the runtime source of truth for facing:
//
//   1. Write the input's yaw into the body's rotation (as a quaternion built
//      by orientation.js — the only place the convention lives). Pitch is
//      intentionally NOT written to the body: the capsule only yaws; pitch is
//      a camera-only concern applied in getCameraBasis().
//   2. Read the body's rotation *back* and derive the ground movement basis
//      from it. Because the body's rotations are locked (see
//      shared/physics.js), physics can never perturb its orientation, so the
//      quaternion we read is exactly the one we wrote — there is no separate
//      yaw float that can drift out of sync.
//   3. Hand the basis to inputToImpulse(), which knows nothing about
//      orientation — it only combines forward/right with the WASD intents.
//
// The body's quaternion is therefore the one value movement, mesh rotation,
// and the camera all read from. There is structurally no way for movement
// and facing to disagree.

import RAPIER from '@dimforge/rapier3d-compat'
import {
  orientationFromYawPitch,
  getGroundBasisFromQuaternion,
  assertValidBasis,
} from './orientation.js'
import { inputToImpulse } from './input.js'

/**
 * Apply a player's input to their rigid body for the current tick, using the
 * body's quaternion as the single source of truth for orientation.
 *
 * Must be called before world.step(). The impulse is scaled by
 * MOVEMENT_SPEED * FIXED_DT * IMPULSE_MULTIPLIER (inside inputToImpulse) so the
 * force is identical on client and server.
 *
 * @param {RAPIER.RigidBody} body
 * @param {import('./input.js').InputSnapshot} input
 * @returns {{ x: number, z: number }} the impulse that was applied (for logging / tests)
 */
export function applyMovementInput(body, input) {
  // 1. Write the player's yaw into the body's quaternion. The body only yaws;
  //    pitch is camera-only, so it is deliberately omitted here.
  const orient = orientationFromYawPitch(input.yaw, 0)
  body.setRotation(
    { x: orient.x, y: orient.y, z: orient.z, w: orient.w },
    true // wakeUp
  )

  // 2. Read the body's actual rotation back and derive the horizontal
  //    movement basis from it — never from a separate yaw float.
  const rot = body.rotation()
  const basis = getGroundBasisFromQuaternion(rot)

  // Catch any regression in the orientation convention immediately in dev.
  assertValidBasis(basis, 'movement')

  // 3. Movement is pure basis + WASD — no trig, no convention knowledge.
  const impulse = inputToImpulse(input, basis)

  body.applyImpulse(
    new RAPIER.Vector3(impulse.x, 0, impulse.z),
    true // wakeUp
  )

  return impulse
}
