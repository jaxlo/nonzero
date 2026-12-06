// End-to-end tests of the game server, started IN-PROCESS on a free port.
//
// Because the game, the loop and the network layer are separate modules, the
// test can assemble them exactly as src/server/index.js does and tear them
// down again afterwards.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { WebSocketServer } from 'ws'
import { createGame } from '../src/server/game.js'
import { dayFraction, directionalLight } from '../src/shared/daytime.js'
import { attachGameNetwork } from '../src/server/network.js'
import { startGameLoop } from '../src/server/loop.js'
import { WS_PATH, MAX_CLIENT_MESSAGE_BYTES, MOVEMENT_SPEED, SKIN_TONES, SPAWN_HEIGHT } from '../src/shared/constants.js'
import { EMOTE_MIN_INTERVAL } from '../src/shared/protocol.js'
import { connectTestClient } from './helpers/ws-client.js'

let game, wss, stopLoop, detach, baseUrl

before(async () => {
  game = await createGame({ log: () => {} })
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

async function leave(...joined) {
  for (const j of joined) j.client.close()
  await Promise.all(joined.map((j) => j.client.closed))
}

const inputMessage = (seq, keys = {}, yaw = 0) =>
  ({ type: 'input', seq, forward: false, backward: false, left: false, right: false, ...keys, yaw })

test('each client is welcomed with a unique id, a unique color, a skin tone, a spawn point, the roster, the start of the day and the level', async () => {
  const a = await join()
  const b = await join()
  try {
    assert.notEqual(a.welcome.playerId, b.welcome.playerId)
    assert.notEqual(a.welcome.color, b.welcome.color)
    for (const w of [a.welcome, b.welcome]) {
      assert.match(w.color, /^#[0-9a-f]{6}$/i)
      assert.ok(SKIN_TONES.includes(w.skin), `skin ${w.skin}`)
      assert.equal(typeof w.spawn.x, 'number')
      assert.equal(w.spawn.y, SPAWN_HEIGHT)
      assert.equal(typeof w.spawn.z, 'number')
    }
    // The start of the day is one moment on the server's clock: every client
    // is told the same number, and it lies before any state's serverTime.
    assert.ok(Number.isFinite(a.welcome.dayStart), `dayStart is ${a.welcome.dayStart}`)
    assert.equal(a.welcome.dayStart, game.dayStart)
    assert.equal(b.welcome.dayStart, a.welcome.dayStart)
    assert.ok((await a.client.nextOfType('state')).serverTime > a.welcome.dayStart, 'the day started before now')
    // Which level the server simulates on. This game was created without one,
    // so it is the flat floor, which has a name and a fixed word for a hash.
    assert.deepEqual(a.welcome.level, { name: 'flat-floor', hash: 'built-in' })
    assert.deepEqual(b.welcome.level, a.welcome.level)
    assert.deepEqual(a.welcome.players, [], 'A was first: nobody else present')
    assert.deepEqual(b.welcome.players, [{ playerId: a.welcome.playerId, color: a.welcome.color, skin: a.welcome.skin, emote: null }], 'B sees A in the roster')
  } finally {
    await leave(a, b)
  }
})

test('a new server opens in morning light, not at the dawn hand-over where the light is 0', async () => {
  const fresh = await createGame({ now: () => 500, log: () => {} })
  const fraction = dayFraction(500, fresh.dayStart)
  assert.ok(Math.abs(fraction - 0.1) < 1e-9, `day fraction ${fraction}`)
  assert.equal(directionalLight(fraction).intensity, 1)
})

test('existing players are told about a newcomer with playerJoined', async () => {
  const a = await join()
  const joined = a.client.nextOfType('playerJoined')
  const b = await join()
  try {
    assert.deepEqual(await joined, { type: 'playerJoined', playerId: b.welcome.playerId, color: b.welcome.color, skin: b.welcome.skin })
  } finally {
    await leave(a, b)
  }
})

test('state broadcasts carry every player with position, velocity and yaw, plus tick, time and ack', async () => {
  const a = await join()
  const b = await join()
  try {
    const state = await a.client.next(
      (m) => m.type === 'state' && m.players[b.welcome.playerId] !== undefined, 'state with both players')
    assert.equal(typeof state.tick, 'number')
    assert.equal(typeof state.serverTime, 'number')
    assert.equal(state.ack, -1, 'A has sent no input yet')
    for (const id of [a.welcome.playerId, b.welcome.playerId]) {
      const p = state.players[id]
      for (const field of ['x', 'y', 'z', 'vx', 'vy', 'vz', 'yaw']) assert.equal(typeof p[field], 'number', field)
      assert.equal(p.color, undefined, 'color travels in roster messages, not in every state')
    }
  } finally {
    await leave(a, b)
  }
})

test('inputs move the player at a bounded speed and are acknowledged by seq', async () => {
  const { client, welcome } = await join()
  try {
    const first = await client.nextOfType('state')
    const start = first.players[welcome.playerId]
    const t0 = first.serverTime
    // One input per tick for half a second, as the real client does.
    const lastSeq = 14
    for (let seq = 0; seq <= lastSeq; seq++) {
      client.send(inputMessage(seq, { forward: true }))
      await new Promise((r) => setTimeout(r, 1000 / 30))
    }
    const acked = await client.next((m) => m.type === 'state' && m.ack === lastSeq, `ack ${lastSeq}`)
    const me = acked.players[welcome.playerId]
    const distance = Math.hypot(me.x - start.x, me.z - start.z)
    const elapsed = acked.serverTime - t0
    assert.ok(me.z > start.z + 0.5, `moved along +Z (${start.z} -> ${me.z})`)
    assert.ok(distance <= MOVEMENT_SPEED * elapsed * 1.05, `${distance} units in ${elapsed}s exceeds MOVEMENT_SPEED`)
    assert.ok(Math.hypot(me.vx, me.vz) <= MOVEMENT_SPEED + 1e-6, 'speed is capped')
  } finally {
    await leave({ client })
  }
})

test('an input with reset puts the player back at its spawn point', async () => {
  const { client, welcome } = await join()
  try {
    let seq = 0
    for (; seq < 20; seq++) { // walk away for two thirds of a second
      client.send(inputMessage(seq, { forward: true }))
      await new Promise((r) => setTimeout(r, 1000 / 30))
    }
    const away = await client.next((m) => m.type === 'state' && m.ack >= 15, 'walked')
    assert.ok(Math.hypot(away.players[welcome.playerId].x - welcome.spawn.x, away.players[welcome.playerId].z - welcome.spawn.z) > 2)

    client.send({ ...inputMessage(seq, {}), reset: true })
    const resetSeq = seq++
    client.send(inputMessage(seq++, {})) // fills the queue so the reset is applied
    const back = await client.next((m) => m.type === 'state' && m.ack >= resetSeq, 'reset acked')
    const me = back.players[welcome.playerId]
    assert.ok(Math.abs(me.x - welcome.spawn.x) < 1e-6 && Math.abs(me.z - welcome.spawn.z) < 1e-6, `back at spawn (${me.x}, ${me.z})`)
    assert.ok(me.y <= SPAWN_HEIGHT + 1e-6, 'dropped in from spawn height')
  } finally {
    await leave({ client })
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
    await leave(a)
  }
})

test('an emote is relayed to everyone else, stamped with server time, and rate-limited per player', async () => {
  const a = await join()
  const b = await join()
  try {
    const before = await b.client.nextOfType('state')
    const relayed = b.client.nextOfType('emote')
    a.client.send({ type: 'emote', emote: 'wave' })
    // Too soon after the wave, and an unknown id: neither is relayed.
    a.client.send({ type: 'emote', emote: 'pushups' })
    a.client.send({ type: 'emote', emote: 'dance' })
    const emote = await relayed
    assert.deepEqual({ ...emote, serverTime: 0 }, { type: 'emote', playerId: a.welcome.playerId, emote: 'wave', serverTime: 0 })
    assert.ok(emote.serverTime >= before.serverTime, 'on the clock of state.serverTime')
    // Two broadcasts (about 200 ms) later, nothing else has come.
    await b.client.nextOfType('state')
    await b.client.nextOfType('state')
    assert.equal(b.client.received.filter((m) => m.type === 'emote').length, 1)
    assert.equal(a.client.received.filter((m) => m.type === 'emote').length, 0, 'not echoed to the sender')
    // After the interval the next one goes through.
    await new Promise((resolve) => setTimeout(resolve, EMOTE_MIN_INTERVAL * 1000))
    const second = b.client.nextOfType('emote')
    a.client.send({ type: 'emote', emote: 'pushups' })
    assert.equal((await second).emote, 'pushups')
  } finally {
    await leave(a, b)
  }
})

test('someone who joins later learns of an emote under way from the roster, until its player moves', async () => {
  const a = await join()
  const others = []
  try {
    await a.client.nextOfType('state')
    a.client.send({ type: 'emote', emote: 'pushups' })
    await a.client.nextOfType('state')
    others.push(await join())
    const entry = others[0].welcome.players.find((p) => p.playerId === a.welcome.playerId)
    assert.equal(entry.emote.emote, 'pushups')
    assert.ok(Number.isFinite(entry.emote.serverTime), 'stamped on the server clock')

    // A walks for a second, well past EMOTE_START_WINDOW: the push-ups are over.
    for (let seq = 0; seq < 30; seq++) {
      a.client.send(inputMessage(seq, { forward: true }))
      await new Promise((r) => setTimeout(r, 1000 / 30))
    }
    await a.client.next((m) => m.type === 'state' && m.ack === 29, 'ack 29')
    others.push(await join())
    const later = others[1].welcome.players.find((p) => p.playerId === a.welcome.playerId)
    assert.equal(later.emote, null)
  } finally {
    await leave(a, ...others)
  }
})

test('malformed JSON, unknown types and invalid inputs are ignored, not fatal', async () => {
  const { client, welcome } = await join()
  try {
    client.ws.send('this is not json')
    client.send({ type: 'no-such-type' })
    client.send({ type: 'input', seq: 'zero', yaw: 'NaN please' })
    client.send(inputMessage(0, {}, Number.NaN)) // JSON turns NaN into null: still rejected
    const state = await client.nextOfType('state')
    assert.ok(state.players[welcome.playerId], 'server still broadcasting')
    assert.equal(state.ack, -1, 'none of the garbage was accepted as an input')
  } finally {
    await leave({ client })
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
