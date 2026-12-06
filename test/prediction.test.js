// Tests for client-side prediction and ack-based reconciliation
// (src/client/prediction.js) using real Rapier worlds: a "server" world and
// a "client" world fed the same inputs, exactly as in the game.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { initRapier, createPhysicsWorld, createCharacter, getCharacterState, setCharacterState } from '../src/shared/physics.js'
import { applyMovementInput } from '../src/shared/movement.js'
import { applyPlayerInput, settleAfterStep } from '../src/shared/rules.js'
import { createEmptyInput } from '../src/shared/input.js'
import { createPredictor } from '../src/client/prediction.js'
import { SPAWN_HEIGHT, RECONCILE_POSITION_EPSILON, PREDICTION_HISTORY_MAX } from '../src/shared/constants.js'

before(async () => { await initRapier() })

const input = (seq, overrides = {}) => ({ ...createEmptyInput(seq), seq, ...overrides })

function makeClient() {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 0, SPAWN_HEIGHT, 0)
  return { world, character, body: character.body, predictor: createPredictor({ world, character }) }
}

function makeServer() {
  const world = createPhysicsWorld()
  const character = createCharacter(world, 0, SPAWN_HEIGHT, 0)
  const apply = (inp) => { applyMovementInput(character, inp); world.step(); return getCharacterState(character) }
  return { world, character, body: character.body, apply }
}

test('with nothing to compare against (ack = -1), reconcile does nothing', () => {
  const c = makeClient()
  c.predictor.step(input(0))
  const before = getCharacterState(c.character)
  assert.equal(c.predictor.reconcile({ x: 9, y: 9, z: 9, vx: 0, vy: 0, vz: 0 }, -1), null)
  assert.deepEqual(getCharacterState(c.character), before)
  assert.equal(c.predictor.pending, 1, 'history kept until the server acks')
})

test('on an ideal link the server result for each acked input matches the prediction bit-for-bit', () => {
  const c = makeClient()
  const s = makeServer()
  const script = (seq) => input(seq, { forward: seq < 60, right: seq >= 20 && seq < 45, yaw: seq * 0.03 })
  // Server lags by 2 ticks (a short network delay) and acks every 3rd tick.
  const serverStates = []
  for (let seq = 0; seq < 90; seq++) {
    c.predictor.step(script(seq))
    if (seq >= 2) {
      const state = s.apply(script(seq - 2))
      if ((seq - 2) % 3 === 0) serverStates.push({ ack: seq - 2, state })
    }
    while (serverStates.length > 0) {
      const { ack, state } = serverStates.shift()
      assert.equal(c.predictor.reconcile(state, ack), null, `correction at ack ${ack}`)
    }
  }
  assert.equal(c.predictor.stats.corrections, 0)
  assert.equal(c.predictor.stats.largestMismatch, 0, 'identical code and inputs give identical floats')
  assert.ok(c.predictor.pending <= 3, `only unacked ticks remain (${c.predictor.pending})`)
})

test('a divergence is corrected by rewinding to the server state and replaying later inputs', () => {
  const c = makeClient()
  const s = makeServer()
  for (let seq = 0; seq < 10; seq++) {
    c.predictor.step(input(seq, { forward: true }))
    s.apply(input(seq, { forward: true }))
  }
  // The server disagrees about seq 4: something (another player) shoved us +2 on x.
  const authority = { ...s.apply(input(4, { forward: true })), x: c.body.translation().x + 2 }
  const correction = c.predictor.reconcile(authority, 4)
  assert.ok(correction, 'a correction was needed')
  assert.ok(Math.abs(correction.dx - 2) < 0.05, `present shifted by ~2 on x, got ${correction.dx}`)
  assert.ok(correction.mismatch > RECONCILE_POSITION_EPSILON)
  assert.equal(c.predictor.stats.corrections, 1)
  assert.equal(c.predictor.pending, 5, 'inputs 5..9 remain pending after the acked one is settled')

  // Reference: what a client that had been at `authority` after seq 4 would predict for seq 5..9.
  const ref = makeServer()
  setCharacterState(ref.character, authority)
  let expected
  for (let seq = 5; seq < 10; seq++) expected = ref.apply(input(seq, { forward: true }))
  assert.deepEqual(getCharacterState(c.character), expected, 'replay reproduces the reference exactly')
})

test('a server state at the predicted position but with another velocity is corrected too', () => {
  // A held input at the top of a jump does this: a whole tick of gravity more
  // on the server, a tenth of a millimetre of movement. Left alone, the
  // difference would grow until a later comparison found it.
  const c = makeClient()
  const s = makeServer()
  let at4
  for (let seq = 0; seq < 10; seq++) {
    c.predictor.step(input(seq, { forward: true }))
    const state = s.apply(input(seq, { forward: true }))
    if (seq === 4) at4 = state
  }
  const authority = { ...at4, vx: at4.vx + 1 }
  const correction = c.predictor.reconcile(authority, 4)
  assert.ok(correction, 'a correction was needed')
  assert.equal(correction.mismatch, 0, 'the positions were the same')
  const ref = makeServer()
  setCharacterState(ref.character, authority)
  let expected
  for (let seq = 5; seq < 10; seq++) expected = ref.apply(input(seq, { forward: true }))
  assert.deepEqual(getCharacterState(c.character), expected, 'replayed from the server velocity')
})

test('history entries older than the ack are discarded; an ack we no longer hold is ignored', () => {
  const c = makeClient()
  for (let seq = 0; seq < PREDICTION_HISTORY_MAX + 10; seq++) c.predictor.step(input(seq))
  assert.equal(c.predictor.pending, PREDICTION_HISTORY_MAX, 'history is bounded')
  const before = getCharacterState(c.character)
  assert.equal(c.predictor.reconcile({ x: 50, y: 50, z: 50, vx: 0, vy: 0, vz: 0 }, 3), null, 'seq 3 fell off the history')
  assert.deepEqual(getCharacterState(c.character), before)
  // A later ack we do hold culls everything before it.
  const ackSeq = PREDICTION_HISTORY_MAX + 5
  c.predictor.reconcile(getCharacterState(c.character), ackSeq)
  assert.equal(c.predictor.pending, PREDICTION_HISTORY_MAX + 10 - ackSeq - 1)
})

test('a predicted reset matches the server exactly, so pressing R causes no correction', () => {
  const c = makeClient()
  const s = makeServer()
  const spawn = { x: 1.5, y: SPAWN_HEIGHT, z: -2.5 }
  c.predictor.setSpawn(spawn)
  const script = (seq) => input(seq, { forward: true, yaw: 0.4, reset: seq === 12 })
  for (let seq = 0; seq < 30; seq++) {
    c.predictor.step(script(seq))
    // Server lags by 3 ticks and applies the same rules.
    if (seq >= 3) {
      const sseq = seq - 3
      applyPlayerInput(s.character, script(sseq), spawn); s.world.step(); settleAfterStep(s.character, spawn)
      if (sseq % 3 === 0) assert.equal(c.predictor.reconcile(getCharacterState(s.character), sseq), null, `correction at ack ${sseq}`)
    }
    if (seq === 12) {
      const t = c.body.translation()
      assert.ok(Math.abs(t.x - spawn.x) < 0.5 && Math.abs(t.z - spawn.z) < 0.5, 'the local player respawned at once')
    }
  }
  assert.equal(c.predictor.stats.corrections, 0)
})

test('reset() forgets all predictions', () => {
  const c = makeClient()
  for (let seq = 0; seq < 5; seq++) c.predictor.step(input(seq))
  c.predictor.reset()
  assert.equal(c.predictor.pending, 0)
})
