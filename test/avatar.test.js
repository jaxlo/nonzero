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
import { CELL_SIZE, PARTS } from '../assets/avatar/parts.js'
import { RIG } from '../assets/avatar/skeleton.js'
import { bakeAvatar, poseMesh } from '../src/bake/avatar.js'
import { materialIndex } from '../src/bake/palette.js'
import { quatFromAxisAngle } from '../src/bake/quat.js'
import { createRig } from '../src/bake/rig.js'
import { analyseMesh } from '../src/bake/report.js'
import { box, distanceAt, translate } from '../src/bake/sdf.js'
import { PLAYER_CAPSULE_RADIUS } from '../src/shared/constants.js'

const AVATAR = bakeAvatar({ rig: RIG, parts: PARTS, cellSize: CELL_SIZE, clips: CLIPS, framesPerClip: FRAMES_PER_CLIP })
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

test('the figure stays inside its triangle budget and every bone has a part', () => {
  const { mesh, bones, info } = AVATAR
  assert.ok(info.triangles <= 1500, `${info.triangles} triangles`)
  assert.equal(mesh.materials.length, info.triangles)
  assert.equal(mesh.positions.length, info.triangles * 9)
  assert.equal(bones.length, info.triangles, 'one bone index per triangle')
  assert.deepEqual([...new Set(bones)].sort((a, b) => a - b), RIG.names.map((_, i) => i))
  assert.deepEqual(info.bones, RIG.names)
  assert.deepEqual(AVATAR.warnings, [], 'no part is too thin for the grid')
})

test('every triangle of the figure lies on the part of the bone it is given to', () => {
  // The two-box figure further down checks the bookkeeping where the parts
  // are listed in bone order. The shipped PARTS are not (the arms are listed
  // side by side, the rig goes down one arm and then the other), so a bone
  // index taken from the order of the parts would hand a forearm to the
  // other shoulder. The mesher puts every corner within a cell of the
  // surface it meshed, and a part given to the wrong bone is decimetres away
  // from that bone's own part.
  const { mesh, bones } = AVATAR
  for (let t = 0; t < bones.length; t++) {
    const name = RIG.names[bones[t]]
    for (let corner = 0; corner < 3; corner++) {
      const point = mesh.positions.subarray(t * 9 + corner * 3, t * 9 + corner * 3 + 3)
      const distance = Math.abs(distanceAt(PARTS[name], ...point))
      assert.ok(distance < CELL_SIZE, `triangle ${t} of ${name} has a corner ${distance.toFixed(3)} m from that part`)
    }
  }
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

test('the figure faces +Z: the visor is on the front of the head', () => {
  const { mesh, bones } = AVATAR
  const visor = materialIndex('glass.dark')
  const head = RIG.index.get('head')
  let count = 0
  for (let t = 0; t < mesh.materials.length; t++) {
    if (mesh.materials[t] !== visor) continue
    count++
    assert.equal(bones[t], head)
    for (let corner = 0; corner < 3; corner++) assert.ok(mesh.positions[t * 9 + corner * 3 + 2] > 0.1, 'in front of the head joint')
  }
  assert.ok(count > 0, 'the head has a visor')
})

test('some parts carry the player material, and the client is told its index and every colour used', () => {
  const { mesh, info } = AVATAR
  assert.equal(info.playerMaterial, materialIndex('player'))
  assert.ok(mesh.materials.includes(info.playerMaterial))
  for (const index of mesh.materials) assert.match(info.colors[index], /^#[0-9a-f]{6}$/)
  // The colours a player can have: the sixteen player.* entries, with their indices.
  assert.equal(info.playerEntries.length, 16)
  assert.deepEqual(info.playerEntries[0], { index: materialIndex('player.red'), color: '#e8352e' })
})

test('no joint can open: the ball around a joint that its part fills reaches into the parent part', () => {
  // A part turns rigidly around its joint, so the largest ball around the
  // joint that fits inside the part is filled in every pose. If that ball
  // reaches 2 cm into the parent's part in the bind pose, the two parts
  // overlap there in every pose, because the parent does not move relative
  // to the joint either.
  RIG.names.forEach((name, bone) => {
    const parent = RIG.parents[bone]
    if (parent < 0) return
    const joint = RIG.bindPositions[bone]
    const ball = -distanceAt(PARTS[name], ...joint) // radius of that ball; negative if the joint is outside its own part
    const gap = distanceAt(PARTS[RIG.names[parent]], ...joint) // how far the joint is outside the parent; negative if inside
    assert.ok(ball - gap >= 0.02, `${name}: its ball of ${ball.toFixed(3)} m is ${gap.toFixed(3)} m from ${RIG.names[parent]}`)
  })
})

test('the feet reach the ground in the idle and at the low point of the run, and never go through it', () => {
  const { mesh, bones, pose } = AVATAR
  const lowest = (clip) => {
    const rows = Array.from({ length: clip.frameCount }, (_, i) => extent(poseMesh(mesh, bones, pose, clip.firstFrame + i), 1).min)
    return { min: Math.min(...rows), max: Math.max(...rows) }
  }
  // The boots' bevel and the ankle's small tilt allow a centimetre or two.
  const idle = lowest(clipNamed('idle'))
  assert.ok(idle.min > -0.02 && idle.max < 0.02, `idle: lowest point from ${idle.min} to ${idle.max}`)
  const run = lowest(clipNamed('run'))
  assert.ok(run.min > -0.03 && run.min < 0.03, `run: lowest point of the cycle ${run.min}`)
})

test('the pose table matches the texture', () => {
  const { pose, info } = AVATAR
  assert.deepEqual(info.pose, { width: 2 * RIG.names.length, height: CLIPS.length * FRAMES_PER_CLIP })
  assert.equal(pose.data.length, info.pose.width * info.pose.height * 4)
  assert.deepEqual(info.clips.map((clip) => clip.name), ['idle', 'run', 'fall'])
})

// ------------------------------------------------------- a two-box figure --

// A post with a flag arm: bone 0 is a 1 m cube standing on the ground, bone 1
// a 1 m cube on top of it that turns around the point (0, 1, 0).
const TOY_RIG = createRig([
  { name: 'base', parent: null, offset: [0, 0, 0] },
  { name: 'top', parent: 'base', offset: [0, 1, 0] },
])
const TOY_PARTS = {
  base: translate([0, 0.5, 0], box([1, 1, 1], 'concrete')),
  top: translate([0, 1.5, 0], box([1, 1, 1], 'player')),
}
const TOY_CLIPS = [
  { name: 'still', loop: true, duration: 1, pose: () => ({}) },
  // The top cube tips over toward +Z: a quarter turn around +X.
  { name: 'tipped', loop: true, duration: 1, pose: () => ({ rotations: { top: quatFromAxisAngle([1, 0, 0], Math.PI / 2) } }) },
]
const TOY = bakeAvatar({ rig: TOY_RIG, parts: TOY_PARTS, cellSize: 0.25, clips: TOY_CLIPS, framesPerClip: 1 })

test('every triangle gets the bone of the part it was meshed from, in bone order', () => {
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
    () => bakeAvatar({ rig: TOY_RIG, parts: { ...TOY_PARTS, tail: TOY_PARTS.top }, cellSize: 0.25, clips: TOY_CLIPS, framesPerClip: 1 }),
    /part for "tail"/
  )
  const baseOnly = bakeAvatar({ rig: TOY_RIG, parts: { base: TOY_PARTS.base }, cellSize: 0.25, clips: TOY_CLIPS, framesPerClip: 1 })
  assert.deepEqual([...new Set(baseOnly.bones)], [0])
  assert.equal(baseOnly.info.pose.width, 4, 'the texture still has both bones')
})
