// Tests for scripts/walk.mjs: walk() plays a debug script (client/debug.js)
// through the shared rules on any physics world, as the server does. The
// command line itself reads the baked level, which `npm test` does not bake;
// test/is-main.test.js starts it with a bad option.

import { before, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { walk, loadWorld } from '../scripts/walk.mjs'
import { initRapier, createPhysicsWorld, FLAT_FLOOR } from '../src/shared/physics.js'

before(async () => { await initRapier() })

test('walk() plays a script from where the feet are: W at yaw 0 runs along +Z, j jumps 0.6 m, and the player stands again', () => {
  const world = createPhysicsWorld(FLAT_FLOOR)
  const ticks = []
  const last = walk(world, { x: 1, y: 0, z: -5 }, 0, 'w:1,j:0.1,-:1', (t) => ticks.push(t))
  assert.equal(ticks.length, 30 + 3 + 30)
  assert.equal(ticks[0].step, 0)
  assert.equal(last.step, 2)
  // 0.2 s to reach 10 m/s, then 10 m/s, then braking: about 9 m in the first second.
  assert.ok(ticks[29].z > 3.5 && ticks[29].z < 4.5, `z = ${ticks[29].z}`)
  assert.ok(Math.abs(ticks[29].x - 1) < 1e-6, 'straight along +Z')
  const highest = Math.max(...ticks.map((t) => t.y))
  assert.ok(Math.abs(highest - 0.6) < 0.01, `the jump peaked at ${highest}`)
  assert.equal(last.grounded, true)
  assert.ok(Math.abs(last.y) < 0.002, `back on the floor, feet at ${last.y}`)
  assert.equal(last.ladder, null)
  assert.equal(world.colliders.len(), 1, 'the walker\'s character is removed afterwards; only the floor is left')
  world.free()
})

test('loadWorld() refuses a directory with no baked level instead of walking on the flat floor', async () => {
  const empty = mkdtempSync(path.join(tmpdir(), 'nonzero-walk-test-'))
  try {
    await assert.rejects(loadWorld(empty), /no baked level.*npm run bake/)
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
})
