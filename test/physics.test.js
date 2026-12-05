// The shared physics world must put a resting player exactly where the client
// draws the floor: body centre at HALF_HEIGHT + RADIUS above y = 0.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, createPlayerBody } from '../src/shared/physics.js'
import { PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT, TICK_RATE_HZ } from '../src/shared/constants.js'

before(async () => { await initRapier() })

test('a dropped player comes to rest standing on y = 0', () => {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 0, 3, 0)
  for (let i = 0; i < TICK_RATE_HZ * 3; i++) world.step() // three simulated seconds
  const restingCentre = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS
  assert.ok(Math.abs(body.translation().y - restingCentre) < 0.02,
    `expected centre near ${restingCentre}, got ${body.translation().y}`)
  assert.ok(Math.abs(body.linvel().y) < 0.05, 'vertical velocity has settled')
  world.free()
})

test('the player body cannot be rotated by physics (rotations are locked)', () => {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 0, 3, 0)
  body.applyTorqueImpulse({ x: 0, y: 5, z: 0 }, true)
  for (let i = 0; i < 30; i++) world.step()
  const q = body.rotation()
  assert.ok(Math.abs(q.x) < 1e-9 && Math.abs(q.y) < 1e-9 && Math.abs(q.z) < 1e-9 && Math.abs(q.w - 1) < 1e-9)
  world.free()
})
