// Tests for the client-side prediction reconciler (src/client/reconcile.js)
// against a REAL Rapier world and body, so the snap + replay path is
// exercised with genuine physics rather than mocks.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import RAPIER from '@dimforge/rapier3d-compat'
import { initRapier, createPhysicsWorld, createPlayerBody } from '../src/shared/physics.js'
import { createReconciler } from '../src/client/reconcile.js'
import { applyMovementInput } from '../src/shared/movement.js'
import { createEmptyInput } from '../src/shared/input.js'

before(async () => { await initRapier() })

// A clock whose offset is 0: client and server share one wall clock, so each
// history entry's `time` maps directly onto a state's `serverTime`.
const sharedClock = { offset: () => 0 }

const playerState = (overrides) => ({ x: 0, y: 5, z: 0, vx: 0, vy: 0, vz: 0, rotY: 0, color: '#fff', ...overrides })
const makeState = (tick, me) => ({ tick, serverTime: performance.now() / 1000, players: { me } })

function setup(clock = sharedClock) {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 0, 5, 0)
  const reconciler = createReconciler({ world, body, clock })
  // Predict `count` ticks starting at `fromTick` with the given input overrides.
  const predict = (fromTick, count, inputOverrides = {}) => {
    for (let t = fromTick; t < fromTick + count; t++) {
      const input = { ...createEmptyInput(t), ...inputOverrides }
      applyMovementInput(body, input)
      world.step()
      reconciler.record(t, input, body)
    }
  }
  return { world, body, reconciler, predict }
}

test('the first server state always snaps (corrects the spawn offset)', () => {
  const { body, reconciler, predict } = setup()
  predict(0, 5)
  reconciler.reconcile(makeState(100, playerState({ x: 10, z: -10 })), 'me')
  assert.equal(reconciler.consumeCorrection(), true)
  const pos = body.translation()
  assert.ok(Math.abs(pos.x - 10) < 0.5, 'x snapped toward the server')
  assert.ok(Math.abs(pos.z - -10) < 0.5, 'z snapped toward the server')
})

test('a subsequent state within tolerance causes no correction', () => {
  const { body, reconciler, predict } = setup()
  predict(0, 3)
  reconciler.reconcile(makeState(1, playerState({ y: body.translation().y })), 'me')
  reconciler.consumeCorrection()
  predict(3, 3)
  const p = body.translation()
  reconciler.reconcile(makeState(5, playerState({ x: p.x, y: p.y, z: p.z })), 'me')
  assert.equal(reconciler.consumeCorrection(), false)
})

test('a diverged state snaps to authority and replays, then the flag resets', () => {
  const { body, reconciler, predict } = setup()
  predict(0, 2)
  reconciler.reconcile(makeState(1, playerState()), 'me')
  reconciler.consumeCorrection()
  predict(2, 4, { forward: true, yaw: 0 })
  const before = { ...body.translation() }
  const vel = { ...body.linvel() }
  reconciler.reconcile(makeState(100, playerState({
    x: before.x + 3, y: before.y, z: before.z + 3,
    vx: vel.x + 1, vy: vel.y, vz: vel.z + 1,
  })), 'me')
  assert.equal(reconciler.consumeCorrection(), true)
  assert.equal(reconciler.consumeCorrection(), false, 'flag is one-shot')
  const after = body.translation()
  assert.ok(Math.abs(after.x - before.x) > 0.01 || Math.abs(after.z - before.z) > 0.01, 'present moved')
})

test('velocity is restored at the snap, not just position', () => {
  const { body, reconciler, predict } = setup()
  predict(0, 3, { forward: true, yaw: 0 })
  reconciler.reconcile(makeState(100, playerState({ vx: 5, vz: 5 })), 'me')
  reconciler.consumeCorrection()
  const v = body.linvel()
  assert.ok(Math.abs(v.x) > 0.5)
  assert.ok(Math.abs(v.z) > 0.5)
})

test('a stale (older tick) state is ignored', () => {
  const { body, reconciler, predict } = setup()
  predict(0, 4)
  reconciler.reconcile(makeState(10, playerState({ x: 5, z: 5 })), 'me')
  assert.equal(reconciler.consumeCorrection(), true)
  const posAfter = { ...body.translation() }
  reconciler.reconcile(makeState(5, playerState({ x: -5, z: -5 })), 'me')
  assert.equal(reconciler.consumeCorrection(), false)
  const posAfter2 = body.translation()
  assert.equal(posAfter.x, posAfter2.x)
  assert.equal(posAfter.z, posAfter2.z)
})

test('no clock offset or a missing local player is a no-op, never a throw', () => {
  const noClock = setup({ offset: () => null })
  noClock.predict(0, 2)
  noClock.reconciler.reconcile(makeState(1, playerState()), 'me')
  assert.equal(noClock.reconciler.consumeCorrection(), false)

  const { reconciler, predict } = setup()
  predict(0, 2)
  reconciler.reconcile({ tick: 1, serverTime: performance.now() / 1000, players: {} }, 'me')
  assert.equal(reconciler.consumeCorrection(), false)
})
