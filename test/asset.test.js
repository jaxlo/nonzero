// Tests for src/bake/asset.js: the step from an asset module's default
// export to a mesh, with no files involved. The script around it (the cache,
// the output files) is covered by test/bake.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bakeAsset, buildAsset, meshAsset, DEFAULT_SEED } from '../src/bake/asset.js'
import { DEFAULT_CELL_SIZE } from '../src/bake/mesher.js'
import { analyseMesh } from '../src/bake/report.js'
import { box, custom, sphere, translate } from '../src/bake/sdf.js'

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
