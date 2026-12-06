// The server must accept exactly the documented client messages and nothing
// else: a malformed message is dropped, never applied and never fatal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseClientMessage, buildInputMessage, buildWelcomeMessage, buildStateMessage, stateMessageEncoder, MSG,
  EMOTES, buildEmoteMessage, buildEmoteRelayMessage,
} from '../src/shared/protocol.js'

const validInput = { type: 'input', seq: 7, forward: true, backward: false, left: false, right: true, yaw: 1.5, reset: false, jump: false }

test('a well-formed input message round-trips through the builder and parser', () => {
  const parsed = parseClientMessage(JSON.stringify(buildInputMessage(validInput)))
  assert.deepEqual(parsed, validInput)
})

test('missing booleans become false; only literal true counts as true', () => {
  const parsed = parseClientMessage(JSON.stringify({ type: 'input', seq: 1, yaw: 0, forward: 'true', right: 1 }))
  assert.deepEqual(parsed, { type: MSG.INPUT, seq: 1, forward: false, backward: false, left: false, right: false, yaw: 0, reset: false, jump: false })
})

test('reset and jump are accepted only when literally true', () => {
  for (const flag of ['reset', 'jump']) {
    assert.equal(parseClientMessage(JSON.stringify({ ...validInput, [flag]: true }))[flag], true)
    assert.equal(parseClientMessage(JSON.stringify({ ...validInput, [flag]: 1 }))[flag], false)
    assert.equal(parseClientMessage(JSON.stringify({ ...validInput, [flag]: 'true' }))[flag], false)
  }
})

test('inputs with a bad seq are rejected', () => {
  for (const seq of [-1, 1.5, '3', null, undefined, Number.MAX_SAFE_INTEGER + 2, NaN]) {
    assert.equal(parseClientMessage(JSON.stringify({ ...validInput, seq })), null, `seq ${String(seq)}`)
  }
})

test('inputs with a non-finite or non-numeric yaw are rejected', () => {
  for (const yaw of ['1', null, Infinity, -Infinity, NaN, {}]) {
    assert.equal(parseClientMessage(JSON.stringify({ ...validInput, yaw })), null, `yaw ${String(yaw)}`)
  }
})

test('pings need a finite numeric timestamp', () => {
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'ping', t: 12.5 })), { type: MSG.PING, t: 12.5 })
  assert.equal(parseClientMessage(JSON.stringify({ type: 'ping', t: 'now' })), null)
  assert.equal(parseClientMessage(JSON.stringify({ type: 'ping' })), null)
})

test('an emote is accepted only with a known id, and carries nothing else', () => {
  assert.deepEqual(EMOTES, ['wave', 'pushups'])
  for (const emote of EMOTES) {
    assert.deepEqual(parseClientMessage(JSON.stringify(buildEmoteMessage(emote))), { type: MSG.EMOTE, emote })
  }
  assert.deepEqual(parseClientMessage(JSON.stringify({ type: 'emote', emote: 'wave', playerId: 9, serverTime: 1 })), { type: MSG.EMOTE, emote: 'wave' })
  for (const emote of ['dance', 'WAVE', '', 1, null, ['wave'], { wave: true }, undefined, 'constructor']) {
    assert.equal(parseClientMessage(JSON.stringify({ type: 'emote', emote })), null, `emote ${JSON.stringify(emote)}`)
  }
})

test('the relayed emote names the player and the server time it started', () => {
  assert.deepEqual(buildEmoteRelayMessage({ playerId: 4, emote: 'pushups', serverTime: 12.5 }), { type: 'emote', playerId: 4, emote: 'pushups', serverTime: 12.5 })
})

test('non-JSON, non-objects and unknown types are rejected without throwing', () => {
  for (const raw of ['not json', '42', 'null', '"input"', '[]', JSON.stringify({ type: 'teleport', x: 0 }), JSON.stringify({})]) {
    assert.equal(parseClientMessage(raw), null, raw)
  }
})

test('the welcome carries the player with its colour and skin tone, the roster, the server time at which the day started and the level', () => {
  const welcome = {
    playerId: 3, color: '#00FFFF', skin: '#a07e56', spawn: { x: 1, y: 2, z: -3 },
    players: [{ playerId: 1, color: '#FF0000', skin: '#292420' }], dayStart: 1234.5,
    level: { name: 'testyard', hash: '0badc0de' },
  }
  assert.deepEqual(JSON.parse(JSON.stringify(buildWelcomeMessage(welcome))), { type: 'welcome', ...welcome })
})

test('only the name and the hash of a level go on the wire, never its geometry', () => {
  const level = { name: 'testyard', hash: '0badc0de', vertices: new Float32Array(900), indices: new Uint32Array(900), spawns: [] }
  const message = buildWelcomeMessage({ playerId: 1, color: '#fff', spawn: { x: 0, y: 0, z: 0 }, players: [], dayStart: 0, level })
  assert.deepEqual(message.level, { name: 'testyard', hash: '0badc0de' })
})

test('the state encoder gives byte for byte the message JSON.stringify would, for every ack', () => {
  const shared = { tick: 42, serverTime: 1234.5678, players: { 1: { x: 1.5, y: 1.02, z: -3, vx: 0, vy: -0.25, vz: 6, yaw: 3.14 }, 7: { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0 } },
    ball: { x: 0, y: 0.11, z: 2, vx: 3.5, vy: 0, vz: -1, qx: 0, qy: 0.6, qz: 0, qw: 0.8, wx: 1, wy: 0, wz: 2, air: false } }
  const encode = stateMessageEncoder(shared)
  for (const ack of [-1, 0, 17, 123456]) {
    assert.equal(encode(ack), JSON.stringify(buildStateMessage({ ...shared, ack })))
  }
  const empty = { tick: 0, serverTime: 0, players: {}, ball: shared.ball }
  assert.equal(stateMessageEncoder(empty)(-1), JSON.stringify(buildStateMessage({ ...empty, ack: -1 })))
  assert.deepEqual(JSON.parse(encode(5)).ball, shared.ball, 'the ball goes out as it came in')
})
