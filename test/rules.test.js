// The shared gameplay rules: R respawns, and falling off the world respawns.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, createCharacter, getCharacterState } from '../src/shared/physics.js'
import { applyPlayerInput, settleAfterStep, hasFallenOut } from '../src/shared/rules.js'
import { createEmptyInput } from '../src/shared/input.js'
import { FALL_RESET_Y, SPAWN_HEIGHT, MOVEMENT_SPEED } from '../src/shared/constants.js'

before(async () => { await initRapier() })

const spawn = { x: 3, y: SPAWN_HEIGHT, z: -2 }
const input = (overrides) => ({ ...createEmptyInput(0), ...overrides })

test('a reset input puts the character at the spawn point with zero velocity, then applies movement from there', () => {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 15, 1, 15)
  character.velocity = { x: 7, y: 0, z: 7 }
  applyPlayerInput(character, input({ reset: true, forward: true, yaw: 0 }), spawn)
  const t = character.body.translation()
  assert.deepEqual({ x: t.x, y: t.y, z: t.z }, spawn, 'teleported before moving')
  const v = character.velocity
  assert.equal(v.x, 0, 'old velocity discarded')
  assert.ok(v.z > 0 && v.z <= MOVEMENT_SPEED, 'this tick\'s movement still applies, from the spawn')
  // The movement that was just decided starts at the spawn point, not at (15, 1, 15).
  world.step()
  const moved = character.body.translation()
  assert.equal(moved.x, spawn.x)
  assert.ok(moved.z > spawn.z && moved.z < spawn.z + MOVEMENT_SPEED / 30, `one tick forward from the spawn, got z = ${moved.z}`)
  world.free()
})

test('without a reset the input only moves the character', () => {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 15, 1, 15)
  applyPlayerInput(character, input({ reset: false }), spawn)
  world.step()
  assert.equal(character.body.translation().x, 15)
  assert.equal(character.body.translation().z, 15)
  world.free()
})

test('a character that falls below FALL_RESET_Y is respawned after the step; one above is not', () => {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 30, FALL_RESET_Y - 1, 30) // beyond the floor's edge, below the limit
  character.velocity = { x: 0, y: -30, z: 0 }
  assert.equal(hasFallenOut(character), true)
  assert.equal(settleAfterStep(character, spawn), true)
  assert.deepEqual(getCharacterState(character), { ...spawn, vx: 0, vy: 0, vz: 0 })

  const fine = createCharacter(world, 30, FALL_RESET_Y + 1, 30)
  assert.equal(settleAfterStep(fine, spawn), false)
  assert.equal(fine.body.translation().x, 30)
  world.free()
})

test('walking off the floor eventually respawns the player at the spawn point', () => {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 0, 1.02, 0)
  let respawned = false
  for (let tick = 0; tick < 30 * 20 && !respawned; tick++) {
    applyPlayerInput(character, input({ forward: true, yaw: 0, seq: tick }), spawn)
    world.step()
    respawned = settleAfterStep(character, spawn)
  }
  assert.equal(respawned, true, 'fell off the 20-unit floor and was reset within 20 s')
  assert.equal(character.body.translation().x, spawn.x)
  assert.equal(character.body.translation().z, spawn.z)
  world.free()
})
