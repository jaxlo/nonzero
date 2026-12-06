// Tests for the client debug hooks (src/client/debug.js): URL parsing and the
// scripted input. Pure logic, no browser needed. The last test runs a script
// through the real predictor to show that scripted input drives the same
// simulation as the keyboard would.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseDebugParams, createScriptedInput, TURN_RATE } from '../src/client/debug.js'
import { createPredictor } from '../src/client/prediction.js'
import { initRapier, createPhysicsWorld, createCharacter } from '../src/shared/physics.js'
import { TICK_RATE_HZ, MOVEMENT_SPEED, SPAWN_HEIGHT } from '../src/shared/constants.js'

/** Play a script from its start for `ticks` ticks and return the snapshots. */
function play(scriptText, ticks) {
  const input = createScriptedInput(parseDebugParams(`?debug&script=${scriptText}`).script)
  input.start()
  const snapshots = []
  for (let seq = 0; seq < ticks; seq++) snapshots.push(input.sample(seq))
  return { input, snapshots }
}

test('without ?debug every hook is off, whatever else the URL says', () => {
  assert.equal(parseDebugParams(''), null)
  assert.equal(parseDebugParams('?cam=0,1,2,3,4,5&script=w:1'), null)
})

test('?debug alone asks for neither a fixed camera nor a script', () => {
  assert.deepEqual(parseDebugParams('?debug'), { camera: null, script: null })
})

test('cam is a position followed by a look-at target', () => {
  const { camera } = parseDebugParams('?debug&cam=0,25,-25,1.5,0,2')
  assert.deepEqual(camera, { position: [0, 25, -25], target: [1.5, 0, 2] })
})

test('a malformed cam or script throws instead of being half-applied', () => {
  assert.throws(() => parseDebugParams('?debug&cam=1,2,3'), /six numbers/)
  assert.throws(() => parseDebugParams('?debug&cam=1,2,3,4,5,'), /six numbers/)
  assert.throws(() => parseDebugParams('?debug&cam=1,2,3,4,5,x'), /six numbers/)
  assert.throws(() => parseDebugParams('?debug&script=w'), /script step/)
  assert.throws(() => parseDebugParams('?debug&script=jump:1'), /script step/)
  assert.throws(() => parseDebugParams('?debug&script=w:1,,d:1'), /script step/)
})

test('script steps become whole ticks with keys, turn direction and reset', () => {
  const { script } = parseDebugParams('?debug&script=wd:1,sq:0.5,-:2,r:0,ae:0.1')
  assert.deepEqual(script.map((s) => s.ticks), [TICK_RATE_HZ, TICK_RATE_HZ / 2, 2 * TICK_RATE_HZ, 1, 3])
  assert.deepEqual(
    script.map((s) => [s.forward, s.backward, s.left, s.right, s.turn, s.reset]),
    [
      [true, false, false, true, 0, false],
      [false, true, false, false, 1, false],
      [false, false, false, false, 0, false],
      [false, false, false, false, 0, true],
      [false, false, true, false, -1, false],
    ]
  )
})

test('1 and 2 press an emote key once at the start of their step, and takeEmote() hands it over once', () => {
  const input = createScriptedInput(parseDebugParams('?debug&script=-:0.1,1:0.1,w2:0.1').script) // 3 ticks each
  input.start(0)
  const taken = []
  for (let seq = 0; seq < 10; seq++) {
    input.sample(seq)
    taken.push(input.takeEmote())
  }
  assert.deepEqual(taken, [null, null, null, 'wave', null, null, 'pushups', null, null, null])
  assert.throws(() => parseDebugParams('?debug&script=3:1'), /script step/)
})

test('a script does nothing until start() and stands still after its last step', () => {
  const input = createScriptedInput(parseDebugParams('?debug&script=w:0.1').script) // 3 ticks
  assert.equal(input.sample(0).forward, false, 'not started')
  input.start()
  assert.deepEqual([1, 2, 3, 4, 5].map((seq) => input.sample(seq).forward), [true, true, true, false, false])
  assert.equal(input.done(), true)
})

test('a script starts facing the yaw it is started with (the yaw of the spawn point)', () => {
  const input = createScriptedInput(parseDebugParams('?debug&script=w:0.1').script)
  input.start(Math.PI)
  assert.equal(input.sample(0).yaw, Math.PI)
  assert.equal(input.getYaw(), Math.PI)
})

test('snapshots have exactly the fields of the real input, and carry the seq they were asked for', () => {
  const { snapshots } = play('w:1', 2)
  assert.deepEqual(snapshots[1], { seq: 1, forward: true, backward: false, left: false, right: false, yaw: 0, reset: false, jump: false })
})

test('q turns left (yaw grows), e turns right (yaw wraps below zero into [0, 2*PI))', () => {
  const left = play('q:1', TICK_RATE_HZ)
  assert.ok(Math.abs(left.input.getYaw() - TURN_RATE) < 1e-9, 'one second of q is TURN_RATE radians')
  assert.equal(left.snapshots.at(-1).yaw, left.input.getYaw(), 'the camera yaw is the sampled yaw')

  const right = play('e:1', TICK_RATE_HZ)
  assert.ok(Math.abs(right.input.getYaw() - (2 * Math.PI - TURN_RATE)) < 1e-9)
  assert.equal(right.input.getPitch(), 0)
})

test('r presses reset, and j jumps, on the first tick of its step only', () => {
  const { snapshots } = play('w:0.1,r:0.1', 6)
  assert.deepEqual(snapshots.map((s) => s.reset), [false, false, false, true, false, false])
  const jumps = play('w:0.1,wj:0.1', 6).snapshots
  assert.deepEqual(jumps.map((s) => s.jump), [false, false, false, true, false, false])
  assert.equal(jumps[4].forward, true, 'the rest of the step still walks')
})

test('a scripted walk drives the real predictor: forward at yaw 0 moves along +Z, r returns to the spawn', async () => {
  await initRapier()
  const world = createPhysicsWorld()
  const spawn = { x: 1, y: SPAWN_HEIGHT, z: -2 }
  const character = createCharacter(world, spawn.x, spawn.y, spawn.z)
  const body = character.body
  const predictor = createPredictor({ world, character, spawn })
  const input = createScriptedInput(parseDebugParams('?debug&script=w:1,r:0').script)
  input.start()

  for (let seq = 0; seq < TICK_RATE_HZ; seq++) predictor.step(input.sample(seq))
  const walked = body.translation()
  assert.ok(Math.abs(walked.x - spawn.x) < 1e-3, 'no sideways drift')
  // One second at top speed, minus the distance lost while accelerating.
  assert.ok(walked.z - spawn.z > 0.8 * MOVEMENT_SPEED && walked.z - spawn.z <= MOVEMENT_SPEED, `walked ${walked.z - spawn.z}`)

  const teleported = predictor.step(input.sample(TICK_RATE_HZ))
  assert.equal(teleported, true, 'the reset tick reports a teleport')
  assert.ok(Math.abs(body.translation().z - spawn.z) < 0.5, 'back at the spawn point')
  world.free()
})
