// Tests for src/bake/scene.js: a scene's data turned into one visual mesh and
// one collision mesh, and the checks that run on the result. No files are
// involved; the script around it (the cache, the output) is covered by
// test/bake.test.js. The assets here are a few boxes, so every expected
// number can be worked out by hand; the last tests run the real test yard.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { findAssets } from '../scripts/bake.mjs'
import { meshBounds } from '../src/bake/asset.js'
import {
  buildScene,
  checkBounds,
  checkBudget,
  checkLadders,
  checkPlacements,
  checkScene,
  checkSpawns,
  CHUNK_SIZE,
  COLLISION_TRIANGLE_BUDGET,
  meshScene,
  VISUAL_TRIANGLE_BUDGET,
} from '../src/bake/scene.js'
import { box, custom, halfSpace, intersect, sphere, translate } from '../src/bake/sdf.js'
import { tube } from '../src/bake/thin.js'
import testyard from '../scenes/testyard.js'
import { CHARACTER_SKIN } from '../src/shared/constants.js'

// Every asset stands on y = 0 unless it says otherwise.
const assets = {
  // A slab 1 m thick whose top is the ground.
  floor: { cellSize: 0.5, build: ({ size = 16 } = {}) => translate([0, -0.5, 0], box([size, 1, size], 'asphalt')) },
  // 2 m wide (x), 1 m high, 1 m deep (z).
  crate: { build: ({ height = 1 } = {}) => translate([0, height / 2, 0], box([2, height, 1], 'wood')) },
  pebble: { build: (params, rng) => translate([0, 1, 0], sphere(rng.range(0.5, 1), 'stone')) },
  // Thin geometry only: a vertical wire 3 m tall.
  wire: { build: () => ({ thin: tube([[0, 0, 0], [0, 3, 0]], 0.02, { material: 'rubber', sides: 4 }) }) },
  // Drawn, never collided with.
  bush: { collision: false, build: () => translate([0, 0.5, 0], sphere(0.5, 'leaf')) },
  // A roof on nothing: a slab from y = 1.5 to y = 2, 4 m square.
  roof: { build: () => translate([0, 1.75, 0], box([4, 0.5, 4], 'metal')) },
  // A 30 degree slope climbing toward +Z from z = 0, 4 m wide and 2 m high, buried 0.5 m.
  slope: {
    build: () => {
      const tan = Math.tan(Math.PI / 6)
      return intersect(translate([0, 0.75, 1.5], box([4, 2.5, 5])), halfSpace([0, 1, -tan], 0))
    },
  },
  blob: { build: () => custom((x, y, z) => Math.hypot(x, y - 1, z) - 1, { min: [-1, 0, -1], max: [1, 2, 1] }, 'stone') },
}

const bake = (scene) => meshScene(buildScene(scene, assets))
const triangles = (asset, options) => meshScene(buildScene({ placements: [{ asset, at: [0, 0, 0], ...options }] }, assets)).mesh.materials.length
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-4, `${message}: ${actual} is not ${expected}`)

const yard = {
  name: 'yard',
  placements: [
    { asset: 'floor', at: [0, 0, 0] },
    { asset: 'crate', at: [4, 0, 0] },
    { asset: 'crate', at: [-4, 0, 0], yaw: Math.PI / 2 },
    { asset: 'wire', at: [0, 0, 5] },
    { asset: 'bush', at: [0, 0, -5] },
  ],
  spawns: [{ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 1, yaw: 2 }],
  points: { middle: { x: 0, y: 0, z: 0 } },
  cameraViews: [{ name: 'overview', position: [0, 20, -20], target: [0, 0, 0] }],
}

// --- Building --------------------------------------------------------------------

test('buildScene builds each distinct (asset, params, seed) once', () => {
  const scene = {
    placements: [
      { asset: 'crate', at: [0, 0, 0] },
      { asset: 'crate', at: [5, 0, 0], yaw: 1 },
      { asset: 'crate', at: [0, 0, 5], params: {}, seed: 1 }, // the defaults, written out
      { asset: 'crate', at: [0, 0, 9], params: { height: 2 } },
      { asset: 'pebble', at: [9, 0, 0] },
      { asset: 'pebble', at: [9, 0, 9], seed: 2 },
    ],
  }
  const built = buildScene(scene, assets)
  assert.equal(built.variants.size, 4, 'crate, tall crate, and two pebbles')
  assert.equal(built.cacheable, true)
  assert.match(built.hash, /^[0-9a-f]{64}$/)
})

test('the hash changes with the scene data and with any asset placed, and with nothing else', () => {
  const hash = (scene, from = assets) => buildScene(scene, from).hash
  assert.equal(hash(yard), hash(structuredClone(yard)))

  const moved = structuredClone(yard)
  moved.placements[1].at = [4, 0, 1]
  assert.notEqual(hash(moved), hash(yard), 'a placement moved')
  const turned = structuredClone(yard)
  turned.placements[1].yaw = 0.1
  assert.notEqual(hash(turned), hash(yard), 'a placement turned')
  const respawned = structuredClone(yard)
  respawned.spawns[0].x = 0.5
  assert.notEqual(hash(respawned), hash(yard), 'a spawn moved: the JSON is output too')

  const paintedCrate = { ...assets, crate: { build: () => translate([0, 0.5, 0], box([2, 1, 1], 'stone')) } }
  assert.notEqual(hash(yard, paintedCrate), hash(yard), 'an asset it places changed')
  const paintedRoof = { ...assets, roof: { build: () => translate([0, 1.75, 0], box([4, 0.5, 4], 'rust')) } }
  assert.equal(hash(yard, paintedRoof), hash(yard), 'an asset it does not place changed')
})

test('a scene that places an asset with a custom() node is not cacheable', () => {
  assert.equal(buildScene({ placements: [{ asset: 'blob', at: [0, 0, 0] }] }, assets).cacheable, false)
})

test('an asset that fails to build is named', () => {
  const broken = { ...assets, crate: { build: () => sphere(-1) } }
  assert.throws(() => buildScene(yard, broken), /asset 'crate': sdf: sphere radius/)
})

// --- Meshing ---------------------------------------------------------------------

test('meshScene moves a copy of each asset to its placement and merges them', () => {
  const { mesh, collision, info } = bake(yard)
  const each = { floor: triangles('floor'), crate: triangles('crate'), wire: triangles('wire'), bush: triangles('bush') }
  assert.equal(mesh.materials.length, each.floor + 2 * each.crate + each.wire + each.bush)
  assert.equal(info.triangles, mesh.materials.length)
  assert.equal(collision.materials.length, each.floor + 2 * each.crate, 'no thin geometry and no bush in the collision mesh')
  assert.equal(info.collisionTriangles, collision.materials.length)

  // The floor is 16 m square with its top at 0; the wire reaches y = 3.
  const { min, max } = info.bounds
  for (const [actual, expected] of [[min[0], -8], [min[1], -1], [min[2], -8], [max[0], 8], [max[1], 3], [max[2], 8]]) {
    close(actual, expected, 'the bounds are the box around both meshes')
  }
})

test('a placement is moved by `at` and turned by `yaw` the way the game turns a player', () => {
  // The crate alone: 2 m along x, 1 m along z, 1 m high.
  const at = (placement) => meshBounds(bake({ placements: [{ asset: 'crate', ...placement }] }).mesh)
  const plain = at({ at: [10, 2, -3] })
  close(plain.min[0], 9, 'x from'); close(plain.max[0], 11, 'x to')
  close(plain.min[1], 2, 'y from'); close(plain.max[1], 3, 'y to')
  close(plain.min[2], -3.5, 'z from'); close(plain.max[2], -2.5, 'z to')

  const turned = at({ at: [10, 2, -3], yaw: Math.PI / 2 })
  close(turned.min[0], 9.5, 'turned: x from'); close(turned.max[0], 10.5, 'turned: x to')
  close(turned.min[2], -4, 'turned: z from'); close(turned.max[2], -2, 'turned: z to')

  // Yaw 90 degrees faces +X (src/shared/orientation.js): the slope climbs
  // toward +Z as built, so turned it must climb toward +X.
  const slope = meshBounds(bake({ placements: [{ asset: 'slope', at: [0, 0, 0], yaw: Math.PI / 2 }] }).mesh)
  assert.ok(slope.max[0] > 3.9 && slope.min[0] > -1, `the high end is at +X: x spans ${slope.min[0]} .. ${slope.max[0]}`)
})

test('the collision mesh is moved and turned with the visual one', () => {
  // The slope is lopsided, so a copy that was moved but not turned has another box around it.
  const { mesh, collision } = bake({ placements: [{ asset: 'slope', at: [3, 1, -2], yaw: 2 }] })
  assert.deepEqual(meshBounds(collision), meshBounds(mesh))
  const straight = bake({ placements: [{ asset: 'slope', at: [3, 1, -2] }] })
  assert.notDeepEqual(meshBounds(collision), meshBounds(straight.collision), 'the test would prove nothing otherwise')
})

test('each placement gets the variant its own params and seed ask for, in both meshes', () => {
  // Three crates in a row, the middle one 3 m tall.
  const { mesh, collision } = bake({
    placements: [
      { asset: 'floor', at: [0, 0, 0] },
      { asset: 'crate', at: [-4, 0, 0] },
      { asset: 'crate', at: [0, 0, 0], params: { height: 3 } },
      { asset: 'crate', at: [4, 0, 0] },
    ],
  })
  const onTop = [{ x: -4, y: 1, z: 0 }, { x: 0, y: 3, z: 0 }, { x: 4, y: 1, z: 0 }]
  assert.deepEqual(checkSpawns({ spawns: onTop }, collision), [], 'the lids are at 1 m, 3 m and 1 m')
  close(meshBounds(mesh).max[1], 3, 'the tall crate is drawn')

  // Two pebbles: the one placed second must be the one its seed gives.
  const pebble = (seed) => ({ asset: 'pebble', at: [10, 0, 0], seed })
  const alone = (seed) => meshBounds(bake({ placements: [pebble(seed)] }).mesh).max[0]
  assert.notEqual(alone(1), alone(2))
  const both = bake({ placements: [{ asset: 'pebble', at: [0, 0, 0] }, pebble(2)] })
  assert.equal(meshBounds(both.mesh).max[0], alone(2))
  assert.equal(meshBounds(both.collision).max[0], alone(2))
})

test('info is the JSON the game loads: name, bounds, spawns with a yaw, ladders, points and camera views', () => {
  const { info } = bake(yard)
  assert.deepEqual(Object.keys(info), ['name', 'bounds', 'spawns', 'ladders', 'points', 'cameraViews', 'triangles', 'collisionTriangles', 'chunks'])
  assert.equal(info.name, 'yard')
  assert.deepEqual(info.spawns, [{ x: 0, y: 0, z: 0, yaw: 0 }, { x: 1, y: 0, z: 1, yaw: 2 }])
  assert.deepEqual(info.points, yard.points)
  assert.deepEqual(info.cameraViews, yard.cameraViews)
  assert.equal(info.bounds.min.length, 3)

  const bare = bake({ name: 'bare', placements: [{ asset: 'crate', at: [0, 0, 0] }] }).info
  assert.deepEqual([bare.spawns, bare.ladders, bare.points, bare.cameraViews], [[], [], {}, []], 'what a scene leaves out is empty, not missing')
  const ladder = { name: 'up', at: [1, 0, 2], yaw: 0.5, width: 0.8, height: 3 }
  assert.deepEqual(bake({ ...yard, ladders: [{ ...ladder, colour: 'red' }] }).info.ladders, [ladder], 'ladders are passed on, and only their fields')
  assert.deepEqual(bake({ ...yard, ladders: [{ ...ladder, nowhere: true }] }).info.ladders, [{ ...ladder, nowhere: true }], 'and nowhere, for the figures (client/avatars.js)')
})

test('the same scene bakes to the same bytes', () => {
  const a = bake(yard)
  const b = bake(structuredClone(yard))
  assert.deepEqual(a.mesh, b.mesh)
  assert.deepEqual(a.collision, b.collision)
  assert.deepEqual(a.info, b.info)
})

test('the collision mesh keeps placement order', () => {
  const { collision } = bake(yard)
  const floor = bake({ placements: [yard.placements[0]] }).collision
  assert.deepEqual(collision.positions.subarray(0, floor.positions.length), floor.positions)
})

test('the visual mesh is sorted into chunks: every triangle in exactly one run, inside the run\'s box', () => {
  // A floor, and nine crates 24 m apart: each crate is in a chunk of its own
  // (several, for the one that straddles the origin), listed out of order.
  const scene = {
    placements: [
      { asset: 'floor', at: [0, 0, 0], params: { size: 60 } },
      ...[24, -24, 0].flatMap((x) => [0, 24, -24].map((z) => ({ asset: 'crate', at: [x, 0, z] }))),
    ],
  }
  const { mesh, info } = bake(scene)
  const { size, ranges } = info.chunks
  assert.equal(size, CHUNK_SIZE)
  assert.ok(ranges.length >= 9, `nine crates in nine chunks, got ${ranges.length} runs`)

  let next = 0
  const cells = new Set()
  for (const { first, count, min, max } of ranges) {
    assert.equal(first, next, 'the runs follow each other with no gap')
    assert.ok(count > 0)
    next = first + count
    const p = mesh.positions.subarray(first * 9, next * 9)
    const cellOf = (t, axis) => Math.floor((p[t * 9 + axis] + p[t * 9 + 3 + axis] + p[t * 9 + 6 + axis]) / 3 / size)
    const cell = `${cellOf(0, 0)},${cellOf(0, 2)}`
    assert.ok(!cells.has(cell), `chunk ${cell} has one run`)
    cells.add(cell)
    for (let t = 0; t < count; t++) assert.equal(`${cellOf(t, 0)},${cellOf(t, 2)}`, cell, 'every triangle of a run has its centre in the run\'s chunk')
    assert.deepEqual({ min, max }, meshBounds({ positions: p }), 'the box is the box around the run')
  }
  assert.equal(next, mesh.materials.length, 'the runs cover the whole mesh')

  // Sorting moved triangles and lost none: same triangles as the unsorted merge.
  const key = (positions, materials, t) => `${materials[t]}:${positions.subarray(t * 9, t * 9 + 9).join(',')}`
  const sorted = Array.from(mesh.materials, (_, t) => key(mesh.positions, mesh.materials, t)).sort()
  const parts = scene.placements.map((placement) => bake({ placements: [placement] }).mesh)
  const plain = parts.flatMap((part) => Array.from(part.materials, (_, t) => key(part.positions, part.materials, t))).sort()
  assert.deepEqual(sorted, plain)
})

test('asset warnings are passed on with the asset\'s name', () => {
  const thin = { ...assets, sheet: { build: () => translate([0, 1, 0], box([2, 2, 0.1], 'metal')) } }
  const { warnings } = meshScene(buildScene({ placements: [{ asset: 'sheet', at: [0, 0, 0] }, { asset: 'sheet', at: [3, 0, 0] }] }, thin))
  assert.equal(warnings.length, 1, 'once per asset, not once per placement')
  assert.match(warnings[0], /^sheet: 1 box of 'metal' 0\.100 m thick/)
})

// --- The checks ------------------------------------------------------------------

test('checkPlacements: every placement names an existing asset and says where', () => {
  assert.deepEqual(checkPlacements(yard, assets), [])
  const problems = checkPlacements(
    {
      placements: [
        { asset: 'crate', at: [0, 0, 0] },
        { asset: 'crane', at: [0, 0, 0] },
        { asset: 'crate', at: [0, 0] },
        { asset: 'crate', at: [0, NaN, 0] },
        { asset: 'crate', at: [0, 0, 0], yaw: '90' },
        { asset: 'toString', at: [0, 0, 0] },
      ],
    },
    assets
  )
  assert.equal(problems.length, 5)
  assert.match(problems[0], /placement 1 \('crane'\): there is no asset of that name/)
  assert.match(problems[1], /placement 2 \('crate'\): 'at' must be \[x, y, z\]/)
  assert.match(problems[2], /placement 3/)
  assert.match(problems[3], /placement 4 \('crate'\): 'yaw' must be a number/)
  assert.match(problems[4], /placement 5 \('toString'\): there is no asset/)

  assert.match(checkPlacements({}, assets)[0], /a scene needs a list of placements/)
  assert.match(checkPlacements({ placements: [] }, assets)[0], /a scene needs a list of placements/)
  assert.throws(() => buildScene({ placements: [{ asset: 'crane', at: [0, 0, 0] }] }, assets), /there is no asset of that name/)
})

test('checkSpawns: a spawn must stand on the collision mesh at the height it states', () => {
  const { collision } = bake(yard)
  const check = (...spawns) => checkSpawns({ spawns }, collision)
  assert.deepEqual(check({ x: 0, y: 0, z: 0 }, { x: -6, y: 0, z: 6, yaw: 1 }), [])
  assert.deepEqual(check({ x: 0, y: 0.04, z: 0 }), [], 'a few centimetres off is rounding')
  assert.deepEqual(check({ x: 4, y: 1, z: 0 }), [], 'on top of the crate, stated as such')

  assert.match(check({ x: 0, y: 0.5, z: 0 })[0], /spawn 0 at \(0, 0\.5, 0\): no ground at that height \(ground there is at y = 0\.00\)/)
  assert.match(check({ x: 0, y: -1, z: 0 })[0], /no ground at that height/, 'the underside of the slab is not ground')
  assert.match(check({ x: 30, y: 0, z: 0 })[0], /there is no ground below or above it/)
  assert.match(check({ x: 0, y: 0, z: 0 }, { x: 0, y: 2, z: 0 })[0], /^spawn 1 /, 'the problem names the spawn')
  assert.match(check({ x: 0, y: NaN, z: 0 })[0], /x, y, z and yaw must be numbers/)
  assert.match(checkSpawns({ spawns: [] }, collision)[0], /a scene needs at least one spawn/)
  assert.match(checkSpawns({}, collision)[0], /a scene needs at least one spawn/)
})

test('checkSpawns: a spawn needs 2 m of room above the ground, a capsule wide', () => {
  const { collision } = bake({
    placements: [
      { asset: 'floor', at: [0, 0, 0] },
      { asset: 'crate', at: [4, 0, 0] }, // x 3..5, z -0.5..0.5, top at 1
      { asset: 'roof', at: [-4, 0, 0] }, // x -6..-2, z -2..2, underside at 1.5
      { asset: 'slope', at: [0, 0, 3] }, // x -2..2, climbing from z = 3
      { asset: 'crate', at: [0, 0, -5], params: { height: 3 } }, // x -1..1, z -5.5..-4.5, taller than a player
    ],
  })
  const check = (spawn) => checkSpawns({ spawns: [spawn] }, collision)
  assert.match(check({ x: 4, y: 0, z: 0 })[0], /something at y = 1\.00 is in the 2 m a player needs/, 'inside the crate, on the floor under it')
  assert.match(check({ x: -4, y: 0, z: 0 })[0], /something at y = 1\.50 is in the 2 m/, 'under a ceiling lower than a player')
  assert.match(check({ x: 2.7, y: 0, z: 0 })[0], /something at y = \d\.\d\d is in the 2 m/, 'clear of the crate at its centre, but not at its shoulder')
  assert.deepEqual(check({ x: 2.2, y: 0, z: 0 }), [], 'a capsule radius and a bit away from the crate')
  assert.deepEqual(check({ x: -4, y: 2, z: 0 }), [], 'on the roof')
  assert.match(check({ x: 0, y: 0, z: -5 })[0], /it is inside something solid/, 'inside a pillar whose top is above the head: nothing to hit on the way up')
  assert.match(check({ x: 0, y: 0, z: -4.2 })[0], /it is inside something solid/, 'beside the pillar with a shoulder in it')
  assert.deepEqual(check({ x: 0, y: 0, z: -3.8 }), [], 'beside the pillar with room')
  // Half way up the slope: 1 m along the ground is tan(30 degrees) m up.
  assert.deepEqual(check({ x: 0, y: Math.tan(Math.PI / 6), z: 4 }), [], 'on a 30 degree slope: the ground half a metre uphill is not an obstacle')
})

test('checkLadders: a ladder stands on the ground and its top exit is a floor with room for a player', () => {
  // The roof is a slab from y = 1.5 to 2 over x -6..-2, z -2..2. The ladder
  // goes up its east edge, climbed facing -X (yaw -90 degrees).
  const { collision } = bake({ placements: [{ asset: 'floor', at: [0, 0, 0] }, { asset: 'roof', at: [-4, 0, 0] }] })
  const good = { name: 'roof', at: [-1.8, 0, 0], yaw: -Math.PI / 2, width: 0.8, height: 2 }
  const check = (...ladders) => checkLadders({ ladders }, collision)
  assert.deepEqual(check(good), [])
  assert.deepEqual(checkLadders({}, collision), [], 'ladders are optional')
  assert.match(check({ ...good, at: [-1.8, 0.5, 0] })[0], /ladder 0 \('roof'\): no ground at its foot \(ground there is at y = 0\.00\)/)
  assert.match(check({ ...good, height: 1.5 })[0], /its top exit at \(-2\.8, 1\.5, 0\): no ground at that height/, 'the underside of the roof is not a floor')
  assert.match(check({ ...good, yaw: Math.PI / 2 })[0], /its top exit at \(-0\.8, 2, 0\): no ground at that height/, 'facing away from the roof')
  assert.match(check(good, good)[0], /ladder 1 \('roof'\): the name is already taken/)
  assert.match(check({ ...good, name: '' })[0], /it needs a name/)
  assert.match(check({ ...good, width: 0 })[0], /needs at: \[x, y, z\], yaw, and width and height above 0/)
  assert.match(check({ ...good, at: [0, 0] })[0], /needs at: \[x, y, z\]/)
})

test('checkLadders: a ladder that says it leads nowhere needs ground at its foot and nothing at its top', () => {
  // design.md D28 names the alley's ladder to nowhere as one to climb: up a
  // wall to a bricked-up doorway, with no floor at the top.
  const { collision } = bake({ placements: [{ asset: 'floor', at: [0, 0, 0] }, { asset: 'roof', at: [-4, 0, 0] }] })
  const nowhere = { name: 'up the wall', at: [-1.8, 0, 0], yaw: -Math.PI / 2, width: 0.8, height: 1.2, nowhere: true }
  const check = (...ladders) => checkLadders({ ladders }, collision)
  assert.deepEqual(check(nowhere), [])
  assert.match(check({ ...nowhere, nowhere: undefined })[0], /its top exit at .*: no ground at that height.*nowhere: true/, 'the sentence says how to mean it')
  assert.match(check({ ...nowhere, at: [-1.8, 0.5, 0] })[0], /no ground at its foot/)
})

test('checkLadders: the foot may not stand more than CHARACTER_SKIN above the ground, where no standing player could start the climb', () => {
  // ladderAt (src/shared/level.js) lets the feet be CHARACTER_SKIN below a
  // ladder's foot, no more: a foot 4 cm above the floor cannot be climbed.
  const { collision } = bake({ placements: [{ asset: 'floor', at: [0, 0, 0] }] })
  const ladder = { name: 'up', at: [0, 0, 0], yaw: 0, width: 0.8, height: 1, nowhere: true }
  const check = (y) => checkLadders({ ladders: [{ ...ladder, at: [0, y, 0] }] }, collision)
  assert.deepEqual(check(CHARACTER_SKIN), [])
  assert.deepEqual(check(-0.04), [], 'a foot a little below the floor is on the floor')
  assert.match(check(0.04)[0], /no ground at its foot/)
})

test('checkBounds: spawns, points and camera targets lie inside the scene', () => {
  const { info } = bake(yard)
  assert.deepEqual(checkBounds(yard, info.bounds), [])
  const stray = {
    spawns: [{ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 80 }],
    points: { cellar: { x: 0, y: -5, z: 0 }, middle: { x: 0, y: 0, z: 0 } },
    cameraViews: [
      { name: 'far', position: [0, 50, -90], target: [0, 0, 0] }, // the eye may be anywhere
      { name: 'lost', position: [0, 2, 0], target: [100, 0, 0] },
      { name: 'broken', position: [0, 2, 0] },
    ],
  }
  const problems = checkBounds(stray, info.bounds)
  assert.equal(problems.length, 4)
  assert.match(problems[0], /^spawn 1 at \(0,0,80\) is outside the scene, which spans \(-8,-1,-8\) to \(8,3,8\)/)
  assert.match(problems[1], /^point 'cellar' /)
  assert.match(problems[2], /^the target of camera view 'lost' /)
  assert.match(problems[3], /^the target of camera view 'broken' /)
})

test('the checks refuse what would reach the game as nonsense: text for a number, a camera view with no eye, a seed that is no whole number', () => {
  const { info } = bake(yard)
  const problems = checkBounds(
    {
      points: { quoted: { x: '0', y: 0, z: 0 }, listed: [0, 0, 0] },
      cameraViews: [
        { name: 'quoted', position: [0, 2, 0], target: ['0', '0', '0'] },
        { name: 'blind', target: [0, 0, 0] },
        { name: 'dizzy', position: [NaN, 2, 0], target: [0, 0, 0] },
        { name: 'flat', position: [0, 2], target: [0, 0, 0] },
      ],
    },
    info.bounds
  )
  assert.equal(problems.length, 6, problems.join('\n'))
  assert.match(problems[0], /^point 'quoted' must be three numbers, got \(0,0,0\)/)
  assert.match(problems[1], /^point 'listed' must be three numbers/)
  assert.match(problems[2], /^the target of camera view 'quoted' must be three numbers/)
  assert.match(problems[3], /^the position of camera view 'blind' must be three numbers/)
  assert.match(problems[4], /^the position of camera view 'dizzy' must be three numbers/)
  assert.match(problems[5], /^the position of camera view 'flat' must be three numbers/)

  // A seed is cut down to a whole number by the generator, so 1.5 would
  // silently be the same boulder as 1, and any text the same as 0.
  const seeded = (seed) => checkPlacements({ placements: [{ asset: 'pebble', at: [0, 0, 0], seed }] }, assets)
  assert.deepEqual([seeded(0), seeded(7), seeded(undefined)], [[], [], []])
  assert.match(seeded(1.5)[0], /placement 0 \('pebble'\): 'seed' must be a whole number/)
  assert.match(seeded('mossy')[0], /'seed' must be a whole number/)
})

test('checkScene is the spawn and bounds checks together', () => {
  const baked = bake(yard)
  assert.deepEqual(checkScene(yard, baked), [])
  const bad = { ...yard, spawns: [{ x: 0, y: 1, z: 0 }], points: { nowhere: { x: 99, y: 0, z: 0 } } }
  assert.equal(checkScene(bad, baked).length, 2)
})

test('checkBudget warns above the stated budgets, and meshScene passes the warning on', () => {
  assert.deepEqual(checkBudget({ triangles: VISUAL_TRIANGLE_BUDGET, collisionTriangles: COLLISION_TRIANGLE_BUDGET }), [])
  const over = checkBudget({ triangles: VISUAL_TRIANGLE_BUDGET + 1, collisionTriangles: COLLISION_TRIANGLE_BUDGET + 1 })
  assert.equal(over.length, 2)
  assert.match(over[0], /300001 triangles to draw is over the budget of 300000/)
  assert.match(over[1], /100001 collision triangles is over the budget of 100000/)
  assert.deepEqual(bake(yard).warnings, [])
})

// --- The real test yard ----------------------------------------------------------

// The asset modules as the bake script finds them, groups included (the
// test yard's ladder is alley/ladder).
async function loadAssets() {
  const loaded = {}
  for (const { name, file } of await findAssets(fileURLToPath(new URL('../assets/', import.meta.url)))) {
    loaded[name] = (await import(pathToFileURL(file).href)).default
  }
  return loaded
}

test('the test yard passes its checks and has every feature where the scene says it is', async () => {
  const built = buildScene(testyard, await loadAssets())
  assert.equal(built.cacheable, true)
  const baked = meshScene(built)
  assert.deepEqual(checkScene(testyard, baked), [])
  assert.deepEqual(checkBudget(baked.info), [])
  assert.ok(baked.info.triangles > 1000, 'it is more than a floor')

  const { info, collision } = baked
  assert.equal(info.name, 'testyard')
  assert.equal(info.spawns.length, 6)
  assert.deepEqual(info.ladders, testyard.ladders)
  assert.equal(info.ladders.length, 1)
  assert.ok(info.cameraViews.length >= 6)
  // About 40 m square; the tallest thing is a 10 m block.
  close(info.bounds.min[0], -20, 'west edge'); close(info.bounds.max[0], 20, 'east edge')
  close(info.bounds.min[2], -20, 'south edge'); close(info.bounds.max[2], 20, 'north edge')
  close(info.bounds.max[1], 10, 'the top of the blocks')

  // A named point is a place to stand, so the spawn check must accept it:
  // that proves the kerb's top is at 0.3 m, the platform's at 3 m, and that
  // the doorway and the alley are open to a player.
  const standing = Object.values(testyard.points)
  assert.deepEqual(checkSpawns({ spawns: standing }, collision), [])
  const { points } = testyard
  assert.equal(points.kerb.y, 0.3)
  assert.equal(points.platform.y, 3)

  // And it rejects the places that must be solid.
  const blocked = (x, y, z) => checkSpawns({ spawns: [{ x, y, z }] }, collision).length === 1
  assert.ok(blocked(3, 0, 12), 'inside the wall beside the doorway')
  assert.ok(blocked(12, 0, 5), 'inside a block')
  assert.ok(blocked(points.kerb.x, 0, points.kerb.z), 'inside the kerb')
  assert.ok(blocked(-12, 0, 5), 'inside the ramp')
  assert.ok(blocked(-4, 0, -15), 'inside a lamp post')
  // A railing has only thin geometry to draw, and a low wall to collide with.
  assert.ok(blocked(-12, 3, points.platform.z + 2.8), 'at the railing on the platform')
  // The cable is drawn and not collided with: standing under its middle is fine.
  assert.ok(!blocked(0, 0, -15), 'under the cable')
})

test('the test yard has what the level contract lists, at the sizes it lists', async () => {
  const placed = testyard.placements.map((placement) => placement.asset)
  for (const asset of ['ground', 'ramp', 'kerb', 'wall', 'kiosk', 'boulder', 'lamp-post', 'railing', 'cable']) {
    assert.ok(placed.includes(asset), `the yard has a ${asset}`)
  }
  assert.equal(placed.filter((asset) => asset === 'block').length, 3, 'two blocks make the alley, and one the tower')
  assert.ok(placed.filter((asset) => asset === 'lamp-post').length >= 2 && placed.filter((asset) => asset === 'boulder').length >= 2)

  const { mesh, collision } = meshScene(buildScene(testyard, await loadAssets()))
  const stands = (x, y, z) => checkSpawns({ spawns: [{ x, y, z }] }, collision).length === 0

  // The ramp climbs at 30 degrees from its foot: a ramp one degree
  // off would be 9 cm out at the last of these, and the check allows 5.
  const [x, , foot] = testyard.placements.find((placement) => placement.asset === 'ramp').at
  for (const along of [1, 2.5, 4]) {
    assert.ok(stands(x, along * Math.tan(Math.PI / 6), foot + along), `${along} m up the ramp the surface is where 30 degrees puts it`)
  }

  // The alley is 3.5 m wide: a player (0.5 m radius) has room 0.6 m from
  // where each face should be and not 0.4 m from it.
  const { alley } = testyard.points
  for (const side of [-1, 1]) {
    assert.ok(stands(alley.x, 0, alley.z + side * (1.75 - 0.6)), 'room beside the alley wall')
    assert.ok(!stands(alley.x, 0, alley.z + side * (1.75 - 0.4)), 'a shoulder in the alley wall')
  }

  // Every camera view sees what it looks at: nothing stands in the way
  // nearer than 3 m in front of the target (a target may be the middle of a
  // solid thing, whose own surface is then hit first).
  for (const { name, position, target } of testyard.cameraViews) {
    const toTarget = target.map((value, axis) => value - position[axis])
    const distance = Math.hypot(...toTarget)
    const hit = firstHit(mesh, position, toTarget.map((value) => value / distance))
    assert.ok(hit > distance - 3, `camera view '${name}': something ${hit.toFixed(1)} m away hides the target ${distance.toFixed(1)} m away`)
  }
})

// How far along a ray (from `origin` in the unit `direction`) a mesh is first
// hit, from either side; Infinity if never. Moller and Trumbore's method.
function firstHit({ positions: p }, origin, direction) {
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  let nearest = Infinity
  for (let i = 0; i < p.length; i += 9) {
    const edge1 = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]]
    const edge2 = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]]
    const h = cross(direction, edge2)
    const det = dot(edge1, h)
    if (Math.abs(det) < 1e-12) continue // the ray runs along the triangle
    const s = [origin[0] - p[i], origin[1] - p[i + 1], origin[2] - p[i + 2]]
    const u = dot(s, h) / det
    const q = cross(s, edge1)
    const v = dot(direction, q) / det
    const t = dot(edge2, q) / det
    if (u >= 0 && v >= 0 && u + v <= 1 && t > 1e-6 && t < nearest) nearest = t
  }
  return nearest
}
