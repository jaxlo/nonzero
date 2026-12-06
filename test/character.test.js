// The character controller on a synthetic level (test/helpers/level.js):
// ramps, a slope that is too steep, a kerb, a wall, ledges, and the property
// everything else rests on: a client that has only its own character predicts
// bit for bit what a server full of other players computes. Every test runs
// on the level as boxes and again on the same geometry as a triangle mesh,
// plain and finely cut (test/helpers/mesh-level.js); the tests after that
// loop are about tessellation alone, and about ground that is not boxes.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import RAPIER from '@dimforge/rapier3d-compat'
import {
  initRapier, createPhysicsWorld, createCharacter, removeCharacter, getCharacterState, setCharacterState, FLAT_FLOOR,
} from '../src/shared/physics.js'
import { isGrounded } from '../src/shared/movement.js'
import { applyPlayerInput, settleAfterStep } from '../src/shared/rules.js'
import { createEmptyInput } from '../src/shared/input.js'
import { createPredictor } from '../src/client/prediction.js'
import { TICK_RATE_HZ, FIXED_DT, GRAVITY, CHARACTER_STEP_HEIGHT, MOVEMENT_SPEED, CLIMB_SPEED } from '../src/shared/constants.js'
import {
  TEST_LEVEL, STANDING, OBSTACLE_Z, RAMP_X, STEEP_X, KERB_X, WALL_X, TOWER_X, TOWER_HEIGHT, TOWER_DEPTH, TOWER_LADDER,
  PLATFORM_HEIGHT, PLATFORM_Z, PLATFORM_DEPTH, KERB_HEIGHT, WALL_HEIGHT,
} from './helpers/level.js'
import { createLevel, ladderAt } from '../src/shared/level.js'
import { meshLevelFromBoxes } from './helpers/mesh-level.js'

before(async () => { await initRapier() })

const SPAWN = { x: 0, y: 2, z: 0 }
const FORWARD = { forward: true } // yaw 0 faces +Z, toward every obstacle
const BACKWARD = { backward: true }
const IDLE = {}

/** One full tick, exactly as both sides run it. */
function tick(character, keys, seq = 0) {
  applyPlayerInput(character, { ...createEmptyInput(seq), ...keys }, SPAWN)
  character.world.step()
  settleAfterStep(character, SPAWN)
}

/** Run `seconds` of one input; returns how many of those ticks ended in the air. */
function run(character, keys, seconds) {
  let airborne = 0
  for (let t = 0; t < Math.round(seconds * TICK_RATE_HZ); t++) {
    tick(character, keys, t)
    if (!isGrounded(character)) airborne++
  }
  return airborne
}

const position = (character) => character.body.translation()

/**
 * A standing player with no input must not change by a single bit, tick
 * after tick. Checked every tick on purpose: a height that cycles through
 * two or three values (which the ground sweep used to cause) also looks
 * unchanged when it is only compared after a round number of ticks.
 */
function assertAtRest(character, where) {
  const resting = getCharacterState(character)
  for (let t = 0; t < 10 * TICK_RATE_HZ; t++) {
    tick(character, IDLE, t)
    assert.deepEqual(getCharacterState(character), resting, `${where}: changed on idle tick ${t}`)
  }
  assert.ok(isGrounded(character), `${where}: not standing`)
}
const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: expected ${expected} +/- ${tolerance}, got ${actual}`)

// Every test in this loop runs three times: on the level as a compound of
// boxes, on the same geometry as a triangle mesh, which is the form a baked
// level has (shared/level.js), and on that mesh with every top face cut into
// 8 x 8 pieces (the ramps become 0.5 m by 1 m rectangles, the floor 5 m
// squares), because a baked mesh is not two triangles per face. Nothing is
// relaxed for the meshes: the assertions are the same lines of code.
// TIGHT is the same level with the tower's ladder 0.07 m in front of its
// face instead of 0.2 m: the rungs of the Sump's rain tank stand that close
// to its collision box.
const TIGHT_LADDERS = [{ ...TOWER_LADDER, at: [TOWER_X, 0, OBSTACLE_Z - 0.07] }]
const VARIANTS = [
  { on: 'boxes', LEVEL: TEST_LEVEL, FLOOR: FLAT_FLOOR, TIGHT: { ...TEST_LEVEL, ladders: TIGHT_LADDERS } },
  { on: 'mesh', LEVEL: meshLevelFromBoxes(TEST_LEVEL.boxes, { ladders: TEST_LEVEL.ladders }), FLOOR: meshLevelFromBoxes(FLAT_FLOOR.boxes), TIGHT: meshLevelFromBoxes(TEST_LEVEL.boxes, { ladders: TIGHT_LADDERS }) },
  { on: 'fine mesh', LEVEL: meshLevelFromBoxes(TEST_LEVEL.boxes, { topCells: 8, ladders: TEST_LEVEL.ladders }), FLOOR: meshLevelFromBoxes(FLAT_FLOOR.boxes, { topCells: 8 }), TIGHT: meshLevelFromBoxes(TEST_LEVEL.boxes, { topCells: 8, ladders: TIGHT_LADDERS }) },
]

for (const { on, LEVEL, FLOOR, TIGHT } of VARIANTS) {
  /** A character standing on the floor at z = 0 in the lane at `x`. */
  function standingIn(x) {
    const world = createPhysicsWorld(LEVEL)
    return createCharacter(world, x, STANDING, 0)
  }

  test(`${on}: walks up a 30 degree ramp, and stands still on it when the keys are released`, () => {
    const c = standingIn(RAMP_X)
    run(c, FORWARD, 0.9) // 0.4 s to the foot of the ramp, then up it
    run(c, IDLE, 0.5)    // brake
    const stopped = getCharacterState(c)
    assert.ok(stopped.z > OBSTACLE_Z + 1 && stopped.z < PLATFORM_Z, `stopped on the ramp, z = ${stopped.z}`)
    // On a 30 degree slope the height gained is tan(30) times the distance in.
    // The capsule's centre sits a little further out than on flat ground, hence the tolerance.
    near(stopped.y - STANDING, (stopped.z - OBSTACLE_Z) * Math.tan(Math.PI / 6), 0.1, 'height on the ramp')

    assertAtRest(c, 'on the ramp')
    c.world.free()
  })

  test(`${on}: a jump while walking up the 30 degree ramp keeps the player moving`, () => {
    // A rising capsule pressed against the slope is lifted by it as well as
    // by the jump; that is climbing, not riding an edge (shared/movement.js,
    // "Jumping"), and must not stop the player in mid-air.
    const distances = [false, true].map((jump) => {
      const c = standingIn(RAMP_X)
      run(c, FORWARD, 0.9) // onto the ramp, at full speed
      const z0 = position(c).z
      for (let t = 0; t < 20; t++) tick(c, { ...FORWARD, jump: jump && t === 0 }, t)
      const z = position(c).z - z0
      c.world.free()
      return z
    })
    // 20 ticks at full speed on the slope: 4.3 m measured walking. Before the
    // rule above, the jump stalled the player for 7 ticks and lost 2.3 m.
    assert.ok(distances[1] > 0.95 * distances[0], `walked ${distances[0]} m, jumped ${distances[1]} m`)
  })

  test(`${on}: a player at rest is a fixed point: on the floor after a diagonal walk, and on top of the kerb`, () => {
    const onFloor = createCharacter(createPhysicsWorld(FLOOR), 0, STANDING, 0) // the game's flat floor
    run(onFloor, { forward: true, yaw: 0.7 }, 1.5)
    run(onFloor, IDLE, 1)
    assertAtRest(onFloor, 'on the floor')
    onFloor.world.free()

    const onKerb = standingIn(KERB_X)
    run(onKerb, FORWARD, 1)
    run(onKerb, IDLE, 1)
    near(position(onKerb).y, KERB_HEIGHT + STANDING, 1e-3, 'standing on the kerb')
    assertAtRest(onKerb, 'on the kerb')
    onKerb.world.free()
  })

  test(`${on}: cannot climb a 60 degree slope`, () => {
    const c = standingIn(STEEP_X)
    const airborne = run(c, FORWARD, 5)
    const p = position(c)
    assert.ok(p.z < OBSTACLE_Z, `stopped at the foot of the slope, z = ${p.z}`)
    near(p.y, STANDING, 0.01, 'still at floor height')
    assert.equal(airborne, 0)
    c.world.free()
  })

  test(`${on}: steps up a 0.3 m kerb and back down without leaving the ground`, () => {
    assert.ok(KERB_HEIGHT < CHARACTER_STEP_HEIGHT)
    const c = standingIn(KERB_X)
    let airborne = run(c, FORWARD, 1)
    const onTop = position(c)
    assert.ok(onTop.z > OBSTACLE_Z + 1, `walked onto the kerb, z = ${onTop.z}`)
    near(onTop.y, KERB_HEIGHT + STANDING, 1e-3, 'standing on the kerb')
    // The kerb cost almost nothing: one second from rest covers 9.17 m on flat ground.
    assert.ok(onTop.z > 9, `the kerb held the player up: only reached z = ${onTop.z}`)

    airborne += run(c, BACKWARD, 1.5)
    near(position(c).y, STANDING, 1e-3, 'back on the floor')
    assert.equal(airborne, 0, 'a 0.3 m drop is within the snap distance')
    c.world.free()
  })

  test(`${on}: does not step onto a 1 m wall`, () => {
    assert.ok(WALL_HEIGHT > CHARACTER_STEP_HEIGHT)
    const c = standingIn(WALL_X)
    run(c, FORWARD, 3)
    const p = position(c)
    assert.ok(p.z < OBSTACLE_Z, `stopped in front of the wall, z = ${p.z}`)
    near(p.y, STANDING, 1e-3, 'still at floor height')
    c.world.free()
  })

  test(`${on}: cannot push through a ramp from underneath, where its underside comes down to the floor`, () => {
    const world = createPhysicsWorld(LEVEL)
    // Under the 30 degree ramp at z = 9 the underside is 2.66 m up: room to
    // stand. Toward the foot of the ramp (-Z) it comes down to the floor, and
    // it reaches the top of a standing capsule just below z = 8.
    const c = createCharacter(world, RAMP_X, STANDING, 9)
    const overlapsLevel = () =>
      world.intersectionWithShape(position(c), c.body.rotation(), c.collider.shape, RAPIER.QueryFilterFlags.ONLY_FIXED) !== null
    for (let t = 0; t < 4 * TICK_RATE_HZ; t++) {
      tick(c, { forward: true, yaw: Math.PI }, t)
      assert.ok(!overlapsLevel(), `tick ${t}: the capsule is inside the level at z = ${position(c).z}`)
      assert.ok(position(c).z > 8, `tick ${t}: pushed into the wedge, z = ${position(c).z}`)
      assert.ok(isGrounded(c), `tick ${t}: left the ground`)
    }
    // Being wedged is not being stuck: the way back out is free.
    run(c, FORWARD, 1)
    assert.ok(position(c).z > 14, `walked back out, z = ${position(c).z}`)
    near(position(c).y, STANDING, 1e-3, 'at floor height again')
    world.free()
  })

  test(`${on}: a capsule that overlaps the side of the floor is not standing on it`, () => {
    const world = createPhysicsWorld(FLOOR) // the flat floor: 0.2 m thick, its +Z edge at z = 20
    const c = createCharacter(world, 0, STANDING, 0)
    // Falling beside the edge, 12 cm closer to it than the capsule's radius.
    // Rapier's controller put a player there in one tick of a random walk; a
    // downward sweep from inside the level reports a hit at distance 0, whose
    // normal points sideways.
    setCharacterState(c, { x: 0, y: -0.337, z: 20.38, vx: 0, vy: -4.578, vz: 0 })
    for (let t = 0; t < TICK_RATE_HZ; t++) {
      tick(c, { forward: true, yaw: Math.PI }, t) // pressing toward the floor
      assert.ok(!isGrounded(c), `tick ${t}: standing on the side of the floor at y = ${position(c).y}`)
    }
    assert.ok(position(c).y < -3, `kept falling, y = ${position(c).y}`)
    world.free()
  })

  test(`${on}: stays grounded over the top of a ramp, in both directions`, () => {
    const c = standingIn(RAMP_X)
    // Up the ramp at full speed and onto the platform: the upward motion must
    // not carry the player off the ground at the crest.
    let airborne = run(c, FORWARD, 1.6)
    let p = position(c)
    assert.ok(p.z > PLATFORM_Z + 1 && p.z < PLATFORM_Z + PLATFORM_DEPTH, `on the platform, z = ${p.z}`)
    near(p.y, PLATFORM_HEIGHT + STANDING, 1e-3, 'standing on the platform')
    assert.equal(airborne, 0, 'left the ground on the way up')

    // Back over the edge and down: the ramp falls away 0.19 m per tick, far
    // faster than gravity alone would bring the player down.
    airborne = run(c, IDLE, 0.5)
    airborne += run(c, BACKWARD, 2)
    p = position(c)
    assert.ok(p.z < OBSTACLE_Z, `back on the floor, z = ${p.z}`)
    near(p.y, STANDING, 1e-3, 'at floor height')
    assert.equal(airborne, 0, 'left the ground on the way down')
    c.world.free()
  })

  test(`${on}: walking off a ledge falls under gravity and lands`, () => {
    const world = createPhysicsWorld(LEVEL)
    const c = createCharacter(world, RAMP_X, PLATFORM_HEIGHT + STANDING, PLATFORM_Z + PLATFORM_DEPTH - 1)
    assert.equal(run(c, IDLE, 0.2), 0, 'standing on the platform')

    // Two metres to the platform's side edge (yaw PI/2 faces +X), then a 4 m drop.
    const OFF_THE_SIDE = { forward: true, yaw: Math.PI / 2 }
    let ticksInAir = 0
    let fastestFall = 0
    let landedAt = null
    for (let t = 0; t < 3 * TICK_RATE_HZ && landedAt === null; t++) {
      const before = position(c).y
      tick(c, OFF_THE_SIDE, t)
      if (!isGrounded(c)) {
        ticksInAir++
        // Gravity integrates one tick at a time, so the fall speeds up every tick.
        near(c.velocity.y, ticksInAir * GRAVITY.y * FIXED_DT, 1e-9, `vertical velocity after ${ticksInAir} airborne ticks`)
        fastestFall = Math.max(fastestFall, before - position(c).y)
      } else if (ticksInAir > 0) {
        landedAt = getCharacterState(c)
      }
    }
    assert.ok(landedAt, 'never landed')
    // 4 m of free fall takes sqrt(2 * 4 / 9.81) = 0.90 s = 27 ticks.
    assert.ok(ticksInAir >= 25 && ticksInAir <= 29, `fell for ${ticksInAir} ticks`)
    assert.ok(fastestFall > 0.25, `fastest tick of the fall moved ${fastestFall} m`)
    near(landedAt.y, STANDING, 1e-3, 'landed on the floor')
    assert.equal(landedAt.vy, 0)
    assert.ok(landedAt.x > RAMP_X + 2, 'beside the platform')
    assert.equal(run(c, IDLE, 1), 0, 'and stays landed')
    c.world.free()
  })

  test(`${on}: players walk through each other: a character standing in the way changes nothing`, () => {
    const lone = createPhysicsWorld(LEVEL)
    const crowded = createPhysicsWorld(LEVEL)
    const a = createCharacter(lone, RAMP_X, STANDING, 0)
    const b = createCharacter(crowded, RAMP_X, STANDING, 0)
    // Two others exactly on b's path: one on the floor, one on the ramp.
    const others = [createCharacter(crowded, RAMP_X, STANDING, 2), createCharacter(crowded, RAMP_X, STANDING + 1.2, 6)]
    for (let t = 0; t < 2 * TICK_RATE_HZ; t++) {
      tick(a, FORWARD, t)
      // The server's order: every player's input, one step, every player's after-step rule.
      for (const c of [b, ...others]) applyPlayerInput(c, { ...createEmptyInput(t), ...(c === b ? FORWARD : IDLE) }, SPAWN)
      crowded.step()
      for (const c of [b, ...others]) settleAfterStep(c, SPAWN)
      assert.deepEqual(getCharacterState(b), getCharacterState(a), `tick ${t}`)
    }
    assert.ok(position(b).z > PLATFORM_Z, 'and it went all the way up the ramp')
    lone.free(); crowded.free()
  })

  test(`${on}: client prediction matches a crowded server bit for bit on ramps, kerbs, ledges and respawns`, () => {
    // Server: the level and 13 characters. Client: the level and one character.
    const serverWorld = createPhysicsWorld(LEVEL)
    const clientWorld = createPhysicsWorld(LEVEL)
    const spawn = { x: RAMP_X, y: 2, z: 0 }
    const serverMe = createCharacter(serverWorld, spawn.x, spawn.y, spawn.z)
    const clientMe = createCharacter(clientWorld, spawn.x, spawn.y, spawn.z)
    const predictor = createPredictor({ world: clientWorld, character: clientMe, spawn })

    // The crowd wanders all over the level (and so through the player under
    // test) on a fixed pseudo-random script, and presses R now and then.
    let seed = 12345
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
    const crowd = []
    for (let i = 0; i < 12; i++) {
      const s = { x: (random() - 0.5) * 24, y: 2, z: random() * 12 }
      crowd.push({ character: createCharacter(serverWorld, s.x, s.y, s.z), spawn: s, keys: {} })
    }

    // The player under test, by client tick `seq`: up the ramp while turning
    // slightly and across the platform; off the platform (a 4 m fall) into the
    // kerb lane; over the kerb from its far end; a zigzag with R in the middle;
    // then diagonally into the wall and along it.
    const second = (s) => Math.round(s * TICK_RATE_HZ)
    const script = (seq) => {
      const input = { ...createEmptyInput(seq), seq }
      if (seq < second(2)) return { ...input, forward: true, yaw: 0.02 * Math.sin(seq / 7) }
      if (seq < second(2.7)) return { ...input, forward: true, yaw: -Math.PI / 2 } // faces -X
      if (seq < second(3.3)) return input                                          // lands and stops
      if (seq < second(5)) return { ...input, forward: true, yaw: Math.PI }        // faces -Z: over the kerb
      if (seq < second(7)) return { ...input, backward: true, left: seq % 9 < 4, yaw: 0.3, reset: seq === second(6) }
      return { ...input, forward: true, yaw: -0.77 }                               // from the spawn area into the wall
    }

    const LAG = 3 // the server applies an input this many ticks after the client predicted it
    let highest = 0
    let steppedOnKerb = false
    let pressedOnWall = false
    for (let seq = 0; seq < second(10); seq++) {
      predictor.step(script(seq))
      const p = position(clientMe)
      highest = Math.max(highest, p.y)
      if (Math.abs(p.x - KERB_X) < 2 && Math.abs(p.y - (KERB_HEIGHT + STANDING)) < 1e-3) steppedOnKerb = true
      if (Math.abs(p.x - WALL_X) < 2 && p.z > OBSTACLE_Z - 0.6 && p.z < OBSTACLE_Z) pressedOnWall = true

      if (seq < LAG) continue
      const applied = seq - LAG
      for (const other of crowd) {
        if (applied % 20 === 0) {
          other.keys = { forward: random() < 0.8, left: random() < 0.2, right: random() < 0.2, yaw: random() * 2 * Math.PI, reset: random() < 0.1 }
        }
        applyPlayerInput(other.character, { ...createEmptyInput(applied), ...other.keys }, other.spawn)
        other.keys.reset = false // one-shot, as the input queue guarantees
      }
      applyPlayerInput(serverMe, script(applied), spawn)
      serverWorld.step()
      for (const other of crowd) settleAfterStep(other.character, other.spawn)
      settleAfterStep(serverMe, spawn)

      if (applied % 3 === 0) {
        assert.equal(predictor.reconcile(getCharacterState(serverMe), applied), null, `correction at ack ${applied}`)
      }
    }

    assert.equal(predictor.stats.corrections, 0)
    assert.equal(predictor.stats.largestMismatch, 0, 'identical code and inputs give identical floats')
    // The script must really have crossed the features it is named after.
    assert.ok(highest > PLATFORM_HEIGHT + STANDING - 0.01, `never reached the platform (highest y = ${highest})`)
    assert.ok(steppedOnKerb, 'never stood on the kerb')
    assert.ok(pressedOnWall, 'never ran into the wall')
    serverWorld.free(); clientWorld.free()
  })

  test(`${on}: a correction is replayed exactly while the player is turning`, () => {
    // The server applies input k twice (a held input, see server/input-queue.js).
    // The client is 6 ticks further on and by now faces another way; it is
    // corrected, and its replay of those 6 inputs must land on the server's
    // state bit for bit. It does only if a tick depends on nothing but the
    // motion state and that tick's input. The capsule's rotation used to be a
    // third thing: the controller saw the yaw of the PREVIOUS input, which a
    // rewind does not restore. The walk goes toward the kerb, where a last-bit
    // difference decides whether the capsule steps up this tick or the next.
    const spawn = { x: KERB_X, y: STANDING, z: 0 }
    const script = (seq) => ({ ...createEmptyInput(seq), seq, forward: true, yaw: 0.04 * seq })
    const AHEAD = 6
    for (let k = 0; k < 30; k++) { // one second: across the floor and onto the kerb
      const serverWorld = createPhysicsWorld(LEVEL)
      const clientWorld = createPhysicsWorld(LEVEL)
      const server = createCharacter(serverWorld, spawn.x, spawn.y, spawn.z)
      const client = createCharacter(clientWorld, spawn.x, spawn.y, spawn.z)
      const predictor = createPredictor({ world: clientWorld, character: client, spawn })
      const serverTick = (input) => {
        applyPlayerInput(server, input, spawn)
        serverWorld.step()
        settleAfterStep(server, spawn)
      }

      for (let seq = 0; seq <= k + AHEAD; seq++) predictor.step(script(seq))
      for (let seq = 0; seq <= k; seq++) serverTick(script(seq))
      serverTick(script(k)) // the hold
      assert.ok(predictor.reconcile(getCharacterState(server), k), `hold at ${k}: the client was not corrected`)
      for (let seq = k + 1; seq <= k + AHEAD; seq++) serverTick(script(seq))
      assert.deepEqual(getCharacterState(client), getCharacterState(server), `hold at ${k}: the replay missed the server's state`)
      serverWorld.free(); clientWorld.free()
    }
  })

  test(`${on}: a seeded random walk among 40 other players, who come and go, never differs from the lone client`, () => {
    // The scripted test above only goes where its script goes. This one wanders:
    // into corners, under the ramps, off the edges. It is the scenario that
    // showed why the level must be ONE collider (shared/physics.js): with the
    // boxes as separate colliders, this exact walk diverges at tick 138, wedged
    // between the floor and the underside of the ramp.
    let seed = 19 * 7919
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
    const randomSpawn = () => ({ x: (random() - 0.5) * 30, y: 2 + random() * 5, z: random() * 14 })

    const serverWorld = createPhysicsWorld(LEVEL)
    const clientWorld = createPhysicsWorld(LEVEL)
    const spawn = randomSpawn()
    const serverMe = createCharacter(serverWorld, spawn.x, spawn.y, spawn.z)
    const clientMe = createCharacter(clientWorld, spawn.x, spawn.y, spawn.z)
    const crowd = []
    const join = () => {
      const s = randomSpawn()
      crowd.push({ character: createCharacter(serverWorld, s.x, s.y, s.z), spawn: s, keys: {} })
    }
    for (let i = 0; i < 40; i++) join()

    let keys = {}
    for (let t = 0; t < 20 * TICK_RATE_HZ; t++) {
      if (t % 15 === 0) keys = { forward: random() < 0.8, backward: random() < 0.1, left: random() < 0.25, right: random() < 0.25, yaw: random() * 2 * Math.PI }
      const input = { ...createEmptyInput(t), ...keys, reset: random() < 0.002 }
      if (t % 200 === 199) {
        removeCharacter(crowd.splice(Math.floor(random() * crowd.length), 1)[0].character)
        join()
      }
      for (const other of crowd) {
        if ((t + 7) % 20 === 0) other.keys = { forward: random() < 0.8, left: random() < 0.2, right: random() < 0.2, yaw: random() * 2 * Math.PI }
        applyPlayerInput(other.character, { ...createEmptyInput(t), ...other.keys, reset: random() < 0.002 }, other.spawn)
      }
      applyPlayerInput(serverMe, input, spawn)
      serverWorld.step()
      for (const other of crowd) settleAfterStep(other.character, other.spawn)
      settleAfterStep(serverMe, spawn)

      applyPlayerInput(clientMe, input, spawn)
      clientWorld.step()
      settleAfterStep(clientMe, spawn)

      assert.deepEqual(getCharacterState(clientMe), getCharacterState(serverMe), `tick ${t}`)
    }
    serverWorld.free(); clientWorld.free()
  })

  test(`${on}: jumping is predicted bit for bit against a crowded server that jumps too, and a held jump is replayed exactly`, () => {
    // Part one: a seeded wander with a press of Space on about one tick in
    // ten, into walls, onto the kerb and the ramp, among 12 others who also
    // jump; the server is 3 ticks behind, as in the scripted test above.
    let seed = 23 * 7919
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
    const serverWorld = createPhysicsWorld(LEVEL)
    const clientWorld = createPhysicsWorld(LEVEL)
    const spawn = { x: KERB_X + 3, y: STANDING, z: 0 }
    const serverMe = createCharacter(serverWorld, spawn.x, spawn.y, spawn.z)
    const clientMe = createCharacter(clientWorld, spawn.x, spawn.y, spawn.z)
    const predictor = createPredictor({ world: clientWorld, character: clientMe, spawn })
    const crowd = []
    for (let i = 0; i < 12; i++) {
      const s = { x: (random() - 0.5) * 24, y: STANDING, z: random() * 12 }
      crowd.push({ character: createCharacter(serverWorld, s.x, s.y, s.z), spawn: s, keys: {} })
    }
    const inputs = []
    let keys = {}
    let takeOffs = 0
    const LAG = 3
    for (let seq = 0; seq < 20 * TICK_RATE_HZ; seq++) {
      if (seq % 15 === 0) keys = { forward: random() < 0.85, left: random() < 0.2, right: random() < 0.2, yaw: random() * 2 * Math.PI }
      inputs.push({ ...createEmptyInput(seq), ...keys, jump: random() < 0.1 })
      const before = clientMe.velocity.y
      predictor.step(inputs[seq])
      if (before === 0 && clientMe.velocity.y > 0) takeOffs++

      if (seq < LAG) continue
      const applied = seq - LAG
      for (const other of crowd) {
        if (applied % 20 === 0) other.keys = { forward: random() < 0.8, right: random() < 0.2, yaw: random() * 2 * Math.PI }
        applyPlayerInput(other.character, { ...createEmptyInput(applied), ...other.keys, jump: random() < 0.1 }, other.spawn)
      }
      applyPlayerInput(serverMe, inputs[applied], spawn)
      serverWorld.step()
      for (const other of crowd) settleAfterStep(other.character, other.spawn)
      settleAfterStep(serverMe, spawn)
      if (applied % 3 === 0) {
        assert.equal(predictor.reconcile(getCharacterState(serverMe), applied), null, `correction at ack ${applied}`)
      }
    }
    assert.equal(predictor.stats.corrections, 0)
    assert.equal(predictor.stats.largestMismatch, 0, 'identical code and inputs give identical floats')
    assert.ok(takeOffs >= 15, `only ${takeOffs} jumps took off`) // 20 measured; it also falls off the level
    serverWorld.free(); clientWorld.free()

    // Part two: the server applies input k twice, the second time without
    // its jump (a held input, server/input-queue.js). The client, 6 ticks on,
    // is corrected and replays; it must land on the server's state bit for
    // bit, whether k was a take-off, a tick in the air or a landing. The
    // script runs at the wall and jumps every 25 ticks, turning slowly.
    const wallSpawn = { x: WALL_X, y: STANDING, z: 0 }
    const script = (seq) => ({ ...createEmptyInput(seq), seq, forward: true, yaw: 0.03 * seq, jump: seq % 25 === 3 })
    const AHEAD = 6
    let corrected = 0
    for (let k = 0; k < 60; k++) {
      const sWorld = createPhysicsWorld(LEVEL)
      const cWorld = createPhysicsWorld(LEVEL)
      const server = createCharacter(sWorld, wallSpawn.x, wallSpawn.y, wallSpawn.z)
      const client = createCharacter(cWorld, wallSpawn.x, wallSpawn.y, wallSpawn.z)
      const replayer = createPredictor({ world: cWorld, character: client, spawn: wallSpawn })
      const serverTick = (input) => {
        applyPlayerInput(server, input, wallSpawn)
        sWorld.step()
        settleAfterStep(server, wallSpawn)
      }
      for (let seq = 0; seq <= k + AHEAD; seq++) replayer.step(script(seq))
      for (let seq = 0; seq <= k; seq++) serverTick(script(seq))
      serverTick({ ...script(k), jump: false }) // the hold
      if (replayer.reconcile(getCharacterState(server), k)) corrected++
      for (let seq = k + 1; seq <= k + AHEAD; seq++) serverTick(script(seq))
      assert.deepEqual(getCharacterState(client), getCharacterState(server), `hold at ${k}: the replay missed the server's state`)
      sWorld.free(); cWorld.free()
    }
    assert.ok(corrected > 30, `most holds needed a correction (${corrected} of 60)`)
  })

  // --- Ladders (design.md D28, shared/movement.js "Ladders") ---------------
  // The tower's ladder: its foot 0.2 m in front of the tower's south face
  // (z = OBSTACLE_Z), facing +Z, so walking forward from z = 0 in its lane
  // (yaw 0) leads straight to it.
  const ON_ROOF = TOWER_HEIGHT + STANDING

  test(`${on}: W at the foot of a ladder climbs it at CLIMB_SPEED, with no key the climber hangs still, and at the top W steps onto the roof`, () => {
    const c = standingIn(TOWER_X)
    let climbing = 0
    for (let t = 0; t < 30; t++) {
      tick(c, FORWARD, t)
      if (c.velocity.y === CLIMB_SPEED) climbing++
    }
    assert.ok(climbing >= 15, `climbed for only ${climbing} ticks`)
    assert.ok(position(c).y > STANDING + 1.5, `only reached y = ${position(c).y}`)
    near(position(c).z, OBSTACLE_Z - 0.5, 0.05, 'held against the wall')

    // Hanging is a fixed point, as standing is; Space does nothing on a ladder.
    // The first tick without a key only brings the velocity to 0.
    const before = getCharacterState(c)
    tick(c, IDLE)
    const hanging = getCharacterState(c)
    assert.deepEqual([hanging.x, hanging.y, hanging.z, hanging.vx, hanging.vy, hanging.vz], [before.x, before.y, before.z, 0, 0, 0])
    for (let t = 0; t < 2 * TICK_RATE_HZ; t++) {
      tick(c, t % 10 === 0 ? { jump: true } : IDLE, t)
      assert.deepEqual(getCharacterState(c), hanging, `moved on idle tick ${t}`)
    }

    // On up: the top is 3 m, 1.2 m (12 ticks) further, and the roof is 4 m deep.
    run(c, FORWARD, 0.6)
    run(c, IDLE, 0.5)
    near(position(c).y, ON_ROOF, 1e-3, 'standing on the roof')
    assert.ok(position(c).z > OBSTACLE_Z && position(c).z < OBSTACLE_Z + TOWER_DEPTH, `on the roof (z = ${position(c).z})`)
    assert.ok(isGrounded(c))
    c.world.free()
  })

  test(`${on}: W held all the way up a ladder sets the climber down at the edge of the floor above, not metres past it`, () => {
    // The top of a ladder may be a small floor (the garden's rain tank is
    // about 2 m deep, with a 9 m drop behind it). A climber who left the top
    // rising at CLIMB_SPEED flew 0.6 s and over 4 m before landing, and
    // with W held went right over this tower's 4 m roof. (A climber is
    // "grounded", velocity.y 0, too: the loop runs until they are off it.)
    const c = standingIn(TOWER_X)
    let highest = 0
    let t = 0
    for (; t < 3 * TICK_RATE_HZ && !(highest > ON_ROOF - 1 && isGrounded(c) && !ladderAt(LEVEL.ladders, position(c))); t++) {
      tick(c, FORWARD, t)
      highest = Math.max(highest, position(c).y)
    }
    near(position(c).y, ON_ROOF, 0.05, 'standing on the roof')
    assert.ok(position(c).z < OBSTACLE_Z + 1, `set down ${(position(c).z - OBSTACLE_Z).toFixed(2)} m past the edge`)
    assert.ok(highest < ON_ROOF + 0.15, `rose ${(highest - ON_ROOF).toFixed(2)} m above the roof`)
    run(c, IDLE, 0.5)
    assert.ok(position(c).z > OBSTACLE_Z && !ladderAt(LEVEL.ladders, position(c)), `stopped on the roof (z = ${position(c).z})`)
    assertAtRest(c, 'at the top of the ladder')
    c.world.free()
  })

  test(`${on}: backing off the roof above a ladder is caught by it, S climbs down, and at the foot S walks away`, () => {
    const world = createPhysicsWorld(LEVEL)
    const c = createCharacter(world, TOWER_X, ON_ROOF, OBSTACLE_Z + 1)
    let fastestFall = 0
    for (let t = 0; t < 3 * TICK_RATE_HZ; t++) {
      tick(c, BACKWARD, t)
      fastestFall = Math.min(fastestFall, c.velocity.y)
    }
    assert.ok(fastestFall >= -CLIMB_SPEED - 0.4, `fell at ${fastestFall} m/s: the ladder did not catch the player`)
    near(position(c).y, STANDING, 1e-3, 'down on the floor')
    assert.ok(position(c).z < OBSTACLE_Z - 3, `walked away from the foot (z = ${position(c).z})`)
    assert.ok(isGrounded(c))
    world.free()
  })

  test(`${on}: S from the edge above a ladder whose rungs stand close to the wall climbs all the way down`, () => {
    // Held LADDER_HOLD (0.3 m) behind these rungs, the capsule (radius 0.5)
    // reaches 0.13 m into the tower, so on the way down its lower half
    // rested on the roof's edge and the climber hung there, S held, forever
    // (the Sump's rain tank). Going down, a climber is drawn back until the
    // capsule's front is at the rungs instead, and slides off the edge.
    const world = createPhysicsWorld(TIGHT)
    const c = createCharacter(world, TOWER_X, ON_ROOF, OBSTACLE_Z - 0.02) // on the edge, over the rungs
    run(c, IDLE, 0.2)
    run(c, BACKWARD, 0.4)
    assert.ok(position(c).y < ON_ROOF - 0.9, `stuck at the top: y = ${position(c).y}`)
    run(c, BACKWARD, 1.5)
    near(position(c).y, STANDING, 1e-3, 'down on the floor')
    world.free()
  })

  test(`${on}: walking past the foot of a ladder along the wall does not climb it, and A or D carries a climber off its side`, () => {
    const world = createPhysicsWorld(LEVEL)
    const c = createCharacter(world, TOWER_X + 3, STANDING, OBSTACLE_Z - 0.6)
    for (let t = 0; t < TICK_RATE_HZ; t++) {
      tick(c, { forward: true, yaw: -Math.PI / 2 }, t) // faces -X, past the ladder
      near(position(c).y, STANDING, 1e-3, `left the floor on tick ${t}`)
    }
    assert.ok(position(c).x < TOWER_X - 3, 'walked all the way past')

    // Back to the ladder, up it 1.5 m, and off to the side (D at yaw 0 is -X).
    setCharacterState(c, { x: TOWER_X, y: STANDING, z: OBSTACLE_Z - 0.6, vx: 0, vy: 0, vz: 0 })
    run(c, FORWARD, 0.5)
    const high = position(c).y
    assert.ok(high > STANDING + 1, `climbed only to ${high}`)
    // A alone (no W), with Space for the first ten ticks: whoever lets go is
    // falling from the first tick off the ladder, so Space does not lift
    // them above `high`.
    let highest = 0
    for (let t = 0; t < 1.5 * TICK_RATE_HZ; t++) {
      tick(c, { right: true, jump: t < 10 }, t)
      if (!ladderAt(LEVEL.ladders, position(c)) && position(c).y > STANDING + 0.1) {
        assert.notEqual(c.velocity.y, 0, `standing in mid-air on tick ${t}`)
      }
      if (t < 10) highest = Math.max(highest, position(c).y)
    }
    assert.ok(highest <= high + 1e-6, `rose to ${highest} after letting go at ${high}`)
    near(position(c).y, STANDING, 1e-3, 'fell to the floor')
    assert.ok(position(c).x < TOWER_X - 1, `stepped off the side (x = ${position(c).x})`)
    world.free()
  })

  test(`${on}: climbing is predicted bit for bit against a crowded server, and a held input on the ladder is replayed exactly`, () => {
    // Up the ladder, hang, a little down, on up and onto the roof, back off
    // the edge and down to the floor, up again and off the side, turning a
    // little all the way. The crowd starts around the ladder and climbs too.
    const second = (s) => Math.round(s * TICK_RATE_HZ)
    const script = (seq) => {
      const input = { ...createEmptyInput(seq), seq, yaw: 0.05 * Math.sin(seq / 9) }
      if (seq < second(0.7)) return { ...input, forward: true }
      if (seq < second(1)) return { ...input, jump: seq % 3 === 0 }  // hangs; Space does nothing
      if (seq < second(1.2)) return { ...input, backward: true }
      if (seq < second(2.2)) return { ...input, forward: true }      // to the top and onto the roof
      if (seq < second(2.6)) return input
      if (seq < second(4)) return { ...input, backward: true }       // off the edge, caught, down, away
      if (seq < second(5)) return { ...input, forward: true }
      return { ...input, left: true }                                // off the side (A: toward +X)
    }
    const spawn = { x: TOWER_X, y: STANDING, z: 0 }
    const serverWorld = createPhysicsWorld(LEVEL)
    const clientWorld = createPhysicsWorld(LEVEL)
    const serverMe = createCharacter(serverWorld, spawn.x, spawn.y, spawn.z)
    const clientMe = createCharacter(clientWorld, spawn.x, spawn.y, spawn.z)
    const predictor = createPredictor({ world: clientWorld, character: clientMe, spawn })
    let seed = 4242
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
    const crowd = []
    for (let i = 0; i < 12; i++) {
      const s = { x: TOWER_X + (random() - 0.5) * 3, y: STANDING, z: random() * 3 }
      crowd.push({ character: createCharacter(serverWorld, s.x, s.y, s.z), spawn: s, keys: {} })
    }
    const LAG = 3
    let climbingTicks = 0
    let highest = 0
    for (let seq = 0; seq < second(7); seq++) {
      predictor.step(script(seq))
      if (Math.abs(clientMe.velocity.y) === CLIMB_SPEED) climbingTicks++
      highest = Math.max(highest, position(clientMe).y)
      if (seq < LAG) continue
      const applied = seq - LAG
      for (const other of crowd) {
        if (applied % 20 === 0) other.keys = { forward: random() < 0.7, backward: random() < 0.2, left: random() < 0.2, yaw: (random() - 0.5) * 2 }
        applyPlayerInput(other.character, { ...createEmptyInput(applied), ...other.keys }, other.spawn)
      }
      applyPlayerInput(serverMe, script(applied), spawn)
      serverWorld.step()
      for (const other of crowd) settleAfterStep(other.character, other.spawn)
      settleAfterStep(serverMe, spawn)
      if (applied % 3 === 0) {
        assert.equal(predictor.reconcile(getCharacterState(serverMe), applied), null, `correction at ack ${applied}`)
      }
    }
    assert.equal(predictor.stats.corrections, 0)
    assert.equal(predictor.stats.largestMismatch, 0, 'identical code and inputs give identical floats')
    assert.ok(climbingTicks > 60, `climbed for only ${climbingTicks} ticks`)
    near(highest, ON_ROOF, 0.6, 'reached the roof')
    serverWorld.free(); clientWorld.free()

    // The server applies input k twice; the client, 6 ticks on, is corrected
    // if that changed anything and must then land on the server's state.
    const AHEAD = 6
    for (let k = 0; k < second(6.5); k += 4) {
      const sWorld = createPhysicsWorld(LEVEL)
      const cWorld = createPhysicsWorld(LEVEL)
      const server = createCharacter(sWorld, spawn.x, spawn.y, spawn.z)
      const client = createCharacter(cWorld, spawn.x, spawn.y, spawn.z)
      const replayer = createPredictor({ world: cWorld, character: client, spawn })
      const serverTick = (input) => {
        applyPlayerInput(server, input, spawn)
        sWorld.step()
        settleAfterStep(server, spawn)
      }
      for (let seq = 0; seq <= k + AHEAD; seq++) replayer.step(script(seq))
      for (let seq = 0; seq <= k; seq++) serverTick(script(seq))
      serverTick({ ...script(k), jump: false }) // the hold
      replayer.reconcile(getCharacterState(server), k)
      for (let seq = k + 1; seq <= k + AHEAD; seq++) serverTick(script(seq))
      assert.deepEqual(getCharacterState(client), getCharacterState(server), `hold at ${k}: the replay missed the server's state`)
      sWorld.free(); cWorld.free()
    }
  })
}

// --- Tessellation ------------------------------------------------------------
// A baked collision mesh is not twelve triangles per box: a flat floor is cut
// into many triangles, and a capsule that slides over the edges between them
// is the classic way for a triangle mesh to go wrong (design.md R3). These two
// tests cut the top faces of the level into small squares.

test('walking across a finely tessellated flat floor never snags, slows down, drifts or leaves the ground', () => {
  // 0.5 m squares are the planned cell size of the collision mesh (design.md
  // D9), 0.25 m that of the drawn mesh. The alternating diagonals of
  // test/helpers/mesh-level.js give every direction edges to cross at every angle.
  for (const cells of [80, 160]) {
    const world = createPhysicsWorld(meshLevelFromBoxes(FLAT_FLOOR.boxes, { topCells: cells }))
    const c = createCharacter(world, 0, STANDING, 0)
    const step = MOVEMENT_SPEED * FIXED_DT
    for (let k = 0; k < 32; k++) {
      const yaw = (k / 32) * 2 * Math.PI + 0.013 // 32 directions, none along a grid line
      setCharacterState(c, { x: 0.137, y: STANDING, z: -0.291, vx: 0, vy: 0, vz: 0 })
      for (let t = 0; t < 51; t++) { // 0.2 s to reach full speed, then 1.5 s (15 m) at it
        const from = { ...position(c) }
        tick(c, { forward: true, yaw }, t)
        const to = position(c)
        const where = `${40 / cells} m squares, direction ${k}, tick ${t}`
        assert.ok(isGrounded(c), `${where}: left the ground`)
        // 1.4 mm is the largest step in height measured (a sweep that lands
        // exactly on an edge of a 0.25 m square is that inexact); a snag on
        // an edge would lift the capsule by centimetres.
        near(to.y, STANDING, 0.003, `${where}: height`)
        if (t < 7) continue
        const along = (to.x - from.x) * Math.sin(yaw) + (to.z - from.z) * Math.cos(yaw)
        const sideways = (to.x - from.x) * Math.cos(yaw) - (to.z - from.z) * Math.sin(yaw)
        near(along, step, 1e-5, `${where}: distance covered`)
        near(sideways, 0, 1e-5, `${where}: sideways drift`)
      }
    }
    world.free()
  }
})

test('a tessellated ramp is climbed like a ramp of two triangles', () => {
  // Up the 30 degree ramp and onto the platform, as in 'stays grounded over
  // the top of a ramp'. With the top faces in 8 x 8 pieces, the ramp is 0.5 m
  // by 1 m rectangles.
  const reach = (topCells) => {
    const world = createPhysicsWorld(meshLevelFromBoxes(TEST_LEVEL.boxes, { topCells }))
    const c = createCharacter(world, RAMP_X, STANDING, 0)
    const airborne = run(c, FORWARD, 1.6)
    const reached = { ...getCharacterState(c), airborne }
    world.free()
    return reached
  }
  const plain = reach(1)
  const tessellated = reach(8)
  assert.equal(tessellated.airborne, 0, 'left the ground')
  near(tessellated.y, PLATFORM_HEIGHT + STANDING, 1e-3, 'standing on the platform')
  near(tessellated.z, plain.z, 0.01, 'distance covered in 1.6 s')
  near(tessellated.x, RAMP_X, 0.01, 'sideways drift')
})

// --- Ground that is not made of boxes ----------------------------------------
// A baked collision mesh comes out of a mesher: rounded corners, boulders,
// facets at every angle. Everything above walks on boxes, where every
// triangle is level, upright or one ramp. This test walks on hills.

test('on rolling terrain prediction is exact: against a crowded server, and after a correction anywhere on the walk', () => {
  // 40 m of hills on 1 m cells, the diagonals alternating. The slopes reach
  // about 50 degrees, past the climb limit, so a walk climbs, is turned aside,
  // slides, and stops on ridges between triangles. (A tick costs two to four
  // times as much here as on the box levels, which is why the cells are not
  // smaller and the walk is not longer.)
  const height = (x, z) => 0.8 * Math.sin(0.7 * x) * Math.cos(0.5 * z) + 0.3 * Math.sin(2.1 * x + 1) * Math.sin(1.7 * z)
  const positions = []
  for (let i = 0; i < 40; i++) {
    for (let j = 0; j < 40; j++) {
      const x0 = -20 + i, x1 = x0 + 1, z0 = -20 + j, z1 = z0 + 1
      const a = [x0, height(x0, z1), z1], b = [x1, height(x1, z1), z1], c = [x1, height(x1, z0), z0], d = [x0, height(x0, z0), z0]
      positions.push(...((i + j) % 2 === 1 ? [a, b, d, b, c, d] : [a, b, c, a, c, d]).flat())
    }
  }
  const level = createLevel({ name: 'hills', mesh: { positions: new Float32Array(positions) } })
  const spawn = { x: 0.3, y: 3, z: 0.2 }
  let seed = 31 * 7919
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
  // 15 seconds of wandering, turning a little on every tick.
  const inputs = []
  let keys = {}
  for (let seq = 0; seq < 15 * TICK_RATE_HZ; seq++) {
    if (seq % 12 === 0) keys = { forward: random() < 0.85, left: random() < 0.25, right: random() < 0.25, yaw: random() * 2 * Math.PI, turn: (random() - 0.5) * 0.2 }
    inputs.push({ ...createEmptyInput(seq), seq, forward: keys.forward, left: keys.left, right: keys.right, yaw: keys.yaw + keys.turn * (seq % 12), reset: random() < 0.003 })
  }

  const serverWorld = createPhysicsWorld(level)
  const clientWorld = createPhysicsWorld(level)
  const crowd = Array.from({ length: 20 }, (_, i) => createCharacter(serverWorld, (i - 10) * 1.7, 3, (i % 7) * 2 - 6))
  const serverTick = (character, input) => {
    applyPlayerInput(character, input, spawn)
    serverWorld.step()
    settleAfterStep(character, spawn)
  }

  // The whole walk, tick by tick, while the crowd walks in circles.
  let server = createCharacter(serverWorld, spawn.x, spawn.y, spawn.z)
  let client = createCharacter(clientWorld, spawn.x, spawn.y, spawn.z)
  let lowest = Infinity, highest = -Infinity, airborne = 0
  for (const input of inputs) {
    for (const other of crowd) applyPlayerInput(other, { ...createEmptyInput(input.seq), forward: true, yaw: input.seq * 0.05 }, spawn)
    serverTick(server, input)
    for (const other of crowd) settleAfterStep(other, spawn)
    applyPlayerInput(client, input, spawn)
    clientWorld.step()
    settleAfterStep(client, spawn)
    assert.deepEqual(getCharacterState(client), getCharacterState(server), `tick ${input.seq}`)
    if (isGrounded(client)) { lowest = Math.min(lowest, position(client).y); highest = Math.max(highest, position(client).y) } else airborne++
  }
  assert.ok(highest - lowest > 1, `the walk went over hills (stood between y = ${lowest} and ${highest})`)
  assert.ok(airborne > 0 && airborne < inputs.length / 2, `and mostly on the ground (${airborne} ticks in the air)`)
  removeCharacter(server); removeCharacter(client)

  // The same walk again, once per hold: the server applies input k twice, the
  // client is 6 ticks further on, is corrected and replays (as in 'a
  // correction is replayed exactly while the player is turning'). The crowd
  // now stands where it stopped. A hold that moves the player by less than
  // the reconcile threshold is not corrected (standing still, or pressed
  // against a slope), and proves nothing.
  const AHEAD = 6
  let corrected = 0
  let holds = 0
  for (let k = 3; k < 180; k += 6) {
    holds++
    server = createCharacter(serverWorld, spawn.x, spawn.y, spawn.z)
    client = createCharacter(clientWorld, spawn.x, spawn.y, spawn.z)
    const predictor = createPredictor({ world: clientWorld, character: client, spawn })
    for (let seq = 0; seq <= k + AHEAD; seq++) predictor.step(inputs[seq])
    for (let seq = 0; seq <= k; seq++) serverTick(server, inputs[seq])
    serverTick(server, { ...inputs[k], reset: false }) // the hold; a held input never repeats a reset (server/input-queue.js)
    const wasCorrected = predictor.reconcile(getCharacterState(server), k)
    for (let seq = k + 1; seq <= k + AHEAD; seq++) serverTick(server, inputs[seq])
    if (wasCorrected) {
      corrected++
      assert.deepEqual(getCharacterState(client), getCharacterState(server), `hold at ${k}: the replay missed the server's state`)
    }
    removeCharacter(server); removeCharacter(client)
  }
  assert.ok(corrected > holds / 2, `most holds needed a correction (${corrected} of ${holds})`)
  serverWorld.free(); clientWorld.free()
})

// Walking at a 4 x 4 m block from 72 directions, each aimed a little off the
// centre so the capsule slides along a face and rounds a corner. Rapier's
// auto-step used to go wrong there: it lifted the capsule onto the block's
// edge, from where it climbed blocks up to 0.45 m (CHARACTER_STEP_HEIGHT is
// 0.35), and on blocks 0.45 to 0.7 m high it left the capsule up to 5 cm
// inside the edge, where the ground check found no ground and the player
// "fell" for a tick or more. The block is tried as boxes and as a mesh.
function walkAtBlock(height, visit) {
  const floor = { halfExtents: [20, 0.1, 20], position: [0, -0.1, 0] }
  const block = { halfExtents: [2, height / 2, 2], position: [0, height / 2, 0] }
  for (const level of [{ boxes: [floor, block] }, meshLevelFromBoxes([floor, block])]) {
    const world = createPhysicsWorld(level)
    for (let a = 0; a < 72; a++) {
      const angle = (a / 72) * 2 * Math.PI
      const c = createCharacter(world, Math.sin(angle) * 6, STANDING, Math.cos(angle) * 6)
      const yaw = angle + Math.PI + (((a * 7) % 11) - 5) * 0.05
      for (let t = 0; t < 60; t++) {
        tick(c, { forward: true, yaw }, t)
        visit(c, `${level.boxes ? 'boxes' : 'mesh'}, direction ${a}, tick ${t}`)
      }
      removeCharacter(c)
    }
    world.free()
  }
}

test('a block lower than the step height is climbed from every direction, and a higher one from none', () => {
  const climbed = new Set() // of 'boxes, direction 5' and the like
  walkAtBlock(0.3, (c, where) => { if (position(c).y > STANDING + 0.25) climbed.add(where.split(', tick')[0]) })
  assert.equal(climbed.size, 2 * 72)
  for (const height of [0.4, 0.45]) {
    walkAtBlock(height, (c, where) => assert.ok(position(c).y < STANDING + 0.2, `${height} m block climbed: ${where}`))
  }
})

test('walking along a block 0.45 to 0.7 m high never sinks into its edge or leaves the ground', () => {
  for (const height of [0.45, 0.5, 0.6, 0.7]) {
    walkAtBlock(height, (c, where) => {
      const at = position(c)
      assert.equal(c.world.intersectionWithShape(at, c.body.rotation(), c.collider.shape, RAPIER.QueryFilterFlags.ONLY_FIXED), null, `${height} m: inside the block, ${where}`)
      assert.ok(isGrounded(c), `${height} m: in the air, ${where}`)
    })
  }
})

// Jumping at a 4 x 4 m block (design.md D23): every railing of the Sump
// collides as a wall 1.1 m tall, and a jump must not clear one. The capsule
// runs at the block at full speed from 72 directions, from distances that
// spread the moment it meets the block over every tick of a jump, and either
// presses Space every tick (a hop on every landing) or presses it once and
// keeps running into the block. The routes up a wall this guards against,
// all found this way: Rapier's controller lets a rising capsule slide up any
// edge below its equator (feet + 0.5 m); a falling capsule that catches the
// top edge "stands" on it, and could jump again from there or auto-step onto
// the top (feet + 0.35 m). See "Jumping" in shared/movement.js.
function jumpAtBlock(height, visit) {
  const floor = { halfExtents: [20, 0.1, 20], position: [0, -0.1, 0] }
  const block = { halfExtents: [2, height / 2, 2], position: [0, height / 2, 0] }
  for (const level of [{ boxes: [floor, block] }, meshLevelFromBoxes([floor, block])]) {
    const world = createPhysicsWorld(level)
    for (const hop of [true, false]) {
      for (let a = 0; a < 72; a++) {
        const angle = (a / 72) * 2 * Math.PI
        const distance = 5 + (a % 21) / 3 // 1/3 m is one tick at full speed
        const c = createCharacter(world, Math.sin(angle) * distance, STANDING, Math.cos(angle) * distance)
        const yaw = angle + Math.PI + (((a * 7) % 11) - 5) * 0.05
        for (let t = 0; t < 90; t++) {
          tick(c, { forward: true, yaw, jump: hop || t === 12 + (a % 7) }, t)
          visit(c, `${level.boxes ? 'boxes' : 'mesh'}, ${hop ? 'hopping' : 'one jump'}, direction ${a}, tick ${t}`)
        }
        removeCharacter(c)
      }
    }
    world.free()
  }
}

/** True when a character is over the block of jumpAtBlock, with its feet above the top. */
const overTheTop = (c, height) => {
  const p = position(c)
  return Math.abs(p.x) < 2 && Math.abs(p.z) < 2 && p.y > height + STANDING - 0.01
}

test('a jump cannot get a player onto a 1.1 m wall, nor onto 0.95 m, and rises no higher beside it than on open floor', () => {
  // 0.95 m is the jump's peak (0.6 m) plus CHARACTER_STEP_HEIGHT: a player
  // who catches the top edge on the way down may still auto-step from there.
  // Blocks of 0.9 m are reached that way from most directions.
  for (const height of [0.95, 1.1]) {
    jumpAtBlock(height, (c, where) => {
      assert.ok(!overTheTop(c, height), `over the top of the ${height} m wall: ${where}`)
      assert.ok(position(c).y < STANDING + 0.61, `rose to ${position(c).y} beside the ${height} m wall: ${where}`)
    })
  }
})

test('a jump does get a player onto a 0.55 m block, which is too high to step onto', () => {
  const climbed = new Set()
  jumpAtBlock(0.55, (c, where) => { if (overTheTop(c, 0.55)) climbed.add(where.split(', tick')[0]) })
  // Of the 288 runs, the few that fail are aimed past a corner of the block.
  assert.ok(climbed.size >= 0.9 * 2 * 2 * 72, `over the block in ${climbed.size} of 288 runs`)
})
