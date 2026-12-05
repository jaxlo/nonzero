// Tests for the character rig maths (src/bake/rig.js, src/bake/quat.js), on
// tiny hand-made rigs whose answers can be worked out on paper. The pose
// texture is read exactly the way the header of rig.js tells a shader author
// to read it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { quatFromAxisAngle, quatIdentity, quatMultiply, quatNormalize, quatRotate } from '../src/bake/quat.js'
import { applyBone, createRig, sampleAnimations, solvePose } from '../src/bake/rig.js'

const QUARTER = Math.PI / 2

function assertClose(actual, expected, tolerance, label) {
  assert.equal(actual.length, expected.length, `${label}: length`)
  for (let i = 0; i < expected.length; i++) {
    assert.ok(
      Math.abs(actual[i] - expected[i]) <= tolerance,
      `${label}: expected [${expected.join(', ')}] got [${actual.join(', ')}]`
    )
  }
}

/** One bone's transform in one row, read as the header of rig.js documents. */
function readBone(texture, row, bone) {
  const at = (row * texture.layout.width + 2 * bone) * 4
  return {
    q: Array.from(texture.data.subarray(at, at + 4)),
    t: Array.from(texture.data.subarray(at + 4, at + 7)),
    spare: texture.data[at + 7],
  }
}

// ------------------------------------------------------------ quaternions --

test('quaternion rotations follow the right-hand rule documented in quat.js', () => {
  assertClose(quatRotate(quatFromAxisAngle([1, 0, 0], QUARTER), [0, 1, 0]), [0, 0, 1], 1e-12, 'around X, +Y goes to +Z')
  assertClose(quatRotate(quatFromAxisAngle([0, 1, 0], QUARTER), [0, 0, 1]), [1, 0, 0], 1e-12, 'around Y, +Z goes to +X')
  assertClose(quatRotate(quatFromAxisAngle([0, 0, 1], QUARTER), [1, 0, 0]), [0, 1, 0], 1e-12, 'around Z, +X goes to +Y')
  assertClose(quatRotate(quatIdentity(), [1, 2, 3]), [1, 2, 3], 0, 'identity')
})

test('quatMultiply(a, b) applies b first and then a', () => {
  const a = quatFromAxisAngle([0, 1, 0], 0.7)
  const b = quatFromAxisAngle([1, 0, 0], -1.1)
  const v = [0.3, -0.8, 0.5]
  assertClose(quatRotate(quatMultiply(a, b), v), quatRotate(a, quatRotate(b, v)), 1e-12, 'composition')
})

test('quaternion maths agrees with Three.js, which the renderer uses', () => {
  const a = quatNormalize([0.2, -0.5, 0.1, 0.8])
  const b = quatNormalize([-0.4, 0.3, 0.6, 0.5])
  const product = new Quaternion(...a).multiply(new Quaternion(...b))
  assertClose(quatMultiply(a, b), product.toArray(), 1e-12, 'product')
  const rotated = new Vector3(0.3, -0.8, 0.5).applyQuaternion(new Quaternion(...a))
  assertClose(quatRotate(a, [0.3, -0.8, 0.5]), rotated.toArray(), 1e-12, 'rotation')
})

// ------------------------------------------------------- rig and kinematics --

// An arm pointing along +X: shoulder at (0, 1, 0), elbow 1 m out, wrist 1 m
// further.
const ARM = createRig([
  { name: 'shoulder', parent: null, offset: [0, 1, 0] },
  { name: 'elbow', parent: 'shoulder', offset: [1, 0, 0] },
  { name: 'wrist', parent: 'elbow', offset: [1, 0, 0] },
])

test('createRig indexes the joints and accumulates bind positions', () => {
  assert.deepEqual(ARM.names, ['shoulder', 'elbow', 'wrist'])
  assert.deepEqual(ARM.parents, [-1, 0, 1])
  assert.deepEqual(ARM.bindPositions, [[0, 1, 0], [1, 1, 0], [2, 1, 0]])
  assert.equal(ARM.index.get('wrist'), 2)
})

test('createRig rejects a parent that is not declared earlier, and duplicate names', () => {
  assert.throws(() => createRig([
    { name: 'hand', parent: 'arm', offset: [0, 0, 0] },
    { name: 'arm', parent: null, offset: [0, 0, 0] },
  ]), /parent "arm"/)
  assert.throws(() => createRig([
    { name: 'arm', parent: null, offset: [0, 0, 0] },
    { name: 'arm', parent: null, offset: [0, 0, 0] },
  ]), /declared twice/)
})

/** In the bind pose every bone's transform is exactly (identity, zero). */
function assertBindPoseIsIdentity(rig) {
  const { q, t, joints } = solvePose(rig)
  for (let i = 0; i < rig.names.length; i++) {
    assert.deepEqual(q[i], [0, 0, 0, 1], `q of ${rig.names[i]}`)
    assert.deepEqual(t[i], [0, 0, 0], `t of ${rig.names[i]}`)
    assert.deepEqual(joints[i], rig.bindPositions[i], `joint ${rig.names[i]}`)
  }
}

test('the bind pose gives every bone the identity transform', () => {
  assertBindPoseIsIdentity(ARM)
})

test('forward kinematics: a parent rotation carries the children, a child rotation does not move the parent', () => {
  // Raise the whole arm by 90 degrees (around +Z, +X goes to +Y), and bend
  // the elbow by another 90 degrees the same way.
  const up = quatFromAxisAngle([0, 0, 1], QUARTER)
  const { q, t, joints } = solvePose(ARM, { rotations: { shoulder: up, elbow: up } })

  assertClose(joints[0], [0, 1, 0], 1e-12, 'shoulder stays')
  assertClose(joints[1], [0, 2, 0], 1e-12, 'elbow is now above the shoulder')
  assertClose(joints[2], [-1, 2, 0], 1e-12, 'forearm points to -X after two quarter turns')

  // q * v + t moves bind-pose points with their bone: the joint itself, and
  // a point halfway along the forearm.
  for (let i = 0; i < 3; i++) {
    assertClose(applyBone(q[i], t[i], ARM.bindPositions[i]), joints[i], 1e-12, `joint ${i}`)
  }
  assertClose(applyBone(q[1], t[1], [1.5, 1, 0]), [-0.5, 2, 0], 1e-12, 'mid-forearm')
  // The wrist has no rotation of its own, so it shares the elbow's.
  assertClose(q[2], q[1], 1e-12, 'wrist rotation')
})

test('the root offset moves the whole figure without rotating it', () => {
  const { q, t, joints } = solvePose(ARM, { root: [0, 0.25, -1] })
  assertClose(joints[2], [2, 1.25, -1], 1e-12, 'wrist')
  assert.deepEqual(q[2], [0, 0, 0, 1])
  assertClose(t[2], [0, 0.25, -1], 1e-12, 'translation')
})

test('a pose is normalised on the way in and may not name an unknown joint', () => {
  const double = solvePose(ARM, { rotations: { shoulder: [0, 0, 2, 2] } })
  assertClose(double.joints[1], [0, 2, 0], 1e-12, 'a quaternion of length 2.8 still turns 90 degrees')
  assert.throws(() => solvePose(ARM, { rotations: { sholder: [0, 0, 0, 1] } }), /unknown joint "sholder"/)
})

// ------------------------------------------------------------ pose texture --

test('sampleAnimations lays the texture out as its header documents', () => {
  const wave = (phase) => ({ rotations: { elbow: quatFromAxisAngle([0, 0, 1], phase * 2 * Math.PI) }, root: [0, phase, 0] })
  const clips = [
    { name: 'still', loop: true, duration: 1, pose: () => ({}) },
    { name: 'wave', loop: true, duration: 2, pose: wave },
  ]
  const texture = sampleAnimations(ARM, clips, 4)

  assert.equal(texture.bones, 3)
  assert.equal(texture.frames, 8)
  assert.deepEqual(texture.layout, { width: 6, height: 8, texelsPerBone: 2, floatsPerTexel: 4 })
  assert.ok(texture.data instanceof Float32Array)
  assert.equal(texture.data.length, 8 * 6 * 4)
  assert.deepEqual(texture.clips, [
    { name: 'still', firstFrame: 0, frameCount: 4, loop: true, duration: 1 },
    { name: 'wave', firstFrame: 4, frameCount: 4, loop: true, duration: 2 },
  ])

  // The clip that never moves is the bind pose: identity in every row.
  for (let row = 0; row < 4; row++) {
    for (let bone = 0; bone < 3; bone++) {
      assert.deepEqual(readBone(texture, row, bone), { q: [0, 0, 0, 1], t: [0, 0, 0], spare: 0 })
    }
  }

  // Frame 1 of 'wave' is phase 1/4: row 5 holds exactly what solvePose says.
  const expected = solvePose(ARM, wave(0.25))
  for (let bone = 0; bone < 3; bone++) {
    const stored = readBone(texture, 5, bone)
    assertClose(stored.q, expected.q[bone], 1e-6, `q of bone ${bone}`)
    assertClose(stored.t, expected.t[bone], 1e-6, `t of bone ${bone}`)
  }
})

test('stored quaternions have w >= 0 even when the pose turns past 180 degrees', () => {
  const spin = (phase) => ({ rotations: { shoulder: quatFromAxisAngle([0, 0, 1], phase * 2 * Math.PI) } })
  const texture = sampleAnimations(ARM, [{ name: 'spin', loop: true, duration: 1, pose: spin }], 8)
  for (let row = 0; row < 8; row++) {
    const { q, t } = readBone(texture, row, 2)
    assert.ok(q[3] >= 0, `row ${row}: w = ${q[3]}`)
    // Flipping the sign must not change where the wrist goes.
    const angle = (row / 8) * 2 * Math.PI
    assertClose(applyBone(q, t, [2, 1, 0]), [2 * Math.cos(angle), 1 + 2 * Math.sin(angle), 0], 1e-6, `wrist in row ${row}`)
  }
})

test('a looping clip is sampled on [0, 1) and a one-shot clip on [0, 1]', () => {
  const seen = { loop: [], once: [] }
  sampleAnimations(ARM, [
    { name: 'loop', loop: true, duration: 1, pose: (phase) => { seen.loop.push(phase); return {} } },
    { name: 'once', loop: false, duration: 1, pose: (phase) => { seen.once.push(phase); return {} } },
  ], 5)
  assert.deepEqual(seen.loop, [0, 0.2, 0.4, 0.6, 0.8])
  assert.deepEqual(seen.once, [0, 0.25, 0.5, 0.75, 1])
})

test('sampleAnimations refuses a pose that is not finite, and a bad frame count', () => {
  const broken = { name: 'broken', loop: true, duration: 1, pose: () => ({ rotations: { elbow: [0, 0, 0, 0] } }) }
  assert.throws(() => sampleAnimations(ARM, [broken], 4), /clip "broken".*"elbow"/)
  const adrift = { name: 'adrift', loop: true, duration: 1, pose: () => ({ root: [0, NaN, 0] }) }
  assert.throws(() => sampleAnimations(ARM, [adrift], 4), /clip "adrift"/)
  assert.throws(() => sampleAnimations(ARM, [], 0), /framesPerClip/)
  assert.throws(() => sampleAnimations(ARM, [], 2.5), /framesPerClip/)
})
