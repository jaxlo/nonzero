// Tests for the movement code (src/shared/movement.js) on the flat floor,
// against a real Rapier world: top speed, bounded acceleration, braking,
// gravity and determinism. Slopes, steps and ledges are in character.test.js.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, createCharacter, getCharacterState } from '../src/shared/physics.js'
import { applyMovementInput, isGrounded } from '../src/shared/movement.js'
import { createEmptyInput } from '../src/shared/input.js'
import {
  MOVEMENT_SPEED, MOVEMENT_ACCELERATION, FIXED_DT, TICK_RATE_HZ, GRAVITY,
  PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT, CHARACTER_SKIN,
} from '../src/shared/constants.js'

before(async () => { await initRapier() })

const restingY = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN
const horizontalSpeed = (character) => Math.hypot(character.velocity.x, character.velocity.z)

/** A world with a player already standing on the floor. */
function standingPlayer() {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 0, restingY, 0)
  return { world, character }
}

function run(world, character, ticks, inputOverrides) {
  for (let t = 0; t < ticks; t++) {
    applyMovementInput(character, { ...createEmptyInput(t), ...inputOverrides })
    world.step()
  }
}

test('holding a key reaches MOVEMENT_SPEED and never exceeds it', () => {
  const { world, character } = standingPlayer()
  let maxSeen = 0
  for (let t = 0; t < TICK_RATE_HZ * 3; t++) {
    applyMovementInput(character, { ...createEmptyInput(t), forward: true })
    world.step()
    maxSeen = Math.max(maxSeen, horizontalSpeed(character))
  }
  assert.ok(maxSeen <= MOVEMENT_SPEED + 1e-6, `speed ${maxSeen} exceeded the cap`)
  assert.ok(Math.abs(horizontalSpeed(character) - MOVEMENT_SPEED) < 1e-3, `cruising speed ${horizontalSpeed(character)} is not the cap`)
  world.free()
})

test('on flat ground the body really travels at the velocity it was given', () => {
  const { world, character } = standingPlayer()
  run(world, character, 10, { forward: true }) // reach full speed
  const before = character.body.translation()
  run(world, character, TICK_RATE_HZ, { forward: true })
  const after = character.body.translation()
  const travelled = Math.hypot(after.x - before.x, after.z - before.z)
  // One second at full speed. The controller may shave a little off when a
  // sweep grazes the floor; more than 1 % would be a visible hitch.
  assert.ok(travelled <= MOVEMENT_SPEED + 1e-3, `travelled ${travelled} in one second`)
  assert.ok(travelled > MOVEMENT_SPEED * 0.99, `travelled only ${travelled} in one second`)
  assert.ok(Math.abs(after.y - restingY) < 1e-4, `height changed to ${after.y} while walking on flat ground`)
  world.free()
})

test('speed changes by at most MOVEMENT_ACCELERATION * FIXED_DT per tick', () => {
  const { world, character } = standingPlayer()
  const maxChange = MOVEMENT_ACCELERATION * FIXED_DT
  let previous = horizontalSpeed(character)
  for (let t = 0; t < 20; t++) {
    applyMovementInput(character, { ...createEmptyInput(t), forward: true })
    world.step()
    const now = horizontalSpeed(character)
    assert.ok(now - previous <= maxChange + 1e-6, `tick ${t}: accelerated by ${now - previous}`)
    previous = now
  }
  // Full speed should take about MOVEMENT_SPEED / MOVEMENT_ACCELERATION seconds.
  const ticksToFull = Math.ceil(MOVEMENT_SPEED / maxChange)
  assert.ok(ticksToFull >= 5 && ticksToFull <= 7, `expected ~6 ticks to full speed, computed ${ticksToFull}`)
  world.free()
})

test('releasing every key brakes to a standstill instead of coasting', () => {
  const { world, character } = standingPlayer()
  run(world, character, 30, { forward: true })
  run(world, character, TICK_RATE_HZ, {})
  assert.equal(horizontalSpeed(character), 0, 'velocity is exactly zero once stopped')
  const stopped = character.body.translation()
  run(world, character, TICK_RATE_HZ, {})
  assert.deepEqual(character.body.translation(), stopped, 'and the body no longer moves at all')
  world.free()
})

test('movement follows the yaw the body was given', () => {
  const { world, character } = standingPlayer()
  run(world, character, 30, { forward: true, yaw: Math.PI / 2 }) // yaw = PI/2 faces +X
  const v = character.velocity
  assert.ok(v.x > MOVEMENT_SPEED - 1e-3, `vx ${v.x}`)
  assert.ok(Math.abs(v.z) < 1e-3, `vz ${v.z} should be ~0`)
  assert.ok(character.body.translation().x > 5, 'and the body went that way')
  world.free()
})

test('an airborne player is accelerated by gravity; a standing one keeps a vertical velocity of exactly 0', () => {
  const world = createPhysicsWorld()
  const falling = createCharacter(world, 0, 10, 0)
  run(world, falling, 3, { forward: true })
  assert.equal(isGrounded(falling), false)
  // Three ticks of gravity. The very first tick after a spawn only finds out
  // that there is no ground, so the fall itself starts one tick later.
  assert.ok(Math.abs(falling.velocity.y - 3 * GRAVITY.y * FIXED_DT) < 1e-9, `vy ${falling.velocity.y}`)
  assert.ok(falling.body.translation().y < 10, 'and it has started to fall')

  const standing = createCharacter(world, 5, restingY, 0)
  run(world, standing, 30, { forward: true })
  assert.equal(standing.velocity.y, 0)
  assert.equal(isGrounded(standing), true)
  world.free()
})

test('two worlds given the same inputs end bit-for-bit in the same place', () => {
  const a = standingPlayer()
  const b = standingPlayer()
  for (let t = 0; t < 90; t++) {
    const input = { ...createEmptyInput(t), forward: t < 60, right: t > 20 && t < 50, yaw: t * 0.05 }
    applyMovementInput(a.character, input); a.world.step()
    applyMovementInput(b.character, input); b.world.step()
  }
  assert.deepEqual(getCharacterState(a.character), getCharacterState(b.character))
  assert.notEqual(getCharacterState(a.character).x, 0, 'and they did move')
  a.world.free(); b.world.free()
})
