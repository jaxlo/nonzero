// Tests for the velocity-driven movement controller (src/shared/movement.js)
// against a real Rapier world: top speed, bounded acceleration, braking,
// gravity independence and determinism.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, createPlayerBody } from '../src/shared/physics.js'
import { applyMovementInput } from '../src/shared/movement.js'
import { createEmptyInput } from '../src/shared/input.js'
import { MOVEMENT_SPEED, MOVEMENT_ACCELERATION, FIXED_DT, TICK_RATE_HZ, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT } from '../src/shared/constants.js'

before(async () => { await initRapier() })

const restingY = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS
const horizontalSpeed = (body) => { const v = body.linvel(); return Math.hypot(v.x, v.z) }

/** A world with a player already standing on the floor. */
function standingPlayer() {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 0, restingY + 0.01, 0)
  for (let i = 0; i < TICK_RATE_HZ; i++) world.step() // settle onto the floor
  return { world, body }
}

function run(world, body, ticks, inputOverrides) {
  for (let t = 0; t < ticks; t++) {
    applyMovementInput(body, { ...createEmptyInput(t), ...inputOverrides })
    world.step()
  }
}

test('holding a key reaches MOVEMENT_SPEED and never exceeds it', () => {
  const { world, body } = standingPlayer()
  let maxSeen = 0
  for (let t = 0; t < TICK_RATE_HZ * 3; t++) {
    applyMovementInput(body, { ...createEmptyInput(t), forward: true })
    world.step()
    maxSeen = Math.max(maxSeen, horizontalSpeed(body))
  }
  assert.ok(maxSeen <= MOVEMENT_SPEED + 1e-6, `speed ${maxSeen} exceeded the cap`)
  assert.ok(Math.abs(horizontalSpeed(body) - MOVEMENT_SPEED) < 1e-3, `cruising speed ${horizontalSpeed(body)} is not the cap`)
  world.free()
})

test('speed changes by at most MOVEMENT_ACCELERATION * FIXED_DT per tick', () => {
  const { world, body } = standingPlayer()
  const maxChange = MOVEMENT_ACCELERATION * FIXED_DT
  let previous = horizontalSpeed(body)
  for (let t = 0; t < 20; t++) {
    applyMovementInput(body, { ...createEmptyInput(t), forward: true })
    world.step()
    const now = horizontalSpeed(body)
    assert.ok(now - previous <= maxChange + 1e-6, `tick ${t}: accelerated by ${now - previous}`)
    previous = now
  }
  // Full speed should take about MOVEMENT_SPEED / MOVEMENT_ACCELERATION seconds.
  const ticksToFull = Math.ceil(MOVEMENT_SPEED / maxChange)
  assert.ok(ticksToFull >= 5 && ticksToFull <= 7, `expected ~6 ticks to full speed, computed ${ticksToFull}`)
  world.free()
})

test('releasing every key brakes to a standstill instead of coasting', () => {
  const { world, body } = standingPlayer()
  run(world, body, 30, { forward: true })
  run(world, body, TICK_RATE_HZ, {})
  assert.ok(horizontalSpeed(body) < 1e-6, `still moving at ${horizontalSpeed(body)}`)
  world.free()
})

test('movement follows the yaw the body was given', () => {
  const { world, body } = standingPlayer()
  run(world, body, 30, { forward: true, yaw: Math.PI / 2 }) // yaw = PI/2 faces +X
  const v = body.linvel()
  assert.ok(v.x > MOVEMENT_SPEED - 1e-3, `vx ${v.x}`)
  assert.ok(Math.abs(v.z) < 1e-3, `vz ${v.z} should be ~0`)
  world.free()
})

test('movement never touches vertical velocity, so gravity still applies', () => {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 0, 10, 0) // airborne
  const before = body.linvel().y
  applyMovementInput(body, { ...createEmptyInput(0), forward: true })
  assert.equal(body.linvel().y, before, 'applyMovementInput changed vy')
  world.step()
  assert.ok(body.linvel().y < before, 'gravity accelerated the body downward')
  world.free()
})

test('two worlds given the same inputs end bit-for-bit in the same place', () => {
  const a = standingPlayer()
  const b = standingPlayer()
  for (let t = 0; t < 90; t++) {
    const input = { ...createEmptyInput(t), forward: t < 60, right: t > 20 && t < 50, yaw: t * 0.05 }
    applyMovementInput(a.body, input); a.world.step()
    applyMovementInput(b.body, input); b.world.step()
  }
  assert.deepEqual(a.body.translation(), b.body.translation())
  assert.deepEqual(a.body.linvel(), b.body.linvel())
  a.world.free(); b.world.free()
})
