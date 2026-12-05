// The SINGLE source of truth for the player's orientation convention.
//
// Every consumer of "which way is forward / right" — movement, mesh rotation,
// camera — must go through this module. No other module is allowed to know
// how an angle or a quaternion maps to a direction vector. That way, if the
// convention ever changes, it changes in exactly one place and everything
// downstream updates for free instead of being re-synced by hand.
//
// This module is pure math (THREE.Vector3 / THREE.Quaternion only) — it has no
// dependency on Rapier, so it can be imported by both the client and the
// server and unit-tested in isolation. Rapier rotations are passed in as
// plain {x,y,z,w} objects (which is exactly what body.rotation() returns);
// see asQuaternion().

import { Vector3, Quaternion, Euler } from 'three'

// World up axis — right-handed Three.js convention (+Y).
const UP = Object.freeze(new Vector3(0, 1, 0))

// Local forward direction before any rotation is applied (+Z). The whole
// convention is anchored here: at yaw=0 the player faces +Z.
const LOCAL_FORWARD = Object.freeze(new Vector3(0, 0, 1))

// Tolerance for the dev invariant checks (orthonormality of the basis).
const EPSILON = 1e-5

/**
 * Resolve to `true` in a development environment, `false` in production.
 * Works across Vite (client) and plain Node (server): in Vite dev
 * `import.meta.env.DEV` is true; in Node `NODE_ENV` defaults to anything-but
 * -'production'. The dev-only invariant checks are gated on this so they can
 * never crash a production build.
 */
const DEV = (() => {
  try {
    if (import.meta.env && import.meta.env.DEV) return true
  } catch { /* import.meta.env is undefined in plain Node — fall through */ }
  try {
    if (typeof process !== 'undefined' && process.env && process.env.NODE_ENV !== 'production') return true
  } catch { /* no process object (browser prod build) — fall through */ }
  return false
})()

/**
 * Normalise any quaternion-like ({x,y,z,w}) into a THREE.Quaternion.
 * Accepts a THREE.Quaternion (returned as-is) or the plain object returned
 * by `RAPIER.RigidBody.rotation()`, so orientation.js never needs to import
 * Rapier.
 *
 * @param {{x:number,y:number,z:number,w:number}|THREE.Quaternion} q
 * @returns {THREE.Quaternion}
 */
export function asQuaternion(q) {
  if (q instanceof Quaternion) return q
  return new Quaternion(q.x, q.y, q.z, q.w)
}

/**
 * Build an orientation quaternion from a yaw / pitch pair.
 *
 * Yaw rotates around the world up axis (+Y); pitch rotates around the local
 * right (X) axis. The Euler order is 'YXZ' so yaw is applied first
 * (outermost), matching a typical FPS / third-person camera.
 *
 * This is the ONLY place that turns angles into a rotation. Downstream code
 * must call getBasisFromQuaternion() / getGroundBasisFromQuaternion() and
 * never re-derive directions from trig itself.
 *
 * @param {number} yaw    — horizontal facing angle (radians)
 * @param {number} [pitch=0] — vertical facing angle (radians)
 * @returns {THREE.Quaternion}
 */
export function orientationFromYawPitch(yaw, pitch = 0) {
  return new Quaternion().setFromEuler(new Euler(pitch, yaw, 0, 'YXZ'))
}

/**
 * Derive the full 3D forward / right basis from an orientation quaternion.
 *
 *   forward = quaternion * (0, 0, 1)   — the direction the player faces
 *   right   = forward × up            — the player's right hand
 *
 * In a right-handed system at yaw=0 (forward = +Z) the player's right is
 * therefore -X, NOT +X. This is the convention the rest of the codebase
 * must honour, and it lives here and nowhere else.
 *
 * @param {{x:number,y:number,z:number,w:number}|THREE.Quaternion} quaternion
 * @returns {{ forward: THREE.Vector3, right: THREE.Vector3 }}
 */
export function getBasisFromQuaternion(quaternion) {
  const q = asQuaternion(quaternion)
  const forward = LOCAL_FORWARD.clone().applyQuaternion(q)
  const right = new Vector3().crossVectors(forward, UP)
  return { forward, right }
}

/**
 * Derive the ground (horizontal) movement basis from an orientation
 * quaternion. The forward vector is projected onto the XZ plane and
 * renormalised, so WASD movement is always horizontal regardless of any
 * pitch encoded in the quaternion — looking up/down never makes the player
 * fly. `right` is recomputed from the horizontal forward so it stays
 * perpendicular and unit-length.
 *
 * This is what movement (inputToMoveDirection) consumes.
 *
 * @param {{x:number,y:number,z:number,w:number}|THREE.Quaternion} quaternion
 * @returns {{ forward: THREE.Vector3, right: THREE.Vector3 }}
 */
export function getGroundBasisFromQuaternion(quaternion) {
  const q = asQuaternion(quaternion)
  const forward = LOCAL_FORWARD.clone().applyQuaternion(q)
  forward.y = 0
  const horizontalLen = forward.length()
  // Guard against the degenerate case where forward points straight up/down
  // (horizontal length ~0). For a yaw-only body quaternion this never
  // happens; the fallback keeps the function total regardless.
  if (horizontalLen < EPSILON) {
    forward.set(0, 0, 1)
  } else {
    forward.divideScalar(horizontalLen)
  }
  const right = new Vector3().crossVectors(forward, UP)
  return { forward, right }
}

/**
 * Build the camera's basis from the body's orientation quaternion (the
 * source of truth for yaw) composed with a separate pitch rotation.
 *
 * Pitch is applied in the body's local frame (after yaw) as a rotation about
 * the local X axis. The sign is chosen so that a positive pitch (looking up)
 * tilts the forward vector upward — the body's yaw is never re-derived from
 * a float, it is read directly from its quaternion.
 *
 * This is the quaternion-based replacement for the old hand-rolled
 * `Math.sin(yaw)/Math.cos(yaw)` camera math; it extends cleanly to pitch and
 * later to camera-relative movement.
 *
 * @param {{x:number,y:number,z:number,w:number}|THREE.Quaternion} bodyQuaternion
 * @param {number} pitch — vertical look angle (radians)
 * @returns {{ forward: THREE.Vector3, right: THREE.Vector3 }}
 */
export function getCameraBasis(bodyQuaternion, pitch) {
  const yawQuat = asQuaternion(bodyQuaternion).clone()
  const pitchQuat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -pitch)
  const camQuat = yawQuat.multiply(pitchQuat)
  return getBasisFromQuaternion(camQuat)
}

/**
 * Convenience: build the camera basis directly from a live yaw float + pitch.
 * Delegates to getCameraBasis via orientationFromYawPitch, so there is still
 * only one implementation of the camera-basis convention. Use this at render
 * rate with the live yaw/pitch (not the body's tick-rate quaternion) so the
 * camera updates smoothly every frame instead of stepping at tick rate.
 *
 * @param {number} yaw
 * @param {number} pitch
 * @returns {{ forward: THREE.Vector3, right: THREE.Vector3 }}
 */
export function getCameraBasisFromYaw(yaw, pitch) {
  return getCameraBasis(orientationFromYawPitch(yaw, 0), pitch)
}

/**
 * Convenience: derive the full basis directly from a yaw / pitch pair. Builds
 * the quaternion via orientationFromYawPitch() and delegates to
 * getBasisFromQuaternion(), so there is still only one definition of
 * "forward". Useful for the init invariant check and for tests.
 *
 * @param {number} yaw
 * @param {number} [pitch=0]
 * @returns {{ forward: THREE.Vector3, right: THREE.Vector3 }}
 */
export function getBasis(yaw, pitch = 0) {
  return getBasisFromQuaternion(orientationFromYawPitch(yaw, pitch))
}

/**
 * Recover the yaw angle from an orientation quaternion. Yaw is defined as the
 * heading of the forward vector on the XZ plane, consistent with
 * getBasis()/forward = (sin(yaw), 0, cos(yaw)):
 *
 *   yaw = atan2(forward.x, forward.z)
 *
 * This is the inverse of orientationFromYawPitch for the yaw component and is
 * used to serialize the body's authoritative orientation as the single `yaw`
 * field in state broadcasts. Reading it from the quaternion (rather than a
 * stored yaw float) keeps the body's quaternion the single source of truth.
 *
 * @param {{x:number,y:number,z:number,w:number}|THREE.Quaternion} quaternion
 * @returns {number} yaw in radians
 */
export function yawFromQuaternion(quaternion) {
  const q = asQuaternion(quaternion)
  const forward = LOCAL_FORWARD.clone().applyQuaternion(q)
  return Math.atan2(forward.x, forward.z)
}

/**
 * Dev-only invariant: a valid movement basis is orthonormal — forward is
 * unit-length and forward ⊥ right. Running this on init / every tick in dev
 * catches any future regression in the convention instantly and costs
 * nothing in production (it is a no-op there).
 *
 * @param {{ forward: THREE.Vector3, right: THREE.Vector3 }} basis
 * @param {string} [label='basis'] — context label for the assertion message
 */
export function assertValidBasis(basis, label = 'basis') {
  if (!DEV) return
  const { forward, right } = basis
  const forwardLen = forward.length()
  const dot = forward.dot(right)
  if (Math.abs(forwardLen - 1) > EPSILON) {
    throw new Error(
      `[orientation] invariant violated (${label}): forward.length() = ${forwardLen}, expected 1.0`
    )
  }
  if (Math.abs(dot) > EPSILON) {
    throw new Error(
      `[orientation] invariant violated (${label}): forward·right = ${dot}, expected 0 (basis not orthonormal)`
    )
  }
}
