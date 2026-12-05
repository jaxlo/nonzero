// The shared physics world must put a resting player where the client draws
// the floor: body centre at HALF_HEIGHT + RADIUS (+ the controller's skin)
// above y = 0. Also covers the character's motion state and the level
// parameter of createPhysicsWorld (boxes, or a triangle mesh).
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import {
  initRapier, createPhysicsWorld, createCharacter, removeCharacter, getCharacterState, setCharacterState,
} from '../src/shared/physics.js'
import { applyMovementInput } from '../src/shared/movement.js'
import { createEmptyInput } from '../src/shared/input.js'
import { createLevel } from '../src/shared/level.js'
import { meshLevelFromBoxes } from './helpers/mesh-level.js'
import { PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT, CHARACTER_SKIN, TICK_RATE_HZ, FIXED_DT, GRAVITY } from '../src/shared/constants.js'

before(async () => { await initRapier() })

const idle = (character, ticks) => {
  for (let i = 0; i < ticks; i++) { applyMovementInput(character, createEmptyInput(i)); character.world.step() }
}

test('a dropped player comes to rest standing on y = 0', () => {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 0, 3, 0)
  idle(character, TICK_RATE_HZ * 3) // three simulated seconds
  const restingCentre = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN
  const y = character.body.translation().y
  assert.ok(Math.abs(y - restingCentre) < 1e-4, `expected centre at ${restingCentre}, got ${y}`)
  assert.equal(character.velocity.y, 0, 'vertical velocity is exactly 0 on the ground')
  world.free()
})

test('physics never rotates the player body (it is kinematic)', () => {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 0, 3, 0)
  character.body.applyTorqueImpulse({ x: 0, y: 5, z: 0 }, true)
  for (let i = 0; i < 30; i++) world.step()
  const q = character.body.rotation()
  assert.ok(Math.abs(q.x) < 1e-9 && Math.abs(q.y) < 1e-9 && Math.abs(q.z) < 1e-9 && Math.abs(q.w - 1) < 1e-9)
  world.free()
})

test('nothing but the movement code moves a character: stepping the world alone leaves it in mid-air', () => {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 1, 3, 2)
  for (let i = 0; i < 30; i++) world.step()
  assert.deepEqual(getCharacterState(character), { x: 1, y: 3, z: 2, vx: 0, vy: 0, vz: 0 })
  world.free()
})

test('setCharacterState teleports position and velocity, and the next move starts from there', () => {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 0, 3, 0)
  idle(character, TICK_RATE_HZ) // land, so the capsule rests on the floor
  setCharacterState(character, { x: 5, y: 3, z: -5, vx: 0, vy: -6, vz: 0 })
  assert.deepEqual(getCharacterState(character), { x: 5, y: 3, z: -5, vx: 0, vy: -6, vz: 0 })

  // One tick of falling from the new place. Had the collider stayed behind on
  // the floor, the controller would have found the floor in the way and the
  // character would not have moved at all.
  idle(character, 1)
  const vy = -6 + GRAVITY.y * FIXED_DT
  const s = getCharacterState(character)
  assert.equal(s.vy, vy)
  assert.ok(Math.abs(s.y - (3 + vy * FIXED_DT)) < 1e-5, `fell to y = ${s.y}`)
  assert.equal(s.x, 5)
  assert.equal(s.z, -5)
  world.free()
})

test('createPhysicsWorld builds the level it is given instead of the flat floor', () => {
  // One small box with its top at y = 2, nothing else.
  const world = createPhysicsWorld({ boxes: [{ halfExtents: [1, 0.5, 1], position: [0, 1.5, 0] }] })
  const onBox = createCharacter(world, 0, 4, 0)
  const besideBox = createCharacter(world, 5, 4, 0)
  idle(onBox, TICK_RATE_HZ * 2)
  idle(besideBox, TICK_RATE_HZ * 2)
  const standing = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN
  assert.ok(Math.abs(onBox.body.translation().y - (2 + standing)) < 1e-4, `on the box: y = ${onBox.body.translation().y}`)
  assert.ok(besideBox.body.translation().y < 0, 'there is no floor beside the box')
  world.free()
})

test('createPhysicsWorld builds a triangle-mesh level, as one collider', () => {
  // The same small box as above, as the mesh a baked level would be.
  const level = meshLevelFromBoxes([{ halfExtents: [1, 0.5, 1], position: [0, 1.5, 0] }, { halfExtents: [1, 0.5, 1], position: [8, 1.5, 0] }])
  const world = createPhysicsWorld(level)
  assert.equal(world.colliders.len(), 1)
  const onBox = createCharacter(world, 0, 4, 0)
  const besideBox = createCharacter(world, 5, 4, 0)
  idle(onBox, TICK_RATE_HZ * 2)
  idle(besideBox, TICK_RATE_HZ * 2)
  const standing = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN
  assert.ok(Math.abs(onBox.body.translation().y - (2 + standing)) < 1e-4, `on the box: y = ${onBox.body.translation().y}`)
  assert.ok(besideBox.body.translation().y < 0, 'there is no floor beside the box')
  world.free()
})

test('a mesh with untidy triangles still builds: no area, a duplicate, its mirror image, a fin on a shared edge', () => {
  // A mesher can leave any of these behind, and Rapier is asked to work out
  // which triangles are neighbours (FIX_INTERNAL_EDGES). When Rapier cannot
  // digest a mesh, createPhysicsWorld fails with a WebAssembly trap
  // ("unreachable") and the server does not start, so this is checked here
  // and not found out on the first run after a new bake.
  const floor = [-20, 0, -20, -20, 0, 20, 20, 0, 20, -20, 0, -20, 20, 0, 20, 20, 0, -20] // two triangles, top at y = 0
  const level = createLevel({
    name: 'untidy',
    mesh: {
      positions: new Float32Array([
        ...floor,
        -10, 0, -10, 0, 0, 0, 10, 0, 10, // three corners on one line: no area, but three different vertices
        ...floor.slice(0, 9),            // the first triangle a second time
        -20, 0, -20, 20, 0, 20, -20, 0, 20, // and once more, facing down
        -20, 0, -20, 20, 0, 20, 0, -5, 0,   // a third triangle on the floor's diagonal, hanging below it
      ]),
    },
  })
  assert.equal(level.indices.length / 3, 6, 'welding keeps all of them: none uses a vertex twice')
  const world = createPhysicsWorld(level)
  // Dropped onto the diagonal that all of the extra triangles share, then walked along it and across it.
  const character = createCharacter(world, 1, 3, 1)
  idle(character, TICK_RATE_HZ * 2)
  const standing = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN
  for (const yaw of [Math.PI / 4, -Math.PI / 2]) {
    for (let i = 0; i < TICK_RATE_HZ; i++) {
      applyMovementInput(character, { ...createEmptyInput(i), forward: true, yaw })
      world.step()
      assert.ok(Math.abs(character.body.translation().y - standing) < 1e-3, `walking at yaw ${yaw}: y = ${character.body.translation().y}`)
      assert.equal(character.velocity.y, 0, 'on the ground')
    }
  }
  world.free()
})

test('a level is one collider, however many boxes it has', () => {
  // Not an implementation detail: with several level colliders a crowded
  // server can disagree with a client. See the header of shared/physics.js.
  const boxes = [0, 1, 2, 3].map((i) => ({ halfExtents: [1, 0.5, 1], position: [i * 3, 0, 0] }))
  const world = createPhysicsWorld({ boxes })
  assert.equal(world.colliders.len(), 1)
  world.free()
})

test('removeCharacter takes the body, the collider and the controller out of the world', () => {
  const world = createPhysicsWorld()
  const statics = world.colliders.len()
  const character = createCharacter(world, 0, 3, 0)
  assert.equal(world.bodies.len(), 1)
  assert.equal(world.characterControllers.size, 1)
  removeCharacter(character)
  assert.equal(world.bodies.len(), 0)
  assert.equal(world.colliders.len(), statics)
  assert.equal(world.characterControllers.size, 0)
  world.free()
})
