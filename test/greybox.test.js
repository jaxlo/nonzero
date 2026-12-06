// The greybox of the Sump and the fragments that replace it
// (src/bake/greybox.js, scenes/sump.js). The bake of the whole scene runs in
// `npm run bake`; these tests check the composition, which is cheap.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { sump as blockout } from '../scenes/sump.blockout.js'
import sump, { FRAGMENTS, ZONES_OF } from '../scenes/sump.js'
import { cameraTarget, composeScene, greybox } from '../src/bake/greybox.js'
import { checkPlacements } from '../src/bake/scene.js'
import { findAssets } from '../scripts/bake.mjs'

const DEG = Math.PI / 180
const grey = greybox(blockout)

test('every solid volume and every ramp of the blockout is one named greybox placement; air is not placed', () => {
  const solid = blockout.volumes.filter((v) => v.kind !== 'lane' && v.kind !== 'prop-area')
  assert.deepEqual(grey.placements.map((p) => p.name), [...solid, ...blockout.ramps].map((v) => v.name))
  assert.ok(grey.placements.every(({ placement }) => placement.asset.startsWith('grey/')))
})

test('a volume is placed at the centre of its base, on a grid that fits twice into its thinnest side', () => {
  const placed = Object.fromEntries(grey.placements.map((p) => [p.name, p.placement]))
  assert.deepEqual(placed.b1.at, [21, 0, 38])
  assert.equal(placed.b1.asset, 'grey/block')
  assert.equal(placed['court-step-1'].asset, 'grey/slab', 'a floor is never on the coarse grid')
  assert.equal(placed.footbridge.asset, 'grey/deck', '0.25 m thick')
  assert.equal(placed['solar-canopy'].asset, 'grey/slab', '0.5 m thick')
  // The plaza floor has the round court cut out of it, in its own frame.
  assert.deepEqual(placed['plaza-floor'].params.holes, [{ shape: 'cylinder', offset: [5, 0, 2], size: [28, 3.75, 28], yaw: 0 }])
})

test('a ramp is placed at its start, turned toward its end', () => {
  const placed = Object.fromEntries(grey.placements.map((p) => [p.name, p.placement]))
  assert.deepEqual(placed['trench-ramp-east'].at, [-37, -3, 21])
  assert.ok(Math.abs(placed['trench-ramp-east'].yaw + 90 * DEG) < 1e-12, 'east is -X')
  assert.deepEqual(placed['trench-ramp-east'].params, { run: 10, rise: 3, width: 6, foundation: 0.5, material: 'concrete.light' })
  assert.equal(placed['k-roof-stairs'].params.foundation, 0.25, 'stairs off a catwalk reach one deck down, not to the yard')
})

test('spawns, landmarks and cameras become the scene\'s spawns, points and views, every target inside the site', () => {
  assert.equal(grey.spawns.length, blockout.spawns.length)
  assert.deepEqual(grey.points['root-foot'], { x: 0, y: -1, z: 6 })
  const { min, max } = blockout.site
  for (const view of grey.cameraViews) {
    assert.ok(view.target.every((v, axis) => v >= min[axis] && v <= max[axis]), `${view.name} looks at ${view.target}`)
  }
  // 20 m straight ahead when that is inside, else the middle of what is.
  assert.deepEqual(cameraTarget([0, 3, -16], 0, 0, blockout.site), [0, 3, 4])
  const overview = grey.cameraViews.find((view) => view.name === 'overview-from-south')
  assert.ok(overview.target[2] > -22 && overview.target[1] < 40)
})

test('the Sump scene is the greybox plus the props, while every zone fragment is empty, and places only assets that exist', async () => {
  const assets = Object.fromEntries((await findAssets(fileURLToPath(new URL('../assets', import.meta.url)))).map(({ name }) => [name, {}]))
  assert.deepEqual(checkPlacements(sump, assets), [])
  assert.equal(sump.name, 'sump')
  assert.deepEqual(Object.keys(FRAGMENTS).sort(), Object.keys(ZONES_OF).sort())
  // Fragments may fill in over time; the greybox count is what is left.
  const replaced = Object.values(FRAGMENTS).flatMap((fragment) => fragment.replaces ?? [])
  const added = Object.values(FRAGMENTS).reduce((total, fragment) => total + (fragment.placements ?? []).length, 0)
  assert.equal(sump.placements.length, grey.placements.length - replaced.length + added)
  // The props fragment places every blockout prop where the blockout says,
  // and may add dressing of its own after them.
  for (const { kind, position, yaw } of blockout.props) {
    const placed = FRAGMENTS.props.placements.some((p) => p.asset === `props/${kind}` && String(p.at) === String(position) && p.yaw === yaw)
    assert.ok(placed, `the blockout's ${kind} at ${position} is not placed by the props fragment`)
  }
})

test('every blockout zone with a volume is owned by exactly one fragment', () => {
  const owned = Object.values(ZONES_OF).flat()
  assert.equal(new Set(owned).size, owned.length, 'no zone has two owners')
  for (const { name, zone } of grey.placements) assert.ok(owned.includes(zone), `${name} is in zone ${zone}, which no fragment owns`)
})

test('a fragment replaces greybox, adds to the scene, and a mistake stops it with a sentence', () => {
  const zonesOf = { B12: ['B1', 'B2'], C: ['C'] }
  const scene = composeScene('x', grey, {
    B12: { replaces: ['b1'], placements: [{ asset: 'kit/shell', at: [21, 0, 38] }], points: { door: { x: 1, y: 0, z: 2 } }, cameraViews: [{ name: 'b1-face', position: [0, 3, 0], target: [21, 10, 28] }] },
    C: { ladders: [{ name: 'c-ladder', at: [0, 6, 4.35], yaw: Math.PI, width: 0.8, height: 6 }] },
  }, zonesOf)
  assert.equal(scene.placements.length, grey.placements.length)
  assert.deepEqual(scene.ladders.map((l) => l.name), ['c-ladder'], 'ladders are concatenated like placements')
  assert.equal(scene.placements.at(-1).asset, 'kit/shell')
  assert.ok(!scene.placements.some((p) => p.asset === 'grey/block' && p.at[0] === 21 && p.at[2] === 38), 'b1 is gone')
  assert.deepEqual(scene.points.door, { x: 1, y: 0, z: 2 })
  assert.equal(scene.cameraViews.at(-1).name, 'b1-face')

  assert.throws(() => composeScene('x', grey, { B12: { replaces: ['b4'] } }, zonesOf), /fragment B12 replaces 'b4', which is not a greybox placement/)
  assert.throws(() => composeScene('x', grey, { C: { replaces: ['b1'] } }, zonesOf), /fragment C replaces 'b1' of zone B1, which is not one of its zones \(C\)/)
  assert.throws(() => composeScene('x', grey, { B12: { replaces: ['b1'] }, C: { replaces: ['b1'] } }), /fragments B12 and C both replace 'b1'/)
  assert.throws(() => composeScene('x', grey, { C: { points: { 'root-foot': { x: 0, y: 0, z: 0 } } } }), /fragment C: the point 'root-foot' is already taken/)
  assert.throws(() => composeScene('x', grey, { C: { cameraViews: [{ name: 'spawn-view' }] } }), /the camera view 'spawn-view' is already taken/)
  assert.throws(() => composeScene('x', grey, { C: { replace: ['root-stack'] } }), /fragment C: unknown field 'replace'/)
})
