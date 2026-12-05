// Tests for the fake-player spawner (src/client/fake-players.js). The path
// function is pure; the spawner is run against the REAL remote-players and
// avatars modules (Three.js scene objects work in Node without a GPU), which
// is the point of the fakes: they must go down the same path as real remote
// players. The avatars get no baked figure here, so they would draw capsules.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createAvatars } from '../src/client/avatars.js'
import { createFakePlayers, fakePlayerAt } from '../src/client/fake-players.js'
import { createRemotePlayers } from '../src/client/remote-players.js'
import { FLOOR_SIZE, MOVEMENT_SPEED } from '../src/shared/constants.js'

/** A clock the test moves by hand. */
function manualClock() {
  return { t: 100, synced: true, serverNow() { return this.t }, isSynced() { return this.synced } }
}

/** Real remote players plus a spawner, cleaned up when the test ends. */
function setup(t) {
  const clock = manualClock()
  const remotePlayers = createRemotePlayers(createAvatars(new THREE.Scene(), null), clock)
  const fakes = createFakePlayers({ remotePlayers, clock })
  t.after(() => fakes.setCount(0)) // stops the timer, or the test run would never end
  return { clock, remotePlayers, fakes }
}

test('a fake stays on the floor, standing, and walks at a plausible speed', () => {
  const dt = 1 / 30
  for (const index of [0, 1, 7, 199, 999]) {
    for (let t = 0; t < 600; t += 0.37) {
      const p = fakePlayerAt(index, t)
      assert.ok(Math.abs(p.x) < FLOOR_SIZE && Math.abs(p.z) < FLOOR_SIZE, `fake ${index} left the floor at t=${t}`)
      assert.equal(p.y, 1)
      const q = fakePlayerAt(index, t + dt)
      const speed = Math.hypot(q.x - p.x, q.z - p.z) / dt
      assert.ok(speed <= MOVEMENT_SPEED * 1.1, `fake ${index} moves at ${speed}`)
    }
  }
})

test('a fake faces the way it moves', () => {
  const dt = 1e-4
  for (const index of [0, 3, 42]) {
    for (const t of [0, 1.5, 20, 333]) {
      const p = fakePlayerAt(index, t)
      const q = fakePlayerAt(index, t + dt)
      const length = Math.hypot(q.x - p.x, q.z - p.z)
      // Forward is (sin yaw, 0, cos yaw), see shared/orientation.js.
      assert.ok(Math.abs((q.x - p.x) / length - Math.sin(p.yaw)) < 1e-3)
      assert.ok(Math.abs((q.z - p.z) / length - Math.cos(p.yaw)) < 1e-3)
    }
  }
})

test('fakes do not all stand in the same place', () => {
  const seen = new Set()
  for (let i = 0; i < 200; i++) {
    const p = fakePlayerAt(i, 50)
    seen.add(`${Math.round(p.x)},${Math.round(p.z)}`)
  }
  assert.ok(seen.size > 150, `only ${seen.size} distinct positions among 200 fakes`)
})

test('fakes are drawn by the real remote-players module, where their path says', (t) => {
  const { clock, remotePlayers, fakes } = setup(t)
  fakes.setCount(200)
  fakes.feed()
  clock.t += 0.1
  fakes.feed()
  clock.t += 0.1 // now the render time (0.2 s behind) is the first snapshot
  remotePlayers.update()

  const drawn = remotePlayers.drawnPositions()
  assert.equal(Object.keys(drawn).length, 200)
  assert.equal(remotePlayers.count(), 200)
  const expected = fakePlayerAt(7, 100)
  assert.ok(Math.abs(drawn['fake-7'].x - expected.x) < 1e-9)
  assert.ok(Math.abs(drawn['fake-7'].z - expected.z) < 1e-9)
})

test('lowering the count removes the surplus at once; raising it adds at the next feed', (t) => {
  const { remotePlayers, fakes } = setup(t)
  fakes.setCount(50)
  fakes.feed()
  assert.equal(remotePlayers.count(), 50)

  fakes.setCount(10)
  assert.equal(remotePlayers.count(), 10)

  fakes.setCount(30)
  fakes.feed()
  assert.equal(remotePlayers.count(), 30)

  fakes.setCount(0)
  assert.equal(remotePlayers.count(), 0)
})

test('fakes come back after the roster is cleared, as on a welcome', (t) => {
  const { remotePlayers, fakes } = setup(t)
  fakes.setCount(5)
  fakes.feed()
  remotePlayers.clear()
  assert.equal(remotePlayers.count(), 0)
  fakes.feed()
  assert.equal(remotePlayers.count(), 5)
})

test('nothing is fed before the clock is synced', (t) => {
  const { clock, remotePlayers, fakes } = setup(t)
  clock.synced = false
  fakes.setCount(5)
  fakes.feed()
  assert.equal(remotePlayers.count(), 0)
})
