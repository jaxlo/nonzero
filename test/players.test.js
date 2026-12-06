// Where the server puts a new player (src/server/players.js): at one of the
// level's spawn points when it has any, and by the old flat-floor rule when
// it has none.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, getCharacterState, FLAT_FLOOR } from '../src/shared/physics.js'
import { applyPlayerInput, settleAfterStep } from '../src/shared/rules.js'
import { createEmptyInput } from '../src/shared/input.js'
import { isGrounded } from '../src/shared/movement.js'
import { createPlayersRegistry } from '../src/server/players.js'
import { SKIN_TONES, SPAWN_HEIGHT, SPAWN_SPREAD, TICK_RATE_HZ } from '../src/shared/constants.js'
import { STANDING } from './helpers/level.js'
import { meshLevelFromBoxes } from './helpers/mesh-level.js'

before(async () => { await initRapier() })

const fakeSocket = { readyState: 1, send() {} }
/** A random source that returns the given numbers in turn. */
const draws = (...values) => { let i = 0; return () => values[i++ % values.length] }

test('a player spawns standing on the ground at one of the level spawn points, and is at rest from the first tick', () => {
  // A floor whose top is at y = 0 and a platform whose top is at y = 3.
  const level = meshLevelFromBoxes(
    [...FLAT_FLOOR.boxes, { halfExtents: [2, 0.5, 2], position: [10, 2.5, 10] }],
    { spawns: [{ x: -5, y: 0, z: 2, yaw: 0 }, { x: 10, y: 3, z: 10, yaw: 1 }] }
  )
  const world = createPhysicsWorld(level)
  // Per player the registry draws a color, then a spawn point, then a skin tone.
  const players = createPlayersRegistry(world, { log: () => {}, random: draws(0.3, 0.0, 0.5, 0.3, 0.99, 0.5), spawns: level.spawns })
  const onFloor = players.add(fakeSocket)
  const onPlatform = players.add(fakeSocket)
  // The spawn point's yaw travels with it: the welcome message carries it.
  assert.deepEqual(onFloor.spawn, { x: -5, y: STANDING, z: 2, yaw: 0 })
  assert.deepEqual(onPlatform.spawn, { x: 10, y: 3 + STANDING, z: 10, yaw: 1 })

  for (const p of [onFloor, onPlatform]) {
    // Rapier keeps positions as 32-bit floats, so the body is at the spawn
    // point rounded to one (1.02 becomes 1.0199999809...).
    const atSpawn = { x: Math.fround(p.spawn.x), y: Math.fround(p.spawn.y), z: Math.fround(p.spawn.z), vx: 0, vy: 0, vz: 0 }
    assert.deepEqual(getCharacterState(p.character), atSpawn)
    // Standing means: grounded, and not one bit changes while idle. A spawn
    // that left the player a hair above or inside the ground would show here.
    for (let t = 0; t < TICK_RATE_HZ; t++) {
      applyPlayerInput(p.character, createEmptyInput(t), p.spawn)
      world.step()
      settleAfterStep(p.character, p.spawn)
      assert.deepEqual(getCharacterState(p.character), atSpawn, `idle tick ${t}`)
    }
    assert.ok(isGrounded(p.character))
  }
  world.free()
})

test('without spawn points a player appears above the floor, at random near the origin', () => {
  const world = createPhysicsWorld()
  const players = createPlayersRegistry(world, { log: () => {}, random: draws(0.3, 0.0, 0.75) })
  const p = players.add(fakeSocket)
  assert.deepEqual(p.spawn, { x: -SPAWN_SPREAD, y: SPAWN_HEIGHT, z: SPAWN_SPREAD / 2, yaw: 0 })
  world.free()
})

test('each player gets a skin tone from SKIN_TONES, drawn after the spawn point; two may share one', () => {
  const world = createPhysicsWorld()
  const players = createPlayersRegistry(world, { log: () => {}, random: draws(0.3, 0.0, 0.75, 0.999, 0.6, 0.0, 0.75, 0.999) })
  const a = players.add(fakeSocket)
  const b = players.add(fakeSocket)
  assert.equal(a.skin, SKIN_TONES.at(-1))
  assert.equal(b.skin, SKIN_TONES.at(-1))
  assert.notEqual(a.color, b.color)
  world.free()
})

test('a spawn point someone stands on is not given to the next player while another is free', () => {
  const world = createPhysicsWorld(FLAT_FLOOR)
  const spawns = [{ x: 0, y: 0, z: 0, yaw: 0 }, { x: 4, y: 0, z: 0, yaw: 0 }]
  // Every draw is 0, which picks the first point of whatever is on offer.
  const players = createPlayersRegistry(world, { log: () => {}, random: () => 0, spawns })
  const xs = [players.add(fakeSocket), players.add(fakeSocket), players.add(fakeSocket)].map((p) => p.spawn.x)
  assert.deepEqual(xs, [0, 4, 0], 'the second goes to the free point; with none free, any')
  world.free()
})
