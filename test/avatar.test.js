// The avatar bake (src/bake/avatar.js) and the shipped figure
// (assets/avatar/parts.js) on the shipped skeleton and clips.
//
// The first tests check the figure as numbers: budget, size, which way it
// faces, and the rule that keeps its joints closed. The rest check the two
// functions on a hand-made rig of two boxes, where the right answer can be
// worked out on paper. What the figure LOOKS like is judged from the bake's
// pictures (public/baked/avatar/*.png), not here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CLIPS, FRAMES_PER_CLIP } from '../assets/avatar/animations.js'
import { PARTS } from '../assets/avatar/parts.js'
import { RIG } from '../assets/avatar/skeleton.js'
import { bakeAvatar, poseMesh } from '../src/bake/avatar.js'
import { materialIndex } from '../src/bake/palette.js'
import { quatFromAxisAngle } from '../src/bake/quat.js'
import { createRig } from '../src/bake/rig.js'
import { analyseMesh } from '../src/bake/report.js'
import { loft } from '../src/bake/thin.js'
import { PLAYER_CAPSULE_RADIUS } from '../src/shared/constants.js'
import { EMOTES } from '../src/shared/protocol.js'

const AVATAR = bakeAvatar({ rig: RIG, parts: PARTS, clips: CLIPS, framesPerClip: FRAMES_PER_CLIP })
const clipNamed = (name) => AVATAR.info.clips.find((clip) => clip.name === name)

/** Lowest and highest value of one axis (0, 1 or 2) over a mesh's corners. */
function extent({ positions }, axis) {
  let min = Infinity
  let max = -Infinity
  for (let i = axis; i < positions.length; i += 3) {
    min = Math.min(min, positions[i])
    max = Math.max(max, positions[i])
  }
  return { min, max }
}

/**
 * How many times a closed mesh wraps round a point: about 1 inside, 0
 * outside, and still at least 1 inside where closed pieces overlap (it is
 * the sum of the solid angles of the triangles, over 4 pi; Van Oosterom and
 * Strackee's formula). That makes it a fair "inside" test for a part made
 * of several overlapping lofts.
 */
function winding({ positions }, p) {
  let total = 0
  for (let t = 0; t < positions.length; t += 9) {
    const [a, b, c] = [0, 3, 6].map((k) => [0, 1, 2].map((i) => positions[t + k + i] - p[i]))
    const la = Math.hypot(...a)
    const lb = Math.hypot(...b)
    const lc = Math.hypot(...c)
    const det = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2]
    total += 2 * Math.atan2(det, la * lb * lc + dot(a, b) * lc + dot(a, c) * lb + dot(b, c) * la)
  }
  return total / (4 * Math.PI)
}
const inside = (mesh, p) => winding(mesh, p) > 0.5

test('the figure stays inside its triangle budget and every bone has a part', () => {
  const { mesh, bones, info } = AVATAR
  // design.md D26: about the 1364 of the first figure, at most about 2000.
  assert.ok(info.triangles <= 2000, `${info.triangles} triangles`)
  assert.equal(mesh.materials.length, info.triangles)
  assert.equal(mesh.positions.length, info.triangles * 9)
  assert.equal(bones.length, info.triangles, 'one bone index per triangle')
  assert.deepEqual([...new Set(bones)].sort((a, b) => a - b), RIG.names.map((_, i) => i))
  assert.deepEqual(info.bones, RIG.names)
})

test('the figure is made of closed, outward-facing pieces', () => {
  const report = analyseMesh(AVATAR.mesh)
  assert.equal(report.closed, true)
  assert.equal(report.degenerateTriangles, 0)
  assert.ok(report.signedVolume > 0)
})

test('in the bind pose the figure stands on the ground inside the player capsule', () => {
  const { mesh } = AVATAR
  const y = extent(mesh, 1)
  assert.ok(Math.abs(y.min) < 0.005, `lowest point ${y.min}`)
  assert.ok(y.max > 1.8 && y.max <= 2, `height ${y.max}`)
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const reach = Math.hypot(mesh.positions[i], mesh.positions[i + 2])
    assert.ok(reach <= PLAYER_CAPSULE_RADIUS, `a corner is ${reach} m from the axis`)
  }
})

test('the figure faces +Z: the tie is on the front of the chest', () => {
  const { mesh, bones } = AVATAR
  const tie = materialIndex('paint.black')
  const chest = RIG.index.get('chest')
  let count = 0
  for (let t = 0; t < mesh.materials.length; t++) {
    if (mesh.materials[t] !== tie || bones[t] !== chest) continue
    count++
    for (let corner = 0; corner < 3; corner++) assert.ok(mesh.positions[t * 9 + corner * 3 + 2] > 0.05, 'in front of the chest')
  }
  assert.ok(count > 0, 'the chest has a tie')
})

test('suit and hat carry the player material, head and hands the skin, and the client is told both lists', () => {
  const { mesh, bones, info } = AVATAR
  assert.equal(info.playerMaterial, materialIndex('player'))
  assert.equal(info.skinMaterial, materialIndex('skin'))
  const bonesWith = (material) => new Set([...bones].filter((_, t) => mesh.materials[t] === material).map((b) => RIG.names[b]))
  const suit = bonesWith(info.playerMaterial)
  for (const name of ['chest', 'hips', 'head', 'upperArmL', 'forearmR', 'thighL', 'shinR']) assert.ok(suit.has(name), `${name} wears the suit`)
  assert.deepEqual([...bonesWith(info.skinMaterial)].sort(), ['forearmL', 'forearmR', 'head'])
  for (const index of mesh.materials) assert.match(info.colors[index], /^#[0-9a-f]{6}$/)
  // The colours a player can have: the sixteen player.* entries, with their indices.
  assert.equal(info.playerEntries.length, 16)
  assert.deepEqual(info.playerEntries[0], { index: materialIndex('player.red'), color: '#e8352e' })
  // The skin tones: the skin.* entries, lightest first.
  assert.equal(info.skinEntries.length, 9)
  assert.deepEqual(info.skinEntries[0], { index: materialIndex('skin.ivory'), color: '#f6ede4' })
})

test('no joint can open: a part fills a ball around its joint, and the joint is inside the parent part', () => {
  // A part turns rigidly around its joint, so a ball around the joint that
  // is inside the part stays filled in every pose. The parent does not move
  // relative to the joint either, so with the joint inside the parent the
  // two parts overlap there whatever the angle. The ball is checked at its
  // centre and at 26 points on a 2.5 cm sphere.
  const RADIUS = 0.025
  const directions = []
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    if (x || y || z) directions.push([x, y, z].map((v) => v / Math.hypot(x, y, z)))
  }
  RIG.names.forEach((name, bone) => {
    const parent = RIG.parents[bone]
    if (parent < 0) return
    const joint = RIG.bindPositions[bone]
    assert.ok(inside(PARTS[RIG.names[parent]], joint), `${name}: its joint is outside ${RIG.names[parent]}`)
    for (const d of directions) {
      const point = joint.map((v, i) => v + d[i] * RADIUS)
      assert.ok(inside(PARTS[name], point), `${name}: the point [${point.map((v) => v.toFixed(3))}] near its joint is outside it`)
    }
  })
})

test('the feet reach the ground in the idle and at the low point of the run, and never go through it', () => {
  const { mesh, bones, pose } = AVATAR
  const lowest = (clip) => {
    const rows = Array.from({ length: clip.frameCount }, (_, i) => extent(poseMesh(mesh, bones, pose, clip.firstFrame + i), 1).min)
    return { min: Math.min(...rows), max: Math.max(...rows) }
  }
  // The ankle's small tilt allows a centimetre or two.
  const idle = lowest(clipNamed('idle'))
  assert.ok(idle.min > -0.02 && idle.max < 0.02, `idle: lowest point from ${idle.min} to ${idle.max}`)
  const run = lowest(clipNamed('run'))
  assert.ok(run.min > -0.03 && run.min < 0.03, `run: lowest point of the cycle ${run.min}`)
})

test('the pose table matches the texture', () => {
  const { pose, info } = AVATAR
  assert.deepEqual(info.pose, { width: 2 * RIG.names.length, height: CLIPS.length * FRAMES_PER_CLIP })
  assert.equal(pose.data.length, info.pose.width * info.pose.height * 4)
  assert.deepEqual(info.clips.map((clip) => clip.name), ['idle', 'run', 'fall', 'wave', 'pushups', 'climb'])
})

test('every emote of the wire has a clip: wave plays once, push-ups loop', () => {
  for (const id of EMOTES) assert.ok(clipNamed(id), `no clip for the emote "${id}"`)
  assert.equal(clipNamed('wave').loop, false)
  assert.equal(clipNamed('pushups').loop, true)
})

test('the wave starts and ends in the idle\'s first pose, so it neither starts nor ends with a jump', () => {
  const { pose, info } = AVATAR
  const row = (r) => [...pose.data.subarray(r * info.pose.width * 4, (r + 1) * info.pose.width * 4)]
  const wave = clipNamed('wave')
  const idleFirst = row(clipNamed('idle').firstFrame)
  for (const r of [wave.firstFrame, wave.firstFrame + wave.frameCount - 1]) {
    row(r).forEach((value, i) => assert.ok(Math.abs(value - idleFirst[i]) < 1e-6, `row ${r}, float ${i}`))
  }
})

test('the push-ups lie on the floor: hands and shoes on it, nothing through it, the body low', () => {
  const { mesh, bones, pose } = AVATAR
  const clip = clipNamed('pushups')
  for (let i = 0; i < clip.frameCount; i++) {
    const posed = poseMesh(mesh, bones, pose, clip.firstFrame + i)
    const y = extent(posed, 1)
    assert.ok(Math.abs(y.min) < 0.015, `frame ${i}: lowest point ${y.min}`)
    // Standing, the figure is 1.95 m tall; lying, the top of the hat is
    // the highest point, about 1 m up at the top of a push-up.
    assert.ok(y.max < 1.1, `frame ${i}: highest point ${y.max}`)
    // Both hands and both shoes touch the floor in every frame.
    for (const bone of ['forearmL', 'forearmR', 'footL', 'footR']) {
      const index = RIG.index.get(bone)
      const part = { positions: posed.positions.filter((_, k) => bones[Math.floor(k / 9)] === index) }
      assert.ok(extent(part, 1).min < 0.015, `frame ${i}: ${bone} is ${extent(part, 1).min} m off the floor`)
    }
  }
})

// ------------------------------------------------------- a two-box figure --

// A post with a flag arm: bone 0 is a 1 m cube standing on the ground, bone 1
// a 1 m cube on top of it that turns around the point (0, 1, 0).
const cube = (y0, material) => loft([0, 1].map((dy) => (
  [[0.5, y0 + dy, 0.5], [-0.5, y0 + dy, 0.5], [-0.5, y0 + dy, -0.5], [0.5, y0 + dy, -0.5]]
)), { material })
const TOY_RIG = createRig([
  { name: 'base', parent: null, offset: [0, 0, 0] },
  { name: 'top', parent: 'base', offset: [0, 1, 0] },
])
const TOY_PARTS = {
  base: cube(0, 'concrete'),
  top: cube(1, 'player'),
}
const TOY_CLIPS = [
  { name: 'still', loop: true, duration: 1, pose: () => ({}) },
  // The top cube tips over toward +Z: a quarter turn around +X.
  { name: 'tipped', loop: true, duration: 1, pose: () => ({ rotations: { top: quatFromAxisAngle([1, 0, 0], Math.PI / 2) } }) },
]
const TOY = bakeAvatar({ rig: TOY_RIG, parts: TOY_PARTS, clips: TOY_CLIPS, framesPerClip: 1 })

test('every triangle gets the bone of its part, in bone order', () => {
  const { mesh, bones } = TOY
  const firstTop = bones.indexOf(1)
  assert.ok(firstTop > 0)
  bones.forEach((bone, t) => {
    assert.equal(bone, t < firstTop ? 0 : 1)
    assert.equal(mesh.materials[t], materialIndex(bone === 0 ? 'concrete' : 'player'))
    for (let corner = 0; corner < 3; corner++) {
      const y = mesh.positions[t * 9 + corner * 3 + 1]
      assert.ok(bone === 0 ? y <= 1.001 : y >= 0.999, `bone ${bone} has a corner at height ${y}`)
    }
  })
})

test('poseMesh moves each triangle with its bone and leaves the others alone', () => {
  const { mesh, bones, pose } = TOY
  assert.deepEqual(poseMesh(mesh, bones, pose, 0).positions, mesh.positions, 'the bind pose changes nothing')

  const tipped = poseMesh(mesh, bones, pose, 1)
  const firstTop = bones.indexOf(1) * 9
  assert.deepEqual(tipped.positions.subarray(0, firstTop), mesh.positions.subarray(0, firstTop), 'the base stays')
  // The top cube spanned y 1..2 and z -0.5..0.5; after a quarter turn about
  // +X around (0, 1, 0), up has become forward: y 0.5..1.5 and z 0..1.
  const top = { positions: tipped.positions.subarray(firstTop) }
  const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not ${expected}`)
  close(extent(top, 1).min, 0.5)
  close(extent(top, 1).max, 1.5)
  close(extent(top, 2).min, 0)
  close(extent(top, 2).max, 1)
  assert.equal(tipped.materials, mesh.materials)
})

test('a part for a bone that does not exist is an error; a bone without a part is not', () => {
  assert.throws(
    () => bakeAvatar({ rig: TOY_RIG, parts: { ...TOY_PARTS, tail: TOY_PARTS.top }, clips: TOY_CLIPS, framesPerClip: 1 }),
    /part for "tail"/
  )
  const baseOnly = bakeAvatar({ rig: TOY_RIG, parts: { base: TOY_PARTS.base }, clips: TOY_CLIPS, framesPerClip: 1 })
  assert.deepEqual([...new Set(baseOnly.bones)], [0])
  assert.equal(baseOnly.info.pose.width, 4, 'the texture still has both bones')
})
