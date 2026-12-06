// The soccer ball (design.md D30): the server's dynamic ball (server/ball.js)
// and the client's extrapolation of it (client/ball.js). Above all, the
// property that lets the ball exist on the server alone: a player who pushes
// it moves exactly as a lone client predicts without it.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, createCharacter, getCharacterState, FLAT_FLOOR } from '../src/shared/physics.js'
import { applyPlayerInput, settleAfterStep } from '../src/shared/rules.js'
import { createEmptyInput } from '../src/shared/input.js'
import { createGame } from '../src/server/game.js'
import { ballSpot, BALL_RADIUS, BALL_MASS } from '../src/server/ball.js'
import { createBallTracker, extrapolateBall, MAX_EXTRAPOLATION } from '../src/client/ball.js'
import { FALL_RESET_Y, TICK_RATE_HZ, GRAVITY, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT } from '../src/shared/constants.js'
import { TEST_LEVEL, RAMP_X, KERB_X } from './helpers/level.js'
import { meshLevelFromBoxes } from './helpers/mesh-level.js'

before(async () => { await initRapier() })

// A player spawns on the floor in the ramp's lane facing +Z, and the ball
// lies 3 m ahead of it, on the way up the ramp.
const SPAWNS = [{ x: RAMP_X, y: 0, z: 0, yaw: 0 }]
const POINTS = { 'ball-spot': { x: RAMP_X, y: 0, z: 3 } }
const VARIANTS = [
  { on: 'boxes', level: { ...TEST_LEVEL, spawns: SPAWNS, points: POINTS } },
  { on: 'mesh', level: { ...meshLevelFromBoxes(TEST_LEVEL.boxes, { spawns: SPAWNS, ladders: TEST_LEVEL.ladders }), points: POINTS } },
]

const openSocket = () => ({ readyState: 1, send() {} })
const ballPosition = (game) => game.ball.body.translation()

test('the ball goes on the scene point ball-spot, else ahead of the first spawn, else ahead of the origin', () => {
  const lift = BALL_RADIUS + 0.3
  assert.deepEqual(ballSpot({ spawns: SPAWNS, points: { 'ball-spot': { x: 1, y: 2, z: 3 } } }), { x: 1, y: 2 + lift, z: 3 })
  const ahead = ballSpot({ spawns: [{ x: 4, y: -1, z: 8, yaw: Math.PI }], points: { other: { x: 0, y: 0, z: 0 } } })
  assert.ok(Math.abs(ahead.x - 4) < 1e-9 && ahead.y === -1 + lift && Math.abs(ahead.z - 6) < 1e-9, JSON.stringify(ahead))
  assert.deepEqual(ballSpot({ spawns: [] }), { x: 0, y: lift, z: 2 })
})

test('the ball is a 0.43 kg ball of radius 0.11 that falls onto the floor and comes to rest on it', async () => {
  const game = await createGame({ log: () => {}, level: { ...TEST_LEVEL, spawns: SPAWNS, points: POINTS } })
  assert.ok(Math.abs(game.ball.body.mass() - BALL_MASS) < 1e-6)
  for (let t = 0; t < 6 * TICK_RATE_HZ; t++) game.tick()
  const p = ballPosition(game)
  assert.ok(Math.abs(p.y - BALL_RADIUS) < 0.01, `resting at ${p.y}`)
  assert.ok(Math.abs(p.x - RAMP_X) < 0.01 && Math.abs(p.z - 3) < 0.01, 'where it was dropped')
  assert.equal(game.ball.snapshot().air, false)
  assert.ok(game.ball.body.isSleeping(), 'asleep, so it costs nothing')
  game.destroy()
})

test('a ball thrown out faster than 18 m/s (a crowd squeezing it) is slowed to 18 m/s', async () => {
  const game = await createGame({ log: () => {}, level: { ...TEST_LEVEL, spawns: SPAWNS, points: POINTS } })
  game.ball.body.setTranslation({ x: 0, y: 5, z: 0 }, true)
  game.ball.body.setLinvel({ x: 30, y: 0, z: 0 }, true)
  game.tick()
  const v = game.ball.body.linvel()
  assert.ok(Math.abs(Math.hypot(v.x, v.y, v.z) - 18) < 1e-3, `${v.x}, ${v.y}, ${v.z}`)
  game.destroy()
})

test('a ball that falls below FALL_RESET_Y goes back to its spot, at rest', async () => {
  const game = await createGame({ log: () => {}, level: { ...TEST_LEVEL, spawns: SPAWNS, points: POINTS } })
  game.ball.body.setTranslation({ x: 50, y: FALL_RESET_Y - 1, z: 50 }, true)
  game.ball.body.setLinvel({ x: 3, y: -20, z: 0 }, true)
  game.tick()
  const spot = ballSpot({ points: POINTS })
  const p = ballPosition(game)
  assert.deepEqual([p.x, p.y, p.z], [spot.x, spot.y, spot.z].map(Math.fround))
  assert.equal(game.ball.body.linvel().y, 0)
  const snapshot = game.ball.snapshot()
  assert.equal(snapshot.air, true, 'dropped from above its spot')
  for (const key of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'qx', 'qy', 'qz', 'qw', 'wx', 'wy', 'wz']) assert.ok(Number.isFinite(snapshot[key]), key)
  game.destroy()
})

for (const { on, level } of VARIANTS) {
  test(`${on}: players who kick the ball about move bit for bit as a lone client without the ball predicts`, async () => {
    const game = await createGame({ log: () => {}, random: () => 0, level })
    const me = game.players.add(openSocket())
    const other = game.players.add(openSocket())
    // Record exactly which input the game applies to `me` on each tick, so
    // the lone client applies the same ones (buffering and all).
    const applied = []
    const next = me.inputs.next.bind(me.inputs)
    me.inputs.next = () => { const input = next(); applied.push(input); return input }

    const lone = createPhysicsWorld(level)
    const mine = createCharacter(lone, me.spawn.x, me.spawn.y, me.spawn.z)

    // Both run at the ball (3 m ahead), then wander on a seeded script that
    // turns them about, so the ball is hit again from other sides.
    let seed = 99
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }
    let keys = { forward: true }
    let yaw = 0
    const start = { ...ballPosition(game) }
    let furthest = 0
    for (let t = 0; t < 12 * TICK_RATE_HZ; t++) {
      if (t > TICK_RATE_HZ && t % 15 === 0) {
        keys = { forward: random() < 0.8, left: random() < 0.3, right: random() < 0.3, jump: random() < 0.1 }
        yaw = random() * 2 * Math.PI
      }
      me.inputs.push({ ...createEmptyInput(t), ...keys, yaw })
      other.inputs.push({ ...createEmptyInput(t), forward: true, yaw: t < 2 * TICK_RATE_HZ ? 0 : yaw + Math.PI })
      game.tick()

      const input = applied.at(-1)
      if (input !== null) applyPlayerInput(mine, input, me.spawn)
      lone.step()
      if (input !== null) settleAfterStep(mine, me.spawn)
      assert.deepEqual(getCharacterState(me.character), getCharacterState(mine), `tick ${t}`)

      const b = ballPosition(game)
      furthest = Math.max(furthest, Math.hypot(b.x - start.x, b.z - start.z))
    }
    assert.ok(furthest > 3, `the ball was really pushed about (furthest ${furthest.toFixed(2)} m from its spot)`)
    lone.free()
    game.destroy()
  })
}

test('a player standing on the ball spot is not moved, and the ball is pushed out of the capsule', async () => {
  // The ball appears inside a standing capsule, a little off its axis: a
  // kinematic body is not moved by contacts, so only the ball gives way.
  const game = await createGame({ log: () => {}, random: () => 0, level: { ...TEST_LEVEL, spawns: [{ x: KERB_X, y: 0, z: 0, yaw: 0 }], points: { 'ball-spot': { x: KERB_X + 0.2, y: 0, z: 0 } } } })
  const p = game.players.add(openSocket())
  const before = getCharacterState(p.character)
  for (let t = 0; t < 3 * TICK_RATE_HZ; t++) game.tick()
  assert.deepEqual(getCharacterState(p.character), before)
  const b = ballPosition(game)
  // Measured from the centre of the capsule's lower half-sphere, the part the ball rests against.
  const off = Math.hypot(b.x - before.x, b.y - (before.y - PLAYER_CAPSULE_HALF_HEIGHT), b.z - before.z)
  assert.ok(off >= BALL_RADIUS + PLAYER_CAPSULE_RADIUS - 0.02, `the ball is out of the capsule, ${off.toFixed(3)} m from its lower half-sphere's centre`)
  game.destroy()
})

test('a player who runs after the ball it kicked pushes it on again, instead of running over it', async () => {
  // A kicked ball starts to roll and slows below MOVEMENT_SPEED, so the
  // kicker catches up with it. The ball must be pushed on again, ahead of the
  // player, never left behind them or squeezed backward out under them.
  for (const x of [0, 0.15, 0.3]) {
    const game = await createGame({ log: () => {}, random: () => 0, level: { ...FLAT_FLOOR, spawns: [{ x, y: 0, z: -18, yaw: 0 }], points: { 'ball-spot': { x: 0, y: 0, z: -14 } } } })
    const p = game.players.add(openSocket())
    for (let t = 0; t < 2 * TICK_RATE_HZ; t++) {
      p.inputs.push({ ...createEmptyInput(t), forward: t >= TICK_RATE_HZ })
      game.tick()
      const b = ballPosition(game)
      const me = p.character.body.translation()
      assert.ok(game.ball.body.linvel().z > -0.5, `x ${x}, tick ${t}: the ball went backward`)
      assert.ok(b.z > me.z, `x ${x}, tick ${t}: the player ran over the ball (ball z ${b.z.toFixed(2)}, player z ${me.z.toFixed(2)})`)
    }
    game.destroy()
  }
})

// --- The client's side -------------------------------------------------------

const RESTING = { x: 1, y: BALL_RADIUS, z: 2, vx: 0, vy: 0, vz: 0, qx: 0, qy: 0, qz: 0, qw: 1, wx: 0, wy: 0, wz: 0, air: false }

test('the client has no ball before the first state, and the newest one after it', () => {
  const clock = { now: 0, serverNow() { return this.now } }
  const tracker = createBallTracker(clock)
  assert.equal(tracker.current(), null)
  tracker.onState({ serverTime: 10, ball: RESTING })
  tracker.onState({ serverTime: 9, ball: { ...RESTING, x: 99 } }) // older: ignored
  clock.now = 10
  assert.equal(tracker.current().x, 1)
  tracker.clear()
  assert.equal(tracker.current(), null)
})

test('the ball is carried forward along its velocity, gravity only in the air, and at most 0.25 s', () => {
  const tracker = createBallTracker({ serverNow: () => 0 })
  const rolling = { ...RESTING, vx: 4, vy: 1 }
  tracker.onState({ serverTime: 10, ball: rolling })
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-9, `${what}: ${a} is not ${b}`)
  near(tracker.at(10.1).x, 1 + 0.4, 'along the velocity')
  near(tracker.at(10.1).y, BALL_RADIUS + 0.1, 'on the ground: no gravity')
  assert.equal(tracker.at(9).x, 1, 'never before the newest state')
  assert.equal(tracker.at(20).x, 1 + 4 * MAX_EXTRAPOLATION, 'no further than the bound')
  const flying = extrapolateBall({ ...rolling, air: true }, 0.2)
  assert.ok(Math.abs(flying.y - (BALL_RADIUS + 0.2 + 0.5 * GRAVITY.y * 0.04)) < 1e-12)
})

test('the ball is turned by its angular velocity: a quarter turn about y in 0.25 s', () => {
  const turned = extrapolateBall({ ...RESTING, wy: 2 * Math.PI }, 0.25)
  assert.ok(Math.abs(turned.qy - Math.SQRT1_2) < 1e-12 && Math.abs(turned.qw - Math.SQRT1_2) < 1e-12, JSON.stringify(turned))
  assert.ok(Math.abs(Math.hypot(turned.qx, turned.qy, turned.qz, turned.qw) - 1) < 1e-12)
  // And applied on top of the ball's own rotation: two quarter turns are a half turn.
  const twice = extrapolateBall({ ...RESTING, ...turned, wy: 2 * Math.PI }, 0.25)
  assert.ok(Math.abs(twice.qy - 1) < 1e-12 && Math.abs(twice.qw) < 1e-12, JSON.stringify(twice))
})
