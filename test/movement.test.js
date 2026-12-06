// Tests for the movement code (src/shared/movement.js) on the flat floor,
// against a real Rapier world: top speed, bounded acceleration, braking,
// gravity, the jump and determinism. Slopes, steps and ledges are in
// character.test.js, and so are jumps at walls.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, createCharacter, getCharacterState } from '../src/shared/physics.js'
import { applyMovementInput, isGrounded } from '../src/shared/movement.js'
import { createEmptyInput } from '../src/shared/input.js'
import { createInputQueue } from '../src/server/input-queue.js'
import {
  MOVEMENT_SPEED, MOVEMENT_ACCELERATION, FIXED_DT, TICK_RATE_HZ, GRAVITY, JUMP_SPEED, CLIMB_SPEED,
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

// The jump (design.md D23, JUMP_SPEED in shared/constants.js). "Grounded" is
// vy === 0, so no tick of a jump may have a vertical velocity of exactly 0.
// The velocity is a plain JS number (a double) and changes by exactly the
// operation movement.js performs, so this runs the same sums; the move
// vy * FIXED_DT goes to Rapier, which keeps positions as 32-bit floats, and
// that is what Math.fround reproduces for the discrete peak.
test('no tick of a jump has a vertical velocity of exactly 0, and the discrete peak is 0.6 m', () => {
  let vy = JUMP_SPEED
  let feet = 0
  let peak = 0
  let nearestToZero = Infinity
  for (let k = 1; k <= 3 * TICK_RATE_HZ; k++) {
    vy += GRAVITY.y * FIXED_DT // movement.js, step 4
    assert.notEqual(vy, 0, `vy is exactly 0 on tick ${k}`)
    assert.notEqual(Math.fround(vy), 0, `vy rounds to 0 in 32 bits on tick ${k}`)
    nearestToZero = Math.min(nearestToZero, Math.abs(vy))
    feet = Math.fround(feet + Math.fround(vy * FIXED_DT))
    peak = Math.max(peak, feet)
  }
  assert.ok(nearestToZero > 0.001, `the nearest tick to vy = 0 is ${nearestToZero} m/s`)
  assert.ok(Math.abs(peak - 0.6) < 0.002, `discrete peak ${peak}`)
  assert.ok(peak < 1.1 - 0.5 * (1 - Math.SQRT1_2) - 0.3, 'at least 0.3 m under the height from which a 1.1 m railing could be ridden up')
})

// A climber who steps off the side of a ladder while climbing (W with A or
// D) rises on at CLIMB_SPEED with gravity (shared/movement.js, "Ladders"),
// so the same must hold for it.
test('no tick after leaving a ladder while climbing has a vertical velocity of exactly 0', () => {
  let vy = CLIMB_SPEED
  let nearestToZero = Infinity
  for (let k = 1; k <= 3 * TICK_RATE_HZ; k++) {
    vy += GRAVITY.y * FIXED_DT
    assert.notEqual(Math.fround(vy), 0, `vy rounds to 0 in 32 bits on tick ${k}`)
    nearestToZero = Math.min(nearestToZero, Math.abs(vy))
  }
  assert.ok(nearestToZero > 0.01, `the nearest tick to vy = 0 is ${nearestToZero} m/s`)
})

test('a jump on the flat floor rises 0.6 m, lands after 20 ticks and stands still again', () => {
  const { world, character } = standingPlayer()
  const ground = character.body.translation().y
  let peak = ground
  let airborne = 0
  for (let t = 0; t < 2 * TICK_RATE_HZ; t++) {
    applyMovementInput(character, { ...createEmptyInput(t), jump: t === 0 })
    world.step()
    peak = Math.max(peak, character.body.translation().y)
    if (!isGrounded(character)) {
      airborne++
      assert.notEqual(character.velocity.y, 0)
    }
  }
  assert.ok(Math.abs(peak - ground - 0.6) < 0.002, `rose ${peak - ground} m`)
  // 20, not the 22 of the sums above: a falling player lands as soon as the
  // ground is within one skin below the capsule, a little before the feet
  // would have reached it.
  assert.equal(airborne, 20, 'ticks in the air')
  assert.equal(isGrounded(character), true)
  // To the sweep's precision (CHARACTER_SNAP_TOLERANCE): measured 0.01 mm.
  assert.ok(Math.abs(character.body.translation().y - ground) < 1e-3, 'landed at the height it took off from')
  // And standing still again is a fixed point.
  const rest = getCharacterState(character)
  run(world, character, 30, {})
  assert.deepEqual(getCharacterState(character), rest)
  world.free()
})

test('a jump in the air does nothing, and a held input cannot jump again on landing', () => {
  // The player drops from half a metre up. Space is pressed on the tick of
  // the landing, which is too early: the player is still in the air when the
  // tick starts. Then the packets stop and the server holds that input
  // (server/input-queue.js) for the next ticks, when the player stands.
  // Were the held copy to keep its jump, it would jump on the server and on
  // no client.
  const world = createPhysicsWorld()
  const dropFrom = restingY + 0.5
  // A dry run finds the tick that ends on the ground.
  const twin = createCharacter(world, 0, dropFrom, 0)
  let landing = 0
  while (true) {
    run(world, twin, 1, {})
    if (isGrounded(twin) && landing > 0) break
    landing++
  }
  const character = createCharacter(world, 3, dropFrom, 0)
  const queue = createInputQueue({ bufferTarget: 1 })
  let highest = -Infinity
  for (let t = 0; t < TICK_RATE_HZ; t++) {
    if (t <= landing) queue.push({ ...createEmptyInput(t), jump: t === landing })
    const input = queue.next()
    applyMovementInput(character, input)
    world.step()
    if (t === landing) assert.equal(isGrounded(character), true, 'the jump input was the landing tick')
    if (t > landing) highest = Math.max(highest, character.body.translation().y)
  }
  assert.ok(queue.stats.held > 0, 'the server held the jump input')
  assert.ok(highest < restingY + 0.01, `the player rose to ${highest}`)
  assert.equal(isGrounded(character), true)
  world.free()
})
