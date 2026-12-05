// End-to-end tests of the game server, started IN-PROCESS on a free port.
//
// This replaces the old scripts/smoke-multiplayer.mjs, which needed a server
// started by hand in another terminal. Because the game, the loop and the
// network layer are separate modules, the test can assemble them exactly as
// src/server/index.js does and tear them down again afterwards.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { WebSocketServer } from 'ws'
import { createGame } from '../src/server/game.js'
import { attachGameNetwork } from '../src/server/network.js'
import { startGameLoop } from '../src/server/loop.js'
import { WS_PATH, MAX_CLIENT_MESSAGE_BYTES } from '../src/shared/constants.js'
import { connectTestClient } from './helpers/ws-client.js'

let game, wss, stopLoop, detach, baseUrl

before(async () => {
  game = await createGame()
  // port 0 asks the OS for any free port, so tests never collide with a dev server.
  wss = new WebSocketServer({ port: 0, path: WS_PATH, maxPayload: MAX_CLIENT_MESSAGE_BYTES })
  await new Promise((resolve) => wss.once('listening', resolve))
  // A short heartbeat so the dead-connection test finishes quickly.
  detach = attachGameNetwork(wss, game, { heartbeatMs: 150 })
  stopLoop = startGameLoop(game)
  baseUrl = `ws://127.0.0.1:${wss.address().port}`
})

after(async () => {
  stopLoop()
  detach()
  await new Promise((resolve) => wss.close(resolve))
  game.destroy()
})

const connect = (path = WS_PATH, options) => connectTestClient(baseUrl + path, options)

/** Connect and wait for the welcome; returns the client plus its welcome. */
async function join() {
  const client = connect()
  const welcome = client.nextOfType('welcome')
  await client.opened
  return { client, welcome: await welcome }
}

const inputMessage = (playerId, keys, yaw = 0) => ({
  type: 'input', playerId, tick: 0,
  forward: false, backward: false, left: false, right: false, ...keys, yaw,
})

test('each client is welcomed with a unique id, a unique color and a spawn point', async () => {
  const a = await join()
  const b = await join()
  try {
    assert.notEqual(a.welcome.playerId, b.welcome.playerId)
    assert.notEqual(a.welcome.color, b.welcome.color)
    for (const w of [a.welcome, b.welcome]) {
      assert.match(w.color, /^#[0-9a-f]{6}$/i)
      assert.equal(typeof w.spawnX, 'number')
      assert.equal(typeof w.spawnZ, 'number')
    }
  } finally {
    a.client.close(); b.client.close()
    await Promise.all([a.client.closed, b.client.closed])
  }
})

test('state broadcasts carry every player with position, velocity, yaw and the server tick', async () => {
  const a = await join()
  const b = await join()
  try {
    // Wait for a state that already includes B (B joined after A's first states).
    const state = await a.client.next(
      (m) => m.type === 'state' && m.players[b.welcome.playerId] !== undefined, 'state with both players')
    assert.equal(typeof state.tick, 'number')
    assert.equal(typeof state.serverTime, 'number')
    for (const id of [a.welcome.playerId, b.welcome.playerId]) {
      const p = state.players[id]
      for (const field of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'rotY']) assert.equal(typeof p[field], 'number', field)
      assert.match(p.color, /^#[0-9a-f]{6}$/i)
    }
  } finally {
    a.client.close(); b.client.close()
    await Promise.all([a.client.closed, b.client.closed])
  }
})

test('holding forward moves the player along +Z on the server', async () => {
  const { client, welcome } = await join()
  try {
    const first = await client.nextOfType('state')
    const startZ = first.players[welcome.playerId].z
    // Send "W held" for roughly half a second at the client's 10Hz send rate.
    for (let i = 0; i < 5; i++) {
      client.send(inputMessage(welcome.playerId, { forward: true }))
      await new Promise((r) => setTimeout(r, 100))
    }
    const later = await client.nextOfType('state')
    assert.ok(later.players[welcome.playerId].z > startZ + 0.5,
      `expected z to grow from ${startZ}, got ${later.players[welcome.playerId].z}`)
  } finally {
    client.close(); await client.closed
  }
})

test('when a client disconnects the others get playerLeft and later states omit it', async () => {
  const a = await join()
  const b = await join()
  try {
    const left = a.client.next((m) => m.type === 'playerLeft' && m.playerId === b.welcome.playerId, 'playerLeft for B')
    b.client.close()
    await left
    const state = await a.client.nextOfType('state')
    assert.equal(state.players[b.welcome.playerId], undefined)
    assert.ok(state.players[a.welcome.playerId], 'A is still present')
  } finally {
    a.client.close(); await a.client.closed
  }
})

test('malformed JSON and unknown message types are ignored, not fatal', async () => {
  const { client } = await join()
  try {
    client.ws.send('this is not json')
    client.send({ type: 'no-such-type' })
    client.send({ type: 'input', yaw: 'NaN please' }) // non-numeric yaw must be dropped, not applied
    const state = await client.nextOfType('state')
    assert.ok(state, 'server still broadcasting')
  } finally {
    client.close(); await client.closed
  }
})

test('a message larger than MAX_CLIENT_MESSAGE_BYTES closes the connection with 1009', async () => {
  const { client } = await join()
  client.ws.send('x'.repeat(MAX_CLIENT_MESSAGE_BYTES + 1))
  const { code } = await client.closed
  assert.equal(code, 1009) // RFC 6455: "message too big"
})

test('an upgrade on any path other than WS_PATH is refused', async () => {
  const client = connect('/not-the-game')
  await assert.rejects(client.opened, /Unexpected server response: 400/)
})

test('a client that never answers pings is terminated by the heartbeat', async () => {
  // ws answers pings automatically; autoPong:false simulates a frozen peer.
  const client = connect(WS_PATH, { autoPong: false })
  await client.opened
  const { code } = await client.closed
  assert.equal(code, 1006) // abnormal closure: the server dropped the TCP connection
})
