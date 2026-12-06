// Camera collision (src/client/camera.js) against real Rapier worlds: the
// camera stays where it wants to be in the open, is pulled in front of a wall
// at once, eases back out, and, most important, asking where the camera may
// go never changes the simulation.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import RAPIER from '@dimforge/rapier3d-compat'
import { initRapier, createPhysicsWorld, createCharacter, getCharacterState, FLAT_FLOOR } from '../src/shared/physics.js'
import { applyPlayerInput, settleAfterStep } from '../src/shared/rules.js'
import { createEmptyInput } from '../src/shared/input.js'
import { createFeatures } from '../src/client/features.js'
import { createCameraBoom, registerCamera, CAMERA_RADIUS, CAMERA_DISTANCE, CAMERA_HEIGHT } from '../src/client/camera.js'
import { TICK_RATE_HZ, PLAYER_CAPSULE_HALF_HEIGHT } from '../src/shared/constants.js'
import { TEST_LEVEL, STANDING, box } from './helpers/level.js'
import { meshLevelFromBoxes } from './helpers/mesh-level.js'

before(async () => { await initRapier() })

// The flat floor with a wall across it: 4 m high, 1 m thick, its near face at
// z = -3 and so 3 m behind a player who stands at the origin facing +Z.
const WALL_FACE_Z = -3
const WALLED = meshLevelFromBoxes([
  ...FLAT_FLOOR.boxes,
  box({ x: 0, top: 4, z: WALL_FACE_Z - 0.5, halfWidth: 10, halfHeight: 2, halfDepth: 0.5 }),
])

const PLAYER = { x: 0, y: STANDING, z: 0 }
const HEAD = { x: 0, y: STANDING + PLAYER_CAPSULE_HALF_HEIGHT, z: 0 }
// Where client/loop.js wants the camera for a player facing +Z: 8 m behind, 3 m above.
const behind = (player) => ({ x: player.x, y: player.y + 3, z: player.z - 8 })
const FRAME = 1 / 60
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

test('in the open the camera is exactly where it wants to be', () => {
  const world = createPhysicsWorld()
  const boom = createCameraBoom(world)
  assert.deepEqual(boom.place(PLAYER, behind(PLAYER), FRAME), behind(PLAYER))
  // Also when the wanted place is under the floor's level but nothing is there: beyond the floor's edge.
  const atEdge = { x: 0, y: STANDING, z: -19 }
  assert.deepEqual(boom.place(atEdge, { x: 0, y: -1, z: -27 }, FRAME), { x: 0, y: -1, z: -27 })
  // A boom of no length at all (it cannot happen in the game) is not an error.
  assert.deepEqual(boom.place(PLAYER, HEAD, FRAME), HEAD)
  world.free()
})

test('a capsule is never in the way: not the player\'s own, which the boom starts inside of, nor another one on the boom', () => {
  // The worlds of the tests above hold only the level. The game's world also
  // holds the player's own character, and the sweep starts in the middle of
  // its head: if the query saw that capsule, the camera would sit inside the
  // player on every frame. The second character floats halfway along the
  // boom, where a later feature might put something that is not the level.
  const world = createPhysicsWorld()
  createCharacter(world, PLAYER.x, PLAYER.y, PLAYER.z)
  const wanted = behind(PLAYER)
  createCharacter(world, (HEAD.x + wanted.x) / 2, (HEAD.y + wanted.y) / 2, (HEAD.z + wanted.z) / 2)
  world.step() // a query sees a new collider from the next step on
  // The capsules really are where a query without the filter would hit them.
  const ball = new RAPIER.Ball(CAMERA_RADIUS)
  const boomVector = { x: wanted.x - HEAD.x, y: wanted.y - HEAD.y, z: wanted.z - HEAD.z }
  assert.equal(world.castShape(HEAD, { x: 0, y: 0, z: 0, w: 1 }, boomVector, ball, 0, 1, true).time_of_impact, 0)

  const boom = createCameraBoom(world)
  assert.deepEqual(boom.place(PLAYER, wanted, FRAME), wanted)
  world.free()
})

test('a wall behind the player pulls the camera in front of it at once, along the line from the head', () => {
  const world = createPhysicsWorld(WALLED)
  const boom = createCameraBoom(world)
  const wanted = behind(PLAYER) // z = -8: beyond the wall, which spans z = -4 to -3
  const placed = boom.place(PLAYER, wanted, FRAME)

  // The ball touches the wall: its centre is one radius in front of the face.
  assert.ok(Math.abs(placed.z - (WALL_FACE_Z + CAMERA_RADIUS)) < 1e-3, `camera at z = ${placed.z}`)
  // On the boom: the same direction from the head as the wanted place.
  const along = distance(placed, HEAD) / distance(wanted, HEAD)
  assert.ok(along > 0 && along < 1)
  for (const axis of ['x', 'y', 'z']) {
    assert.ok(Math.abs(placed[axis] - (HEAD[axis] + (wanted[axis] - HEAD[axis]) * along)) < 1e-6, `${axis} is off the boom`)
  }
  // And nothing of the level is within the near plane's reach of the camera.
  const nearPlane = new RAPIER.Ball(CAMERA_RADIUS - 0.01)
  assert.equal(world.intersectionWithShape(placed, { x: 0, y: 0, z: 0, w: 1 }, nearPlane, RAPIER.QueryFilterFlags.ONLY_FIXED), null)
  world.free()
})

test('the camera goes in immediately and comes back out gradually, never past the wanted place', () => {
  const world = createPhysicsWorld(WALLED)
  const boom = createCameraBoom(world)
  const pulledIn = distance(boom.place(PLAYER, behind(PLAYER), FRAME), HEAD)

  // The player is now 12 m further from the wall (as after a respawn): the way is clear.
  const away = { x: 0, y: STANDING, z: 12 }
  const head = { x: 0, y: away.y + PLAYER_CAPSULE_HALF_HEIGHT, z: 12 }
  const full = distance(behind(away), head)
  let previous = pulledIn
  const lengths = []
  for (let frame = 0; frame < 120; frame++) {
    const length = distance(boom.place(away, behind(away), FRAME), head)
    assert.ok(length > previous && length <= full, `frame ${frame}: ${previous} -> ${length} (full ${full})`)
    lengths.push(length)
    previous = length
  }
  assert.ok(lengths[0] - pulledIn < 0.6, `first frame moved out by ${lengths[0] - pulledIn} m: that is a jump`)
  assert.ok(full - lengths[29] < 0.5, `after half a second still ${full - lengths[29]} m short`)
  assert.ok(full - lengths[119] < 0.001, 'after two seconds it has arrived')

  // Back to the wall: in at once, in a single frame.
  assert.ok(Math.abs(distance(boom.place(PLAYER, behind(PLAYER), FRAME), HEAD) - pulledIn) < 1e-9)
  world.free()
})

test('in a 3.5 m alley the camera is never inside a wall, whichever way the player looks', () => {
  // Two blocks 6 m high with a 3.5 m gap between them along z; the player
  // stands in the middle of it and turns a full circle.
  const world = createPhysicsWorld(meshLevelFromBoxes([
    ...FLAT_FLOOR.boxes,
    box({ x: -1.75 - 3, top: 6, z: 0, halfWidth: 3, halfHeight: 3, halfDepth: 10 }),
    box({ x: 1.75 + 3, top: 6, z: 0, halfWidth: 3, halfHeight: 3, halfDepth: 10 }),
  ]))
  const boom = createCameraBoom(world)
  const nearPlane = new RAPIER.Ball(CAMERA_RADIUS - 0.01)
  let pulledIn = 0
  for (let step = 0; step < 360; step++) {
    const yaw = (step / 360) * 2 * Math.PI
    const wanted = { x: -Math.sin(yaw) * 8, y: STANDING + 3, z: -Math.cos(yaw) * 8 }
    const placed = boom.place(PLAYER, wanted, FRAME)
    assert.ok(Math.abs(placed.x) <= 1.75 - CAMERA_RADIUS + 1e-3, `yaw ${step}: camera at x = ${placed.x}, in or through a wall`)
    assert.equal(world.intersectionWithShape(placed, { x: 0, y: 0, z: 0, w: 1 }, nearPlane, RAPIER.QueryFilterFlags.ONLY_FIXED), null, `yaw ${step}`)
    if (distance(placed, wanted) > 0.01) pulledIn++
  }
  assert.ok(pulledIn > 200, `the walls were in the way for most of the circle (${pulledIn} of 360 directions)`)
  world.free()
})

test('the cameraCollision feature switches the pull-in off and on', () => {
  const world = createPhysicsWorld(WALLED)
  const cameraBoom = createCameraBoom(world)
  const features = createFeatures('')
  registerCamera({ features, cameraBoom })
  assert.equal(features.get('cameraCollision'), true)
  assert.ok(cameraBoom.place(PLAYER, behind(PLAYER), FRAME).z > WALL_FACE_Z)

  features.set('cameraCollision', false)
  assert.deepEqual(cameraBoom.place(PLAYER, behind(PLAYER), FRAME), behind(PLAYER), 'off: through the wall')
  features.set('cameraCollision', true)
  assert.ok(cameraBoom.place(PLAYER, behind(PLAYER), FRAME).z > WALL_FACE_Z, 'on again: in front of it, at once')
  world.free()
})

test('the cameraDistance feature brings the camera closer at the same angle', () => {
  const world = createPhysicsWorld(WALLED)
  const cameraBoom = createCameraBoom(world)
  const features = createFeatures('')
  registerCamera({ features, cameraBoom })
  assert.equal(features.get('cameraDistance'), CAMERA_DISTANCE, 'the old fixed distance is the default')
  assert.deepEqual(cameraBoom.offset(), { back: CAMERA_DISTANCE, up: CAMERA_HEIGHT })

  features.set('cameraDistance', 4)
  const { back, up } = cameraBoom.offset()
  assert.equal(back, 4)
  assert.equal(up / back, CAMERA_HEIGHT / CAMERA_DISTANCE, 'same angle down at the player')
  world.free()
})

test('camera queries between ticks do not change one bit of the simulation', () => {
  // Two clients on the test level as a mesh, fed the same wandering inputs.
  // One has a camera that is swept around after every tick (several times,
  // from the player, in changing directions, often into walls and ramps), the
  // other has none. If a query left anything behind in the world, the two
  // would part ways somewhere in these 30 seconds of ramps, kerbs and walls.
  const level = meshLevelFromBoxes(TEST_LEVEL.boxes, { topCells: 4 })
  const withCamera = createCharacter(createPhysicsWorld(level), 0, 2, 0)
  const without = createCharacter(createPhysicsWorld(level), 0, 2, 0)
  const boom = createCameraBoom(withCamera.world)
  const spawn = { x: 0, y: 2, z: 0 }
  let seed = 4242
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }

  let keys = {}
  let pulledIn = 0
  for (let t = 0; t < 30 * TICK_RATE_HZ; t++) {
    if (t % 15 === 0) keys = { forward: random() < 0.8, left: random() < 0.25, right: random() < 0.25, yaw: random() * 2 * Math.PI }
    const input = { ...createEmptyInput(t), ...keys, reset: random() < 0.003 }
    for (const c of [withCamera, without]) {
      applyPlayerInput(c, input, spawn)
      c.world.step()
      settleAfterStep(c, spawn)
    }
    const p = withCamera.body.translation()
    for (let frame = 0; frame < 3; frame++) { // a 90 Hz display draws three frames per tick
      const yaw = random() * 2 * Math.PI
      const wanted = { x: p.x - Math.sin(yaw) * 8, y: p.y + 3 - random() * 4, z: p.z - Math.cos(yaw) * 8 }
      if (distance(boom.place(p, wanted, FRAME / 1.5), wanted) > 0.01) pulledIn++
    }
    assert.deepEqual(getCharacterState(withCamera), getCharacterState(without), `tick ${t}`)
  }
  assert.ok(pulledIn > 100, `the camera really did hit the level (${pulledIn} times)`)
  withCamera.world.free(); without.world.free()
})
