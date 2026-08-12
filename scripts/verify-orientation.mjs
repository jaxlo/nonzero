// Temporary verification of the orientation convention + movement.
// Checks that, at every yaw the user reported, W moves along forward and
// D moves along the player's right (screen-right), using the real modules.

import { Vector3 } from 'three'
import {
  orientationFromYawPitch,
  getGroundBasisFromQuaternion,
  getBasis,
  assertValidBasis,
} from '../src/shared/orientation.js'
import { inputToImpulse } from '../src/shared/input.js'

const UP = new Vector3(0, 1, 0)

// True facing for a right-handed system: forward = (sin, 0, cos),
// right = forward x up = (-cos, 0, sin).
function expectedForward(yaw) {
  return new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
}
function expectedRight(yaw) {
  return new Vector3().crossVectors(expectedForward(yaw), UP)
}

function approx(a, b, eps = 1e-6) {
  return Math.abs(a - b) < eps
}
function vecApprox(v, e, eps = 1e-6) {
  return approx(v.x, e.x, eps) && approx(v.y, e.y, eps) && approx(v.z, e.z, eps)
}

// inputToImpulse returns {x, z}; wrap for comparison (y=0).
function moveFor(input, basis) {
  const { x, z } = inputToImpulse(input, basis)
  return new Vector3(x, 0, z)
}

let failures = 0
function check(label, cond) {
  if (!cond) {
    failures++
    console.error(`  FAIL: ${label}`)
  } else {
    console.log(`  ok:   ${label}`)
  }
}

const yaws = [
  { name: 'spawn (yaw=0)', yaw: 0 },
  { name: 'opposite (yaw=PI)', yaw: Math.PI },
  { name: '90 left (yaw=PI/2)', yaw: Math.PI / 2 },
  { name: '90 right (yaw=-PI/2)', yaw: -Math.PI / 2 },
]

console.log('--- orientation convention ---')
for (const { name, yaw } of yaws) {
  console.log(name)
  const basis = getGroundBasisFromQuaternion(orientationFromYawPitch(yaw, 0))
  assertValidBasis(basis, name) // throws in dev if not orthonormal
  check('forward matches (sin,0,cos)',
    vecApprox(basis.forward, expectedForward(yaw)))
  check('right matches forward x up',
    vecApprox(basis.right, expectedRight(yaw)))
  check('forward.unit', approx(basis.forward.length(), 1))
  check('right.unit', approx(basis.right.length(), 1))
  check('forward . right == 0', approx(basis.forward.dot(basis.right), 0))

  // W -> forward, D -> right, S -> -forward, A -> -right
  const w = moveFor({ forward: true, backward: false, left: false, right: false, yaw, pitch: 0 }, basis)
  const s = moveFor({ forward: false, backward: true, left: false, right: false, yaw, pitch: 0 }, basis)
  const d = moveFor({ forward: false, backward: false, left: false, right: true, yaw, pitch: 0 }, basis)
  const a = moveFor({ forward: false, backward: false, left: true, right: false, yaw, pitch: 0 }, basis)

  // Normalize for direction-only comparison (impulse is scaled).
  const dir = (v) => v.length() > 0 ? v.clone().normalize() : v
  check('W moves along forward', vecApprox(dir(w), expectedForward(yaw)))
  check('S moves along -forward', vecApprox(dir(s), expectedForward(yaw).negate()))
  check('D moves along right', vecApprox(dir(d), expectedRight(yaw)))
  check('A moves along -right', vecApprox(dir(a), expectedRight(yaw).negate()))
}

console.log('--- diagonal normalization ---')
{
  const basis = getGroundBasisFromQuaternion(orientationFromYawPitch(0, 0))
  const wd = moveFor({ forward: true, backward: false, left: false, right: true, yaw: 0, pitch: 0 }, basis)
  // |impulse| for a single key:
  const single = moveFor({ forward: true, backward: false, left: false, right: false, yaw: 0, pitch: 0 }, basis)
  check('diagonal |WD| == single |W| (normalized)', approx(wd.length(), single.length(), 1e-6))
}

console.log('--- pitch does not affect ground movement ---')
{
  const b0 = getGroundBasisFromQuaternion(orientationFromYawPitch(0.7, 0))
  const bp = getGroundBasisFromQuaternion(orientationFromYawPitch(0.7, 0.6))
  check('ground forward ignores pitch (y==0)', approx(b0.forward.y, 0) && approx(bp.forward.y, 0))
  check('ground forward identical with/without pitch',
    vecApprox(b0.forward, bp.forward))
}

console.log('--- camera basis responds to pitch ---')
{
  // re-import getCameraBasis via dynamic check using getBasis with pitch
  const flat = getBasis(0.5, 0)
  const pitched = getBasis(0.5, 0.4)
  check('pitched forward.y != 0', !approx(pitched.forward.y, 0, 1e-6))
  check('flat forward.y == 0', approx(flat.forward.y, 0, 1e-6))
}

console.log(`\n${failures === 0 ? 'ALL PASS' : failures + ' FAILURES'}`)
process.exit(failures === 0 ? 0 : 1)
