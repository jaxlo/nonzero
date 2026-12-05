// Tests for src/bake/asset.js: the step from an asset module's default
// export to a mesh, with no files involved. The script around it (the cache,
// the output files) is covered by test/bake.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bakeAsset, buildAsset, meshAsset, DEFAULT_SEED } from '../src/bake/asset.js'
import { DEFAULT_CELL_SIZE } from '../src/bake/mesher.js'
import { analyseMesh } from '../src/bake/report.js'
import { box, custom, sphere, translate } from '../src/bake/sdf.js'
import { materialIndex } from '../src/bake/palette.js'
import { panel, tube } from '../src/bake/thin.js'

const crate = { build: () => translate([0, 0.5, 0], box([2, 1, 1], 'wood')) }

test('buildAsset describes the asset without meshing it', () => {
  const built = buildAsset(crate)
  assert.equal(built.cellSize, DEFAULT_CELL_SIZE)
  assert.deepEqual(built.bounds, { min: [-1, 0, -0.5], max: [1, 1, 0.5] })
  assert.match(built.hash, /^[0-9a-f]{64}$/)
  assert.equal(built.cacheable, true)
  assert.equal(built.tree.kind, 'translate')
  assert.equal(built.mesh, undefined)
})

test('the hash changes with the tree and with the cell size, and not with how the module is written', () => {
  const hash = (asset, options) => buildAsset(asset, options).hash
  assert.equal(hash(crate), hash({ build: crate.build }))
  assert.notEqual(hash(crate), hash({ build: () => translate([0, 0.5, 0], box([2, 1, 1], 'stone')) }), 'a material')
  assert.notEqual(hash(crate), hash({ cellSize: 0.5, build: crate.build }), 'the cell size')
  assert.equal(hash(crate), hash({ cellSize: DEFAULT_CELL_SIZE, build: crate.build }), 'the default cell size, written out')
})

test('the mesher options of an asset module reach the mesher and are part of the hash', () => {
  const sharp = bakeAsset(crate)
  const soft = bakeAsset({ soft: true, build: crate.build })
  const unmerged = bakeAsset({ simplify: false, build: crate.build })
  assert.deepEqual([sharp.soft, sharp.simplify], [false, true], 'the default: sharp edges, flat areas merged')
  assert.deepEqual([soft.soft, soft.simplify], [true, false], 'a soft asset keeps its facets')
  assert.deepEqual([unmerged.soft, unmerged.simplify], [false, false])

  assert.equal(sharp.mesh.materials.length, 12, 'a crate is two triangles per face')
  assert.ok(unmerged.mesh.materials.length > 100, 'unless the asset says simplify: false')
  assert.equal(soft.mesh.materials.length, unmerged.mesh.materials.length)
  // Soft rounds the corners off, so the crate no longer reaches its bounds.
  assert.ok(analyseMesh(soft.mesh).signedVolume < analyseMesh(sharp.mesh).signedVolume)

  assert.notEqual(sharp.hash, soft.hash)
  assert.notEqual(sharp.hash, unmerged.hash)
  assert.notEqual(soft.hash, unmerged.hash)
  assert.equal(sharp.hash, buildAsset({ soft: false, simplify: true, build: crate.build }).hash, 'the defaults, written out')
})

test('params and the seed reach build(), and the defaults are {} and DEFAULT_SEED', () => {
  const pebble = { build: ({ size = 2 } = {}, rng) => sphere(size * rng.range(0.5, 1), 'stone') }
  assert.equal(buildAsset(pebble).hash, buildAsset(pebble, { params: {}, seed: DEFAULT_SEED }).hash)
  assert.notEqual(buildAsset(pebble).hash, buildAsset(pebble, { seed: 2 }).hash, 'another seed is another shape')
  assert.notEqual(buildAsset(pebble).hash, buildAsset(pebble, { params: { size: 3 } }).hash, 'and so is another size')
})

test('a tree with a custom() node is not cacheable', () => {
  const ball = { build: () => custom((x, y, z) => Math.hypot(x, y - 1, z) - 1, { min: [-1, 0, -1], max: [1, 2, 1] }, 'stone') }
  assert.equal(buildAsset(ball).cacheable, false)
})

test('something that is not an asset module is refused', () => {
  assert.throws(() => buildAsset({ name: 'no build function' }), /an asset module must "export default \{ build/)
  assert.throws(() => buildAsset(undefined), /an asset module must/)
})

test('meshAsset returns a closed, outward-facing mesh, and warns about a part the grid will lose', () => {
  const { mesh, warnings } = meshAsset(buildAsset(crate))
  const report = analyseMesh(mesh)
  assert.ok(report.triangles > 0)
  assert.equal(report.closed, true)
  assert.ok(report.signedVolume > 0)
  assert.deepEqual(warnings, [])

  const sheet = { build: () => translate([0, 1, 0], box([2, 2, 0.1], 'steel')) } // 0.1 m thick on 0.25 m cells
  const thin = meshAsset(buildAsset(sheet)).warnings
  assert.equal(thin.length, 1)
  assert.match(thin[0], /box of 'steel' 0\.100 m thick: under two cells \(0\.500 m\)/)
})

test('bakeAsset is buildAsset and meshAsset in one call', () => {
  const baked = bakeAsset(crate)
  const built = buildAsset(crate)
  assert.equal(baked.hash, built.hash)
  assert.deepEqual(baked.bounds, built.bounds)
  assert.deepEqual(baked.mesh, meshAsset(built).mesh)
  assert.deepEqual(baked.warnings, [])
})

// --- Direct geometry -----------------------------------------------------------

// A wire from the crate's lid up to a point 3 m above the ground, and a sign beside it.
const wire = () => tube([[0, 1, 0], [0, 3, 0]], 0.02, { material: 'rubber', sides: 4 })
const sign = () => panel([[2, 0, 0], [3, 0, 0], [3, 1, 0], [2, 1, 0]], { material: 'paint.red' })

test('build() may return thin meshes with the tree, and the visual mesh is both', () => {
  const solid = bakeAsset(crate)
  const baked = bakeAsset({ build: () => ({ tree: crate.build(), thin: [wire(), sign()] }) })
  const added = wire().materials.length + sign().materials.length
  assert.equal(baked.mesh.materials.length, solid.mesh.materials.length + added)
  assert.deepEqual(baked.mesh.positions.subarray(0, solid.mesh.positions.length), solid.mesh.positions, 'the meshed tree comes first')
  const tail = [...baked.mesh.materials.subarray(solid.mesh.materials.length)]
  assert.deepEqual(new Set(tail), new Set([materialIndex('rubber'), materialIndex('paint.red')]), 'thin materials are palette names')
  assert.deepEqual(baked.bounds.max, [3, 3, 0.5], 'the bounds contain the thin parts')
  assert.ok(Math.abs(baked.bounds.min[0] - -1) < 1e-6)
})

test('an asset may be thin geometry only, as one mesh or a list', () => {
  const cable = bakeAsset({ build: () => ({ thin: wire() }) })
  assert.equal(cable.tree, null)
  assert.deepEqual(cable.mesh, wire())
  assert.equal(cable.collision, null, 'nothing to collide with')
  assert.equal(cable.cacheable, true)
  assert.deepEqual(bakeAsset({ build: () => ({ thin: [wire()] }) }).mesh, wire())
})

test('thin geometry is part of the hash', () => {
  const withWire = (radius) => ({ build: () => ({ tree: crate.build(), thin: tube([[0, 1, 0], [0, 3, 0]], radius, { material: 'rubber' }) }) })
  assert.equal(buildAsset(withWire(0.02)).hash, buildAsset(withWire(0.02)).hash)
  assert.notEqual(buildAsset(withWire(0.02)).hash, buildAsset(withWire(0.03)).hash)
  assert.notEqual(buildAsset(withWire(0.02)).hash, buildAsset(crate).hash)
  const painted = { build: () => ({ tree: crate.build(), thin: tube([[0, 1, 0], [0, 3, 0]], 0.02, { material: 'metal' }) }) }
  assert.notEqual(buildAsset(withWire(0.02)).hash, buildAsset(painted).hash, 'a thin material')
})

test('build() returning anything else is refused', () => {
  const refused = /build\(\) must return an SDF tree, or \{ tree, thin \}/
  assert.throws(() => buildAsset({ build: () => undefined }), refused)
  assert.throws(() => buildAsset({ build: () => ({}) }), refused)
  assert.throws(() => buildAsset({ build: () => ({ thin: [] }) }), refused)
  assert.throws(() => buildAsset({ build: () => ({ tree: 'a box' }) }), refused)
  assert.throws(() => buildAsset({ build: () => ({ thin: [{ positions: [0, 0, 0], materials: [0] }] }) }), refused)
  assert.throws(() => buildAsset({ build: () => ({ tree: crate.build(), collisionTree: 'a box' }) }), /collisionTree must be an SDF tree/)
})

// --- Collision -------------------------------------------------------------------

test('the default collision mesh is the meshed tree itself, without the thin parts', () => {
  const baked = bakeAsset({ build: () => ({ tree: crate.build(), thin: wire() }) })
  assert.deepEqual(baked.collision, bakeAsset(crate).mesh)
  const once = meshAsset(buildAsset(crate))
  assert.equal(once.collision, once.mesh, 'for a tree-only asset it is the same object: no second meshing pass')
})

test('collision: false gives no collision mesh', () => {
  const baked = bakeAsset({ collision: false, build: crate.build })
  assert.equal(baked.collision, null)
  assert.ok(baked.mesh.materials.length > 0)
  assert.notEqual(buildAsset({ collision: false, build: crate.build }).hash, buildAsset(crate).hash)
})

test('collisionCellSize meshes the collision on its own grid', () => {
  // A ball, not a box: its triangle count follows the grid however cleverly
  // the mesher merges flat areas.
  const big = { build: () => translate([0, 2, 0], sphere(2, 'stone')) }
  const coarse = bakeAsset({ collisionCellSize: 1, build: big.build })
  const same = bakeAsset(big)
  assert.deepEqual(coarse.mesh, same.mesh, 'the visual mesh is untouched')
  assert.ok(coarse.collision.materials.length < same.collision.materials.length / 4, 'far fewer triangles to collide with')
  assert.equal(analyseMesh(coarse.collision).closed, true)
  assert.notEqual(buildAsset({ collisionCellSize: 1, build: big.build }).hash, buildAsset(big).hash)
})

test('collisionTree replaces the shape that is collided with, also for an asset that is thin only', () => {
  const post = () => translate([0, 1, 0], box([0.5, 2, 0.5], 'metal'))
  const ornate = bakeAsset({ build: () => ({ tree: crate.build(), collisionTree: post() }) })
  assert.deepEqual(ornate.mesh, bakeAsset(crate).mesh)
  assert.deepEqual(ornate.collision, bakeAsset({ build: post }).mesh)

  const railing = bakeAsset({ build: () => ({ thin: wire(), collisionTree: post() }) })
  assert.deepEqual(railing.mesh, wire())
  assert.deepEqual(railing.collision, bakeAsset({ build: post }).mesh)

  const hash = (collisionTree) => buildAsset({ build: () => ({ tree: crate.build(), collisionTree }) }).hash
  assert.notEqual(hash(post()), hash(translate([0, 1, 0], box([0.5, 2, 1], 'metal'))), 'the collision tree is part of the hash')
  const blob = custom((x, y, z) => Math.hypot(x, y - 1, z) - 1, { min: [-1, 0, -1], max: [1, 2, 1] }, 'stone')
  assert.equal(buildAsset({ build: () => ({ tree: crate.build(), collisionTree: blob }) }).cacheable, false)
})

test('a soft asset meshes its own collisionTree sharp: a block stays a block', () => {
  const post = () => translate([0, 1, 0], box([0.5, 2, 0.5], 'metal'))
  const blob = { soft: true, build: () => ({ tree: sphere(1, 'bark'), collisionTree: post() }) }
  const { collision } = bakeAsset(blob)
  assert.deepEqual(collision, bakeAsset({ build: post }).mesh, 'the same triangles as the box baked sharp')
  assert.equal(collision.materials.length, 12)
})

test('a collision tree too thin for its grid gets its own warning', () => {
  const thinPost = { build: () => ({ tree: crate.build(), collisionTree: translate([0, 1, 0], box([0.1, 2, 0.1], 'metal')) }) }
  const { warnings } = meshAsset(buildAsset(thinPost))
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /^collision: 1 box of 'metal' 0\.100 m thick/)
})
