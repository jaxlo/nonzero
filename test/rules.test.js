// The shared gameplay rules: R respawns, and falling off the world respawns.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, createPlayerBody } from '../src/shared/physics.js'
import { applyPlayerInput, settleAfterStep, hasFallenOut } from '../src/shared/rules.js'
import { createEmptyInput } from '../src/shared/input.js'
import { FALL_RESET_Y, SPAWN_HEIGHT, MOVEMENT_SPEED } from '../src/shared/constants.js'

before(async () => { await initRapier() })

const spawn = { x: 3, y: SPAWN_HEIGHT, z: -2 }
const input = (overrides) => ({ ...createEmptyInput(0), ...overrides })

test('a reset input puts the body at the spawn point with zero velocity, then applies movement from there', () => {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 15, 1, 15)
  body.setLinvel({ x: 7, y: 0, z: 7 }, true)
  applyPlayerInput(body, input({ reset: true, forward: true, yaw: 0 }), spawn)
  const t = body.translation()
  assert.deepEqual({ x: t.x, y: t.y, z: t.z }, spawn, 'teleported before moving')
  const v = body.linvel()
  assert.equal(v.x, 0, 'old velocity discarded')
  assert.ok(v.z > 0 && v.z <= MOVEMENT_SPEED, 'this tick\'s movement still applies, from the spawn')
  world.free()
})

test('without a reset the input only moves the body', () => {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 15, 1, 15)
  applyPlayerInput(body, input({ reset: false }), spawn)
  assert.equal(body.translation().x, 15)
  world.free()
})

test('a body that falls below FALL_RESET_Y is respawned after the step; one above is not', () => {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 30, FALL_RESET_Y - 1, 30) // beyond the floor's edge, below the limit
  body.setLinvel({ x: 0, y: -30, z: 0 }, true)
  assert.equal(hasFallenOut(body), true)
  assert.equal(settleAfterStep(body, spawn), true)
  const t = body.translation()
  assert.deepEqual({ x: t.x, y: t.y, z: t.z }, spawn)
  const v = body.linvel()
  assert.deepEqual({ x: v.x, y: v.y, z: v.z }, { x: 0, y: 0, z: 0 })

  const fine = createPlayerBody(world, 30, FALL_RESET_Y + 1, 30)
  assert.equal(settleAfterStep(fine, spawn), false)
  assert.equal(fine.translation().x, 30)
  world.free()
})

test('walking off the floor eventually respawns the player at the spawn point', () => {
  const world = createPhysicsWorld()
  const body = createPlayerBody(world, 0, 1, 0)
  let respawned = false
  for (let tick = 0; tick < 30 * 20 && !respawned; tick++) {
    applyPlayerInput(body, input({ forward: true, yaw: 0, seq: tick }), spawn)
    world.step()
    respawned = settleAfterStep(body, spawn)
  }
  assert.equal(respawned, true, 'fell off the 20-unit floor and was reset within 20 s')
  assert.equal(body.translation().x, spawn.x)
  assert.equal(body.translation().z, spawn.z)
  world.free()
})
