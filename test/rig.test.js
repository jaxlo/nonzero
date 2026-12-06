// Tests for the character rig (src/bake/rig.js, src/bake/quat.js) and the
// avatar built on it (assets/avatar/skeleton.js, animations.js).
//
// The first half checks the maths on tiny hand-made rigs whose answers can be
// worked out on paper. The second half checks the shipped avatar through the
// baked pose texture only, reading it exactly the way the header of rig.js
// tells a shader author to: if these pass, a vertex shader that follows that
// header draws limbs that keep their length, feet that stay on the floor and
// a run that is the same on both sides.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D, Quaternion, Vector3 } from 'three'
import { quatFromAxisAngle, quatMultiply, quatNormalize, quatRotate } from '../src/bake/quat.js'
import { applyBone, createRig, sampleAnimations, solvePose } from '../src/bake/rig.js'
import { JOINTS, RIG, SOLES } from '../assets/avatar/skeleton.js'
import { CLIPS, FRAMES_PER_CLIP } from '../assets/avatar/animations.js'
import { MOVEMENT_SPEED } from '../src/shared/constants.js'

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

/** Largest difference between any two matching floats of two rows. */
function rowDistance(texture, rowA, rowB) {
  const floatsPerRow = texture.layout.width * 4
  let largest = 0
  for (let i = 0; i < floatsPerRow; i++) {
    largest = Math.max(largest, Math.abs(texture.data[rowA * floatsPerRow + i] - texture.data[rowB * floatsPerRow + i]))
  }
  return largest
}

// ------------------------------------------------------------ quaternions --

test('quaternion rotations follow the right-hand rule documented in quat.js', () => {
  assertClose(quatRotate(quatFromAxisAngle([1, 0, 0], QUARTER), [0, 1, 0]), [0, 0, 1], 1e-12, 'around X, +Y goes to +Z')
  assertClose(quatRotate(quatFromAxisAngle([0, 1, 0], QUARTER), [0, 0, 1]), [1, 0, 0], 1e-12, 'around Y, +Z goes to +X')
  assertClose(quatRotate(quatFromAxisAngle([0, 0, 1], QUARTER), [1, 0, 0]), [0, 1, 0], 1e-12, 'around Z, +X goes to +Y')
  assertClose(quatRotate([0, 0, 0, 1], [1, 2, 3]), [1, 2, 3], 0, 'identity')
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

test('createRig rejects an offset that is not three finite numbers', () => {
  for (const offset of [undefined, [0, 1], [0, NaN, 0], [0, 1, 0, 0]]) {
    assert.throws(() => createRig([{ name: 'arm', parent: null, offset }]), /joint "arm" needs an offset/)
  }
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

test('forward kinematics composes rotations around different axes the way a Three.js scene graph does', () => {
  // Rotations around one axis commute, so the planar arm above cannot tell
  // "parent * local" from "local * parent". This branching rig, bent around
  // three different axes, can: the same hierarchy built from Object3D nodes
  // is the reference.
  const rig = createRig([
    { name: 'a', parent: null, offset: [0.1, 1, -0.2] },
    { name: 'b', parent: 'a', offset: [0.3, 0.5, 0.1] },
    { name: 'c', parent: 'b', offset: [-0.2, 0.4, 0.6] },
    { name: 'd', parent: 'b', offset: [0.5, -0.1, 0.2] },
  ])
  const rotations = {
    a: quatFromAxisAngle([1, 0, 0], 0.9),
    b: quatFromAxisAngle([0, 1, 0], -1.3),
    c: quatNormalize([0.3, -0.2, 0.6, 0.7]),
  }
  const root = [0.5, -0.25, 2]
  const { q, t, joints } = solvePose(rig, { rotations, root })

  const nodes = rig.names.map(() => new Object3D())
  nodes.forEach((node, i) => {
    node.position.fromArray(rig.offsets[i])
    if (rotations[rig.names[i]]) node.quaternion.fromArray(rotations[rig.names[i]])
    if (rig.parents[i] >= 0) nodes[rig.parents[i]].add(node)
  })
  nodes[0].position.add(new Vector3(...root))
  nodes[0].updateMatrixWorld(true)

  for (let i = 0; i < nodes.length; i++) {
    const name = rig.names[i]
    assertClose(joints[i], nodes[i].getWorldPosition(new Vector3()).toArray(), 1e-12, `joint ${name}`)
    // A point of the bone, given in character space in the bind pose: the
    // scene graph wants it relative to the joint.
    const [bx, by, bz] = rig.bindPositions[i]
    const carried = nodes[i].localToWorld(new Vector3(0.2, -0.3, 0.4))
    assertClose(applyBone(q[i], t[i], [bx + 0.2, by - 0.3, bz + 0.4]), carried.toArray(), 1e-12, `a point on bone ${name}`)
  }
})

test('a pose is normalised on the way in and may not name an unknown joint', () => {
  const double = solvePose(ARM, { rotations: { shoulder: [0, 0, 2, 2] } })
  assertClose(double.joints[1], [0, 2, 0], 1e-12, 'a quaternion of length 2.8 still turns 90 degrees')
  assert.throws(() => solvePose(ARM, { rotations: { sholder: [0, 0, 0, 1] } }), /unknown joint "sholder"/)
})

test('a pose with a misspelt field is refused instead of baking as the bind pose', () => {
  assert.throws(() => solvePose(ARM, { rotation: { elbow: [0, 0, 1, 0] } }), /unknown field "rotation"/)
  assert.throws(() => solvePose(ARM, { rotations: {}, offset: [0, 1, 0] }), /unknown field "offset"/)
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

test('sampleAnimations refuses a pose that is missing or not finite, a bad duration, and a bad frame count', () => {
  const broken = { name: 'broken', loop: true, duration: 1, pose: () => ({ rotations: { elbow: [0, 0, 0, 0] } }) }
  assert.throws(() => sampleAnimations(ARM, [broken], 4), /clip "broken".*"elbow"/)
  const adrift = { name: 'adrift', loop: true, duration: 1, pose: () => ({ root: [0, NaN, 0] }) }
  assert.throws(() => sampleAnimations(ARM, [adrift], 4), /clip "adrift"/)
  const silent = { name: 'silent', loop: true, duration: 1, pose: () => {} }
  assert.throws(() => sampleAnimations(ARM, [silent], 4), /clip "silent" returned no pose/)
  for (const duration of [undefined, 0, -1, NaN]) {
    const timeless = { name: 'timeless', loop: true, duration, pose: () => ({}) }
    assert.throws(() => sampleAnimations(ARM, [timeless], 4), /clip "timeless" needs a duration/)
  }
  assert.throws(() => sampleAnimations(ARM, [], 0), /framesPerClip/)
  assert.throws(() => sampleAnimations(ARM, [], 2.5), /framesPerClip/)
})

// -------------------------------------------------------------- the avatar --

const AVATAR = sampleAnimations(RIG, CLIPS, FRAMES_PER_CLIP)
const clipNamed = (name) => AVATAR.clips.find((clip) => clip.name === name)

/** Where a bind-pose point of a bone is in a given row of the avatar's texture. */
function posed(row, bone, point) {
  const { q, t } = readBone(AVATAR, row, bone)
  return applyBone(q, t, point)
}

/** Lowest sole corner in a row. */
function lowestSole(row) {
  return Math.min(...SOLES.map(({ bone, point }) => posed(row, RIG.index.get(bone), point)[1]))
}

/** The bone on the other side of the body: thighL <-> thighR; middle bones map to themselves. */
function mirrorBone(bone) {
  const name = RIG.names[bone]
  const other = name.endsWith('L') ? `${name.slice(0, -1)}R` : name.endsWith('R') ? `${name.slice(0, -1)}L` : name
  return RIG.index.get(other)
}

test('the avatar skeleton is a humanoid that fits the player capsule and faces +Z', () => {
  assert.ok(JOINTS.length >= 11 && JOINTS.length <= 15, `${JOINTS.length} bones`)
  // Capsule: 2 m tall, 0.5 m radius, standing on y = 0.
  for (let i = 0; i < RIG.names.length; i++) {
    const [x, y, z] = RIG.bindPositions[i]
    assert.ok(y >= 0 && y <= 2, `${RIG.names[i]} height ${y}`)
    assert.ok(Math.hypot(x, z) <= 0.5, `${RIG.names[i]} is inside the capsule radius`)
  }
  // Left is +X (right is -X at yaw 0), and each left joint has a right twin.
  for (let i = 0; i < RIG.names.length; i++) {
    const [x, y, z] = RIG.bindPositions[i]
    const twin = mirrorBone(i)
    assert.notEqual(twin, undefined, `${RIG.names[i]} has a twin`)
    assertClose(RIG.bindPositions[twin], [-x, y, z], 1e-12, `${RIG.names[i]} mirrors its twin`)
    if (RIG.names[i].endsWith('L')) assert.ok(x > 0, `${RIG.names[i]} is on +X`)
    if (twin === i) assert.equal(x, 0, `${RIG.names[i]} is on the centre line`)
  }
  // The soles are on the ground in the bind pose and the toes point to +Z.
  for (const { bone, point } of SOLES) {
    assert.ok(RIG.index.has(bone), bone)
    assert.equal(point[1], 0)
  }
  assert.ok(SOLES[1].point[2] > SOLES[0].point[2], 'toe is in front of the heel')
})

test('the avatar bind pose gives every bone the identity transform', () => {
  assertBindPoseIsIdentity(RIG)
})

test('the avatar texture holds idle, run, fall, the two emotes and the climb; all but the wave loop', () => {
  assert.deepEqual(AVATAR.clips.map((clip) => clip.name), ['idle', 'run', 'fall', 'wave', 'pushups', 'climb'])
  assert.equal(AVATAR.bones, RIG.names.length)
  assert.equal(AVATAR.frames, 6 * FRAMES_PER_CLIP)
  AVATAR.clips.forEach((clip, i) => {
    assert.equal(clip.firstFrame, i * FRAMES_PER_CLIP)
    assert.equal(clip.frameCount, FRAMES_PER_CLIP)
    assert.equal(clip.loop, clip.name !== 'wave')
    assert.ok(clip.duration > 0)
  })
})

test('the run covers a believable stride at the movement speed', () => {
  // 10 m/s for one cycle: between 4 and 6 m, that is two steps of 2 to 3 m.
  const stride = MOVEMENT_SPEED * clipNamed('run').duration
  assert.ok(stride >= 4 && stride <= 6, `stride ${stride} m`)
})

test('every stored quaternion is unit length with w >= 0, and the spare float is 0', () => {
  for (let row = 0; row < AVATAR.frames; row++) {
    for (let bone = 0; bone < AVATAR.bones; bone++) {
      const { q, spare } = readBone(AVATAR, row, bone)
      assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-6, `row ${row} bone ${bone}: |q| = ${Math.hypot(...q)}`)
      assert.ok(q[3] >= 0, `row ${row} bone ${bone}: w = ${q[3]}`)
      assert.equal(spare, 0)
    }
  }
})

test('bone lengths are preserved in every sampled frame', () => {
  for (let row = 0; row < AVATAR.frames; row++) {
    for (let bone = 0; bone < AVATAR.bones; bone++) {
      const parent = RIG.parents[bone]
      if (parent < 0) continue
      // Each joint, moved by its OWN bone's transform, must still be one
      // bone length from its parent joint moved by the parent's transform.
      const a = posed(row, bone, RIG.bindPositions[bone])
      const b = posed(row, parent, RIG.bindPositions[parent])
      const length = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
      const bindLength = Math.hypot(...RIG.offsets[bone])
      assert.ok(Math.abs(length - bindLength) < 1e-5, `row ${row} ${RIG.names[bone]}: ${length} m, bind ${bindLength} m`)
      // And the joint is one point, not two: the parent's transform puts
      // the child's joint in the same place, so parts stay attached.
      assertClose(posed(row, parent, RIG.bindPositions[bone]), a, 1e-5, `row ${row} ${RIG.names[bone]} joint`)
    }
  }
})

test('looping clips are continuous at the wrap', () => {
  for (const clip of AVATAR.clips) {
    const last = clip.firstFrame + clip.frameCount - 1
    // The step from the last row back to the first must be an ordinary
    // step: no larger than the largest step inside the clip (plus a little
    // for a curve that happens to be steepest at the wrap).
    let largestInside = 0
    for (let row = clip.firstFrame; row < last; row++) {
      largestInside = Math.max(largestInside, rowDistance(AVATAR, row, row + 1))
    }
    const wrap = rowDistance(AVATAR, last, clip.firstFrame)
    assert.ok(largestInside > 0, `${clip.name} moves`)
    assert.ok(wrap <= largestInside * 1.25, `${clip.name}: wrap step ${wrap}, largest step inside ${largestInside}`)
  }
  // And the pose functions themselves return to their start.
  for (const clip of CLIPS) {
    const start = solvePose(RIG, clip.pose(0))
    const end = solvePose(RIG, clip.pose(1))
    for (let bone = 0; bone < RIG.names.length; bone++) {
      assertClose(end.q[bone], start.q[bone], 1e-9, `${clip.name} q of ${RIG.names[bone]}`)
      assertClose(end.t[bone], start.t[bone], 1e-9, `${clip.name} t of ${RIG.names[bone]}`)
    }
  }
})

test('the feet stay on or above the ground in idle and run, and do reach it', () => {
  for (const name of ['idle', 'run']) {
    const clip = clipNamed(name)
    let lowest = Infinity
    for (let frame = 0; frame < clip.frameCount; frame++) {
      const y = lowestSole(clip.firstFrame + frame)
      // 1 mm of tolerance covers float32 storage; a real error is centimetres.
      assert.ok(y >= -0.001, `${name} frame ${frame}: a sole is at y = ${y}`)
      lowest = Math.min(lowest, y)
    }
    // Not floating either: at some moment a foot is within 5 mm of the floor.
    assert.ok(lowest <= 0.005, `${name}: the feet never come lower than ${lowest}`)
  }
})

test('in the idle both feet are planted for the whole clip', () => {
  const clip = clipNamed('idle')
  for (let frame = 0; frame < clip.frameCount; frame++) {
    for (const { bone, point } of SOLES) {
      assertClose(posed(clip.firstFrame + frame, RIG.index.get(bone), point), point, 1e-6, `idle frame ${frame} ${bone}`)
    }
  }
})

test('in the run the feet take turns: while one touches down the other is well off the ground', () => {
  const clip = clipNamed('run')
  // The height of the point under each ankle, per frame.
  const height = (frame, bone) => {
    const i = RIG.index.get(bone)
    return posed(clip.firstFrame + frame, i, [RIG.bindPositions[i][0], 0, 0])[1]
  }
  const frames = Array.from({ length: clip.frameCount }, (_, frame) => frame)
  const leftDown = frames.reduce((best, frame) => (height(frame, 'footL') < height(best, 'footL') ? frame : best))
  assert.ok(height(leftDown, 'footL') < 0.05, `left foot comes down to ${height(leftDown, 'footL')} m`)
  assert.ok(height(leftDown, 'footR') > 0.2, `right foot is at ${height(leftDown, 'footR')} m meanwhile`)
})

test('the run goes forward: the foot on the ground moves back at about the movement speed', () => {
  const clip = clipNamed('run')
  const foot = RIG.index.get('footL')
  const toe = (frame) => posed(clip.firstFrame + ((frame + clip.frameCount) % clip.frameCount), foot, SOLES[1].point)
  const frames = Array.from({ length: clip.frameCount }, (_, frame) => frame)
  const down = frames.reduce((best, frame) => (toe(frame)[1] < toe(best)[1] ? frame : best))
  // Speed along +Z relative to the body, from the rows either side.
  const secondsPerRow = clip.duration / clip.frameCount
  const speed = (toe(down + 1)[2] - toe(down - 1)[2]) / (2 * secondsPerRow)
  // The ground passes under the body at -MOVEMENT_SPEED. A planted foot that
  // moves with it does not slide; a clip played backwards, or a stride that
  // does not match the speed, is far outside a quarter either way.
  assert.ok(
    speed < -0.75 * MOVEMENT_SPEED && speed > -1.25 * MOVEMENT_SPEED,
    `the left toe moves at ${speed} m/s while it is down; the ground moves at ${-MOVEMENT_SPEED} m/s`
  )
})

test('in the run each arm swings against the leg of its own side', () => {
  const clip = clipNamed('run')
  const z = (frame, name) => {
    const i = RIG.index.get(name)
    return posed(clip.firstFrame + frame, i, RIG.bindPositions[i])[2]
  }
  const frames = Array.from({ length: clip.frameCount }, (_, frame) => frame)
  // When the left knee is furthest forward, the left elbow is the one behind.
  const kneeUp = frames.reduce((best, frame) => (z(frame, 'shinL') > z(best, 'shinL') ? frame : best))
  assert.ok(z(kneeUp, 'shinL') > z(kneeUp, 'shinR') + 0.3, 'the left knee leads the right one')
  assert.ok(z(kneeUp, 'forearmL') < z(kneeUp, 'forearmR') - 0.1, 'the left elbow trails the right one')
})

test('knees only bend backward and elbows only bend forward, in every frame of every clip', () => {
  // The joint's rotation relative to its parent bone, from the stored world
  // rotations: conjugate(parent) * child. Around +X a hanging limb swings
  // backward (quat.js), so a knee has x >= 0 and an elbow x <= 0.
  const bend = (row, bone) => {
    const [px, py, pz, pw] = readBone(AVATAR, row, RIG.parents[bone]).q
    const local = quatMultiply([-px, -py, -pz, pw], readBone(AVATAR, row, bone).q)
    return local[3] < 0 ? -local[0] : local[0]
  }
  for (let row = 0; row < AVATAR.frames; row++) {
    for (const knee of ['shinL', 'shinR']) {
      assert.ok(bend(row, RIG.index.get(knee)) >= -1e-6, `row ${row}: ${knee} bends forward`)
    }
    for (const elbow of ['forearmL', 'forearmR']) {
      assert.ok(bend(row, RIG.index.get(elbow)) <= 1e-6, `row ${row}: ${elbow} bends backward`)
    }
  }
})

test('in the run, left and right are mirror images half a cycle apart', () => {
  const clip = clipNamed('run')
  assert.equal(clip.frameCount % 2, 0, 'an even frame count, so half a cycle is a whole number of rows')
  for (let frame = 0; frame < clip.frameCount; frame++) {
    const half = (frame + clip.frameCount / 2) % clip.frameCount
    for (let bone = 0; bone < AVATAR.bones; bone++) {
      const here = readBone(AVATAR, clip.firstFrame + frame, bone)
      const there = readBone(AVATAR, clip.firstFrame + half, mirrorBone(bone))
      // Reflecting in the plane x = 0 negates x of a position and the y and
      // z components of a rotation quaternion.
      assertClose(there.q, [here.q[0], -here.q[1], -here.q[2], here.q[3]], 1e-5, `frame ${frame} q of ${RIG.names[bone]}`)
      assertClose(there.t, [-here.t[0], here.t[1], here.t[2]], 1e-5, `frame ${frame} t of ${RIG.names[bone]}`)
    }
  }
})

test('a cross-fade done as the rig.js header says keeps every part attached; mixing (q, t) does not', () => {
  const mix = (a, b) => a.map((value, i) => (value + b[i]) / 2)
  // The header's recipe, half way through a fade: pose the point with each
  // row, then mix the two points.
  const faded = (rowA, rowB, bone, point) => mix(posed(rowA, bone, point), posed(rowB, bone, point))
  // The shortcut the header warns against: mix the transforms, pose once.
  const shortcut = (rowA, rowB, bone, point) => {
    const a = readBone(AVATAR, rowA, bone)
    const b = readBone(AVATAR, rowB, bone)
    return applyBone(quatNormalize(mix(a.q, b.q)), mix(a.t, b.t), point)
  }
  // How far apart the two bones that meet at a joint draw it, at worst.
  const gap = (pose, rowA, rowB) => Math.max(...RIG.parents.map((parent, bone) => {
    if (parent < 0) return 0
    const own = pose(rowA, rowB, bone, RIG.bindPositions[bone])
    const parents = pose(rowA, rowB, parent, RIG.bindPositions[bone])
    return Math.hypot(own[0] - parents[0], own[1] - parents[1], own[2] - parents[2])
  }))

  let shortcutGap = 0
  for (const from of AVATAR.clips) {
    for (const to of AVATAR.clips) {
      for (let frame = 0; frame < FRAMES_PER_CLIP; frame++) {
        const rowA = from.firstFrame + frame
        const rowB = to.firstFrame + frame
        const open = gap(faded, rowA, rowB)
        assert.ok(open < 1e-5, `${from.name} to ${to.name}, frame ${frame}: a joint opens by ${open} m`)
        shortcutGap = Math.max(shortcutGap, gap(shortcut, rowA, rowB))
      }
    }
  }
  // If this ever fails, (q, t) pairs have become safe to mix and the
  // warning in the header can go.
  assert.ok(shortcutGap > 0.3, `mixing (q, t) opens a joint by ${shortcutGap} m at worst`)
})

test('sampling is deterministic', () => {
  const again = sampleAnimations(RIG, CLIPS, FRAMES_PER_CLIP)
  assert.deepEqual(again.clips, AVATAR.clips)
  assert.ok(Buffer.from(again.data.buffer).equals(Buffer.from(AVATAR.data.buffer)), 'the two textures are byte-identical')
})
