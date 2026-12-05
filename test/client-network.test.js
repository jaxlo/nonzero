// The client must pick ws:// for http pages and wss:// for https pages; a
// mismatch can never connect. This is the regression test for the bug that
// made `npm run dev` unable to reach the game server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deriveWebSocketUrl } from '../src/client/network.js'
import { WS_PATH } from '../src/shared/constants.js'

test('an http page connects with ws:// to the same host', () => {
  assert.equal(deriveWebSocketUrl({ protocol: 'http:', host: 'localhost:5173' }), `ws://localhost:5173${WS_PATH}`)
})

test('an https page connects with wss:// to the same host', () => {
  assert.equal(deriveWebSocketUrl({ protocol: 'https:', host: 'example.com' }), `wss://example.com${WS_PATH}`)
})

test('VITE_WS_URL overrides the derivation entirely', () => {
  assert.equal(deriveWebSocketUrl({ protocol: 'http:', host: 'localhost:5173' }, 'wss://game.example.com/ws'), 'wss://game.example.com/ws')
})
