// The server must accept exactly the documented client messages and nothing
// else: a malformed message is dropped, never applied and never fatal.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseClientMessage, buildInputMessage, buildWelcomeMessage, MSG } from '../src/shared/protocol.js'

const validInput = { type: 'input', seq: 7, forward: true, backward: false, left: false, right: true, yaw: 1.5, reset: false }

test('a well-formed input message round-trips through the builder and parser', () => {
  const parsed = parseClientMessage(JSON.stringify(buildInputMessage(validInput)))
  assert.deepEqual(parsed, validInput)
})

test('missing booleans become false; only literal true counts as true', () => {
  const parsed = parseClientMessage(JSON.stringify({ type: 'input', seq: 1, yaw: 0, forward: 'true', right: 1 }))
  assert.deepEqual(parsed, { type: MSG.INPUT, seq: 1, forward: false, backward: false, left: false, right: false, yaw: 0, reset: false })
})

test('reset is accepted only when literally true', () => {
  assert.equal(parseClientMessage(JSON.stringify({ ...validInput, reset: true })).reset, true)
  assert.equal(parseClientMessage(JSON.stringify({ ...validInput, reset: 1 })).reset, false)
  assert.equal(parseClientMessage(JSON.stringify({ ...validInput, reset: 'true' })).reset, false)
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

test('non-JSON, non-objects and unknown types are rejected without throwing', () => {
  for (const raw of ['not json', '42', 'null', '"input"', '[]', JSON.stringify({ type: 'teleport', x: 0 }), JSON.stringify({})]) {
    assert.equal(parseClientMessage(raw), null, raw)
  }
})

test('the welcome carries the player, the roster and the server time at which the day started', () => {
  const welcome = { playerId: 3, color: '#00FFFF', spawn: { x: 1, y: 2, z: -3 }, players: [{ playerId: 1, color: '#FF0000' }], dayStart: 1234.5 }
  assert.deepEqual(JSON.parse(JSON.stringify(buildWelcomeMessage(welcome))), { type: 'welcome', ...welcome })
})
