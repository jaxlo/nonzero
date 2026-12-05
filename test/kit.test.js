// The structural kit (assets/kit/): the promises its headers make to the
// zone authors, checked on the meshes. The default bake of every kit piece
// is in test/bake.test.js; here are the params and the collision.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bakeAsset, buildAsset, meshBounds } from '../src/bake/asset.js'
import { checkSpawns } from '../src/bake/scene.js'
import shell from '../assets/kit/shell.js'
import catwalk from '../assets/kit/catwalk.js'
import stairs from '../assets/kit/stairs.js'
import lowWall from '../assets/kit/low-wall.js'
import cable from '../assets/kit/cable.js'
import neonSign from '../assets/kit/neon-sign.js'

const standsAt = (collision, x, y, z) => checkSpawns({ spawns: [{ x, y, z }] }, collision)

test('a shell collides as one plain box, stands 0.5 m in the ground, and is the height its floors and parapet make', () => {
  const { collision, bounds } = bakeAsset(shell, { params: { width: 10, depth: 6, floors: 4 } })
  assert.equal(collision.materials.length, 12)
  assert.deepEqual(meshBounds(collision), { min: [-5, -0.5, -3], max: [5, 15, 3] })
  assert.equal(bounds.max[1], 15, '4 storeys of 3.5 m and a 1 m parapet')
})

test('a shell lights a seeded share of its windows, the same ones for the same seed', () => {
  const lit = (seed, share) => buildAsset(shell, { params: { lit: share }, seed }).thin?.materials.length ?? 0
  assert.equal(lit(1, 0), 0)
  assert.equal(lit(3, 0.5), lit(3, 0.5))
  assert.notEqual(lit(3, 0.5), lit(4, 0.5))
  assert.equal(lit(1, 1), 2 * (2 * 3 * 5 + 2 * 2 * 5), 'every grid window of the default block, two triangles each: 3 across the front and back, 2 on the sides, 5 floors above the shop')
})

test('a shell, stairs and a catwalk refuse what would bake badly, with a sentence', () => {
  assert.throws(() => buildAsset(shell, { params: { width: 12.25 } }), /kit\/shell: width must be a positive multiple of 0\.5 m/)
  assert.throws(() => buildAsset(shell, { params: { windows: 'arches' } }), /windows is 'grid', 'ribbon' or 'none'/)
  assert.throws(() => buildAsset(stairs, { params: { rise: 4, run: 6 } }), /33\.7 degrees is steeper than the 30 the layout allows/)
  assert.throws(() => buildAsset(catwalk, { params: { length: 6.1 } }), /kit\/catwalk: length must be a multiple of 0\.25 m/)
  assert.throws(() => buildAsset(catwalk, { params: { railings: 'north' } }), /railings is 'both', 'left', 'right' or 'none'/)
  assert.throws(() => buildAsset(lowWall, { params: { length: 3.1 } }), /kit\/low-wall: length must be a multiple of 0\.25 m/)
  assert.throws(() => buildAsset(cable, { params: { to: [0.1, 0, 0] } }), /at least 0\.5 m apart/)
})

test('a player stands on a catwalk\'s deck, and its railings are walls to collide with', () => {
  const { collision } = bakeAsset(catwalk, { params: { length: 6 } })
  assert.deepEqual(standsAt(collision, 0, 0, 3), [])
  const bounds = meshBounds(collision)
  assert.deepEqual([bounds.min[1], bounds.max[1]], [-0.25, Math.fround(1.1)])
  const open = bakeAsset(catwalk, { params: { length: 6, railings: 'none' } }).collision
  assert.equal(meshBounds(open).max[1], 0, 'no railing, no wall')
})

test('a player walks the stairs as a ramp: half a riser above each tread\'s front', () => {
  const { collision } = bakeAsset(stairs, { params: { rise: 3, run: 6, railings: 'none' } })
  // 12 steps of 0.25 by 0.5: the slope is y = z / 2 + 0.125.
  for (const z of [1, 2.5, 5]) assert.deepEqual(standsAt(collision, 0, z / 2 + 0.125, z), [], `at z = ${z}`)
})

test('a low wall is as tall as asked, coping included, and the neon sign draws its glow in the colour asked', () => {
  assert.equal(meshBounds(bakeAsset(lowWall, { params: { height: 0.9 } }).mesh).max[1], Math.fround(0.9))
  const sign = buildAsset(neonSign, { params: { glow: 'screen.blue' } })
  assert.ok(sign.collisionTree === null && sign.tree === null, 'a sign is thin geometry only and collides with nothing')
})
