// Quaternion helpers for the bake (rig.js and the avatar's animations).
//
// A quaternion here is a plain array [x, y, z, w] and a vector is [x, y, z].
// Plain arrays, not THREE.Quaternion, for two reasons: poses are authored as
// data (design.md A4), and the numbers go straight into a Float32Array that a
// shader reads, so the storage order should be visible in the code that
// produces it. Every function returns a new array and never mutates its
// arguments, which keeps animation functions pure (design.md D8).
//
// Conventions, the same as Three.js and GLSL:
// - A unit quaternion [x, y, z, w] = [axis * sin(angle / 2), cos(angle / 2)]
//   rotates by `angle` around `axis` following the right-hand rule: with the
//   thumb along the axis, the fingers curl in the direction of rotation.
//   In this project's frame (+Y up, forward +Z, the character's left +X):
//     around +X: +Y turns toward +Z (an upright body leans forward; a limb
//                that hangs down swings BACKWARD)
//     around +Y: +Z turns toward +X (the character turns to its left)
//     around +Z: +X turns toward +Y (the left side rises)
// - quatMultiply(a, b) is "b first, then a", like matrices: rotating v by
//   the product equals rotating by b and then rotating the result by a.

/** The rotation that does nothing. */
export function quatIdentity() {
  return [0, 0, 0, 1]
}

/**
 * Rotation by `radians` around `axis`, which must be unit length.
 * @param {number[]} axis [x, y, z]
 * @param {number} radians
 */
export function quatFromAxisAngle(axis, radians) {
  const s = Math.sin(radians / 2)
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(radians / 2)]
}

/** The rotation "b first, then a" (the Hamilton product a * b). */
export function quatMultiply(a, b) {
  const [ax, ay, az, aw] = a
  const [bx, by, bz, bw] = b
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

/** `q` scaled to unit length. A zero quaternion yields NaN, on purpose: rig.js reports it. */
export function quatNormalize(q) {
  const length = Math.hypot(q[0], q[1], q[2], q[3])
  return [q[0] / length, q[1] / length, q[2] / length, q[3] / length]
}

/**
 * The vector `v` rotated by the unit quaternion `q`.
 *
 * This is the expanded form of q * v * conjugate(q) and it is written the way
 * the avatar's vertex shader has to write it:
 *   v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v)
 */
export function quatRotate(q, v) {
  const [qx, qy, qz, qw] = q
  const [vx, vy, vz] = v
  // inner = cross(q.xyz, v) + q.w * v
  const ix = qy * vz - qz * vy + qw * vx
  const iy = qz * vx - qx * vz + qw * vy
  const iz = qx * vy - qy * vx + qw * vz
  // v + 2 * cross(q.xyz, inner)
  return [
    vx + 2 * (qy * iz - qz * iy),
    vy + 2 * (qz * ix - qx * iz),
    vz + 2 * (qx * iy - qy * ix),
  ]
}
