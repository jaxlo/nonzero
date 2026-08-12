// End-to-end smoke test for the multiplayer server.
// Spins up two WebSocket clients, confirms each gets a welcome with a unique
// id + color, that state broadcasts list both players, and that sending input
// actually moves a player's authoritative position.

import WebSocket from 'ws'

const URL = 'ws://localhost:8787'

function makeClient(name) {
  const ws = new WebSocket(URL)
  const state = { name, id: null, color: null, states: [], welcome: null }
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString())
    if (msg.type === 'welcome') {
      state.welcome = msg
      state.id = msg.playerId
      state.color = msg.color
    } else if (msg.type === 'state') {
      state.states.push(msg)
    }
  })
  ws.on('open', () => console.log(`[${name}] connected`))
  return { ws, state }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const a = makeClient('A')
const b = makeClient('B')

// Wait for both welcomes.
await Promise.all([
  new Promise((res) => a.ws.on('message', function w(m) {
    if (JSON.parse(m.toString()).type === 'welcome') { a.ws.off('message', w); res() }
  })),
  new Promise((res) => b.ws.on('message', function w(m) {
    if (JSON.parse(m.toString()).type === 'welcome') { b.ws.off('message', w); res() }
  })),
])

console.log(`[A] welcome id=${a.state.id} color=${a.state.color}`)
console.log(`[B] welcome id=${b.state.id} color=${b.state.color}`)

let failures = 0
function check(label, cond) {
  console.log(`${cond ? '  ok:  ' : '  FAIL:'} ${label}`)
  if (!cond) failures++
}

check('A and B have distinct ids', a.state.id !== b.state.id)
check('A and B have distinct colors', a.state.color !== b.state.color)
check('colors are valid hex', /^#[0-9a-f]{6}$/i.test(a.state.color) && /^#[0-9a-f]{6}$/i.test(b.state.color))
check('welcome includes spawnX', typeof a.state.welcome.spawnX === 'number' && typeof b.state.welcome.spawnX === 'number')
check('welcome includes spawnZ', typeof a.state.welcome.spawnZ === 'number' && typeof b.state.welcome.spawnZ === 'number')

// Send forward input from client A repeatedly.
function sendInput(client, forward) {
  client.ws.send(JSON.stringify({
    type: 'input', playerId: client.state.id, tick: 0,
    forward, backward: false, left: false, right: false,
    yaw: 0, timestamp: performance.now() / 1000,
  }))
}

// Hold forward for ~0.8s, sending at ~10Hz.
for (let i = 0; i < 8; i++) {
  sendInput(a, true)
  await sleep(100)
}

// Let the server broadcast a couple more states.
await sleep(300)

// Find A's latest position across received states.
function latestSelfPos(client) {
  let pos = null
  for (const s of client.state.states) {
    const me = s.players?.[client.state.id]
    if (me) pos = me
  }
  return pos
}

const aPos = latestSelfPos(a)
console.log(`[A] latest self pos =`, aPos)
check('A received states', a.state.states.length > 0)
check('A appears in state', !!aPos)
check('A moved forward (z increased from spawn-ish)', aPos && aPos.z > 0.5)
check('state includes velocity (vx,vy,vz)',
  aPos && typeof aPos.vx === 'number' && typeof aPos.vy === 'number' && typeof aPos.vz === 'number')
check('state includes tick',
  a.state.states.some((s) => typeof s.tick === 'number'))

// B should also see A in its state.
const bSeesA = b.state.states.some((s) => s.players?.[a.state.id])
check('B sees A in state', bSeesA)
const bSeesSelf = b.state.states.some((s) => s.players?.[b.state.id])
check('B sees itself in state', bSeesSelf)

// Disconnect B; A should receive a playerLeft for B.
const leftP = new Promise((res) => a.ws.on('message', function w(m) {
  const msg = JSON.parse(m.toString())
  if (msg.type === 'playerLeft' && msg.playerId === b.state.id) { a.ws.off('message', w); res(true) }
}))
b.ws.close()
check('A receives playerLeft for B', await Promise.race([leftP.then(() => true), sleep(1500).then(() => false)]))

// After B leaves, A's state should no longer include B.
await sleep(400)
const aStillSeesB = a.state.states.slice(-3).some((s) => s.players?.[b.state.id])
check('A no longer sees B in state after B left', !aStillSeesB)

a.ws.close()
await sleep(200)
console.log(`\n${failures === 0 ? 'ALL PASS' : failures + ' FAILURES'}`)
process.exit(failures === 0 ? 0 : 1)
