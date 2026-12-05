// Regression tests for the orientation convention (src/shared/orientation.js)
// and the WASD -> impulse mapping (src/shared/input.js).
//
// The convention under test, for a right-handed +Y-up world:
//   forward(yaw) = (sin yaw, 0, cos yaw)      yaw = 0 faces +Z
//   right(yaw)   = forward x up               so at yaw = 0, right is -X
//
// These tests exist because the convention used to be re-derived with
// sin/cos in several places and drifted apart (see the "fixed handedness
// bug" commit). Now orientation.js is the only implementation and this file
// is its safety net: if a future change breaks the mapping, W/A/S/D would
// move the player in the wrong direction and these assertions fail first.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import {
  orientationFromYawPitch,
  getGroundBasisFromQuaternion,
  getBasis,
  assertValidBasis,
} from '../src/shared/orientation.js'
import { inputToMoveDirection } from '../src/shared/input.js'

const UP = new Vector3(0, 1, 0)
const EPS = 1e-6

const expectedForward = (yaw) => new Vector3(Math.sin(yaw), 0, Math.cos(yaw))
const expectedRight = (yaw) => new Vector3().crossVectors(expectedForward(yaw), UP)

function assertVecClose(actual, expected, label) {
  assert.ok(
    Math.abs(actual.x - expected.x) < EPS &&
    Math.abs(actual.y - expected.y) < EPS &&
    Math.abs(actual.z - expected.z) < EPS,
    `${label}: expected (${expected.x}, ${expected.y}, ${expected.z}) got (${actual.x}, ${actual.y}, ${actual.z})`
  )
}

// inputToMoveDirection returns a unit {x, z} (or zero); lift it into a Vector3.
function moveDirection(keys, basis) {
  const { x, z } = inputToMoveDirection({ forward: false, backward: false, left: false, right: false, ...keys }, basis)
  return new Vector3(x, 0, z)
}

const YAWS = [
  ['spawn (yaw = 0)', 0],
  ['opposite (yaw = PI)', Math.PI],
  ['90 degrees left (yaw = PI/2)', Math.PI / 2],
  ['90 degrees right (yaw = -PI/2)', -Math.PI / 2],
  ['arbitrary (yaw = 0.7)', 0.7],
]

for (const [name, yaw] of YAWS) {
  test(`basis at ${name} is orthonormal and matches the documented convention`, () => {
    const basis = getGroundBasisFromQuaternion(orientationFromYawPitch(yaw, 0))
    assertValidBasis(basis, name) // throws in dev if not orthonormal
    assertVecClose(basis.forward, expectedForward(yaw), 'forward')
    assertVecClose(basis.right, expectedRight(yaw), 'right')
    assert.ok(Math.abs(basis.forward.length() - 1) < EPS, 'forward is unit length')
    assert.ok(Math.abs(basis.right.length() - 1) < EPS, 'right is unit length')
    assert.ok(Math.abs(basis.forward.dot(basis.right)) < EPS, 'forward is perpendicular to right')
  })

  test(`WASD at ${name} moves along the basis axes`, () => {
    const basis = getGroundBasisFromQuaternion(orientationFromYawPitch(yaw, 0))
    assertVecClose(moveDirection({ forward: true }, basis), expectedForward(yaw), 'W')
    assertVecClose(moveDirection({ backward: true }, basis), expectedForward(yaw).negate(), 'S')
    assertVecClose(moveDirection({ right: true }, basis), expectedRight(yaw), 'D')
    assertVecClose(moveDirection({ left: true }, basis), expectedRight(yaw).negate(), 'A')
  })
}

test('diagonal input is normalised so it is no faster than a single key', () => {
  const basis = getGroundBasisFromQuaternion(orientationFromYawPitch(0, 0))
  const single = inputToMoveDirection({ forward: true, backward: false, left: false, right: false }, basis)
  const diagonal = inputToMoveDirection({ forward: true, backward: false, left: false, right: true }, basis)
  const len = (v) => Math.hypot(v.x, v.z)
  assert.ok(Math.abs(len(single) - 1) < EPS, 'single key is unit length')
  assert.ok(Math.abs(len(diagonal) - 1) < EPS, 'diagonal is unit length too')
})

test('no key held gives the zero vector', () => {
  const basis = getGroundBasisFromQuaternion(orientationFromYawPitch(1.2, 0))
  assert.deepEqual(inputToMoveDirection({ forward: false, backward: false, left: false, right: false }, basis), { x: 0, z: 0 })
})

test('pitch never leaks into the ground movement basis', () => {
  const flat = getGroundBasisFromQuaternion(orientationFromYawPitch(0.7, 0))
  const pitched = getGroundBasisFromQuaternion(orientationFromYawPitch(0.7, 0.6))
  assert.ok(Math.abs(flat.forward.y) < EPS)
  assert.ok(Math.abs(pitched.forward.y) < EPS, 'looking up must not make WASD fly')
  assertVecClose(pitched.forward, flat.forward, 'ground forward with pitch')
})

test('the full (camera) basis does respond to pitch', () => {
  const flat = getBasis(0.5, 0)
  const pitched = getBasis(0.5, 0.4)
  assert.ok(Math.abs(flat.forward.y) < EPS)
  assert.ok(Math.abs(pitched.forward.y) > EPS)
})
