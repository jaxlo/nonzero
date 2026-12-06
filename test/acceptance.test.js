// Whole-system acceptance test in VIRTUAL time.
//
// A real server game (src/server/game.js + network.js) and two real client
// stacks (prediction, smoothing, clock, remote interpolation) are joined by a
// simulated link with configurable delay and seeded jitter. There are no
// sockets and no timers: time advances only when the test says so, which makes
// every run deterministic and fast. The client side reproduces the logic of
// client/loop.js and client/main.js (which need a browser) step for step.
//
// What "no jitter" means here, measurably:
//   - on an ideal link the local player is never corrected;
//   - under latency and jitter, corrections are rare, at most one tick of
//     motion each, and the DRAWN player never jumps;
//   - remote players move continuously: no frozen frames, no catch-up jumps;
//   - a client hitch or a server hitch is absorbed with a few small corrections
//     and no lasting effect; input backlogs stay bounded;
//   - R respawns on both sides without a correction, and falling off the
//     world respawns without a correction;
//   - none of that depends on the floor being flat: a ramp, a kerb and a fall
//     from a ramp are predicted exactly as well;
//   - nor on the level being made of boxes: the same holds on a triangle-mesh
//     level with spawn points, which is what a baked level is;
//   - nor on the players staying on the ground: jumps, on the floor, up a
//     ramp and against a railing, are predicted exactly too, and so is
//     climbing a ladder, hanging on it, and stepping off at either end;
//   - nor on the soccer ball, which the server alone simulates: a player who
//     runs into it is never corrected, and the client draws the ball close to
//     where the server has it.
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { createGame } from '../src/server/game.js'
import { attachGameNetwork } from '../src/server/network.js'
import { initRapier, createPhysicsWorld, createCharacter, setCharacterState, FLAT_FLOOR } from '../src/shared/physics.js'
import { buildInputMessage } from '../src/shared/protocol.js'
import { createPredictor } from '../src/client/prediction.js'
import { createCorrectionSmoother, MAX_SMOOTHED_CORRECTION } from '../src/client/smoothing.js'
import { createClock } from '../src/client/clock.js'
import { createRemotePlayers } from '../src/client/remote-players.js'
import { createBallTracker } from '../src/client/ball.js'
import {
  FIXED_DT, SPAWN_HEIGHT, INTERPOLATION_DELAY, INPUT_QUEUE_MAX, INPUT_BUFFER_TARGET, MOVEMENT_SPEED, CLIMB_SPEED,
} from '../src/shared/constants.js'
import { ramp, box, STANDING, KERB_HEIGHT } from './helpers/level.js'
import { meshLevelFromBoxes } from './helpers/mesh-level.js'

before(async () => { await initRapier() })

const FRAME_DT = 1 / 60
const MAX_FRAME_DELTA = 0.1   // same guards as client/loop.js and server/loop.js
const MAX_STEPS_PER_FRAME = 5

/** Deterministic PRNG (mulberry32) so a failing run can be reproduced exactly. */
function seeded(seed) {
  let s = seed >>> 0
  return () => {
    s += 0x6D2B79F5
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** A simulated network: per-channel FIFO with base delay plus uniform jitter. */
function createLink({ time, delay, jitter, rand }) {
  const queue = [] // { at, deliver }
  const lastAt = new Map()
  return {
    send(channel, deliver) {
      const previous = lastAt.get(channel) ?? 0
      // TCP delivers in order, so a message can never overtake the one before it.
      const at = Math.max(time.t + delay + (jitter > 0 ? rand() * jitter : 0), previous)
      lastAt.set(channel, at)
      queue.push({ at, deliver })
    },
    pump() {
      queue.sort((a, b) => a.at - b.at)
      while (queue.length > 0 && queue[0].at <= time.t) queue.shift().deliver()
    },
  }
}

/** A fake ws.WebSocket as seen by the server: just what network.js touches. */
function fakeServerSocket(link, toClient) {
  const ws = new EventEmitter()
  ws.readyState = 1
  ws.send = (data) => link.send(ws, () => toClient(data))
  ws.ping = () => {}
  ws.terminate = () => { ws.readyState = 3; ws.emit('close') }
  return ws
}

/** The client as the browser runs it, minus rendering: see client/loop.js and client/main.js. */
function createSimClient(name, { time, link, serverSocket, scriptFor, level }) {
  const world = createPhysicsWorld(level)
  const character = createCharacter(world, 0, SPAWN_HEIGHT, 0)
  const body = character.body
  const predictor = createPredictor({ world, character })
  const smoother = createCorrectionSmoother()
  const clock = createClock({ now: () => time.t })
  // Nothing is drawn here: remote players only need something to hand their
  // figures to (client/avatars.js in the browser), and report where they
  // drew through drawnPositions().
  const remotes = createRemotePlayers({ createFigure: () => ({}), draw() {} }, clock)
  const ball = createBallTracker(clock)
  const c = {
    name, id: null, body, character, predictor, clock, remotes, ball,
    acc: 0, tick: 0, prevPos: { x: 0, y: SPAWN_HEIGHT, z: 0 }, lastFrame: null, drawn: null, newestServerTime: -Infinity, lastSpeed: 0,
    metrics: { maxDrawnJump: 0, maxPending: 0, frames: 0 },
  }
  const send = (msg) => link.send(c, () => serverSocket.emit('message', Buffer.from(JSON.stringify(msg))))

  c.onMessage = (json) => {
    const msg = JSON.parse(json)
    if (msg.type === 'welcome') {
      c.id = msg.playerId
      setCharacterState(character, { x: msg.spawn.x, y: msg.spawn.y, z: msg.spawn.z, vx: 0, vy: 0, vz: 0 })
      c.prevPos = { ...msg.spawn }
      c.drawn = null // the teleport to the spawn point is not a "jump"
      predictor.setSpawn(msg.spawn)
      predictor.reset()
      remotes.clear()
      ball.clear()
      for (const p of msg.players) remotes.addPlayer(p.playerId, p.color, p.skin)
    } else if (msg.type === 'playerJoined') remotes.addPlayer(msg.playerId, msg.color, msg.skin)
    else if (msg.type === 'playerLeft') remotes.removePlayer(msg.playerId)
    else if (msg.type === 'pong') clock.recordPong(msg.t)
    else if (msg.type === 'state') {
      clock.update(msg.serverTime)
      c.newestServerTime = msg.serverTime
      if (c.id === null) return
      remotes.onState(msg, c.id)
      ball.onState(msg)
      const me = msg.players[c.id]
      if (!me) return
      const correction = predictor.reconcile(me, msg.ack)
      if (correction) {
        c.prevPos.x += correction.dx; c.prevPos.y += correction.dy; c.prevPos.z += correction.dz
        smoother.absorb(correction)
      }
    }
  }

  /** One rendered frame, including any fixed ticks that are due (client/loop.js). */
  c.frame = () => {
    const frameDt = c.lastFrame === null ? FRAME_DT : Math.min(time.t - c.lastFrame, MAX_FRAME_DELTA)
    c.lastFrame = time.t
    c.acc += frameDt
    const startOfFrame = body.translation()
    const start = { x: startOfFrame.x, y: startOfFrame.y, z: startOfFrame.z }
    let steps = 0
    while (c.acc >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
      const t = body.translation()
      c.prevPos = { x: t.x, y: t.y, z: t.z }
      const input = { seq: c.tick, ...scriptFor(c.name, time.t) }
      const teleported = predictor.step(input)
      if (teleported) { const p = body.translation(); c.prevPos = { x: p.x, y: p.y, z: p.z } } // snap, as loop.js does
      if (c.id !== null) send(buildInputMessage(input))
      c.acc -= FIXED_DT
      c.tick++
      steps++
    }
    if (c.acc >= FIXED_DT) c.acc = 0
    c.metrics.maxPending = Math.max(c.metrics.maxPending, predictor.pending)

    // Draw: interpolate between the previous and current physics states, plus
    // the fading remainder of any corrections.
    const alpha = c.acc / FIXED_DT
    const cur = body.translation()
    const visual = smoother.advance(frameDt)
    const drawn = {
      x: c.prevPos.x + (cur.x - c.prevPos.x) * alpha + visual.x,
      y: c.prevPos.y + (cur.y - c.prevPos.y) * alpha + visual.y,
      z: c.prevPos.z + (cur.z - c.prevPos.z) * alpha + visual.z,
    }
    // A respawn (R, or falling out) teleports the body: an intended snap, not a jump.
    const teleported = Math.hypot(cur.x - start.x, cur.y - start.y, cur.z - start.z) > MOVEMENT_SPEED * MAX_FRAME_DELTA * 1.5
    // A jump is drawn motion beyond what the body's own velocity explains. The
    // larger of this frame's and the previous frame's speed is used, because a
    // landing stops the body within one tick while the interpolated picture is
    // still finishing the fall. For a kinematic body, linvel() is the velocity
    // Rapier derived from the last step's actual movement.
    const v = body.linvel()
    const speed = Math.hypot(v.x, v.y, v.z)
    if (c.drawn && c.id !== null && !teleported) {
      const moved = Math.hypot(drawn.x - c.drawn.x, drawn.y - c.drawn.y, drawn.z - c.drawn.z)
      const explained = Math.max(speed, c.lastSpeed) * frameDt
      c.metrics.maxDrawnJump = Math.max(c.metrics.maxDrawnJump, moved - explained)
    }
    c.lastSpeed = speed
    c.drawn = drawn
    c.metrics.frames++
    remotes.update()
  }

  return c
}

/**
 * Run a complete session: both clients connect at t=0 and the world runs for
 * `duration` seconds. `onFrame(client, t, game)` observes every client frame.
 * Returns the clients, the final server-side player states and backlog stats.
 * `level` is given to the server and to both clients; it defaults to the flat floor.
 * `spawnDraws` are the random numbers the server draws per player. The default
 * is for a level without spawn points (color, x, z, skin tone): A at x = -4,
 * B at x = +4, both at z = 0.
 */
async function runSession({
  delay = 0, jitter = 0, seed = 1, duration = 10, scriptFor, onFrame, hitches = [], level,
  spawnDraws = [0.1, 0.0, 0.5, 0.5, 0.2, 0.999, 0.5, 0.5],
}) {
  const time = { t: 0 }
  const rand = seeded(seed)
  const link = createLink({ time, delay, jitter, rand })
  let draw = 0
  const game = await createGame({ now: () => time.t, log: () => {}, random: () => spawnDraws[draw++ % spawnDraws.length], level })
  const wss = Object.assign(new EventEmitter(), { clients: new Set() })
  const detach = attachGameNetwork(wss, game, { heartbeatMs: 1e9 })

  const clients = []
  for (const name of ['A', 'B']) {
    let client
    const socket = fakeServerSocket(link, (data) => client.onMessage(data))
    client = createSimClient(name, { time, link, serverSocket: socket, scriptFor, level })
    wss.clients.add(socket)
    wss.emit('connection', socket)
    clients.push(client)
  }

  // Scheduler. Server ticks are driven like server/loop.js (accumulator with
  // the same guards) so a server hitch sheds time the same way the real loop
  // does. Client frames run at 60 Hz, deliberately not phase-aligned with ticks.
  let serverAcc = 0
  let serverLast = 0
  let nextFrame = 0.0071
  let maxServerPending = 0
  const STEP = 1 / 1200
  const inHitch = (who) => hitches.some((h) => h.who === who && time.t >= h.at && time.t < h.at + h.duration)

  while (time.t < duration) {
    time.t += STEP
    link.pump()

    if (!inHitch('server')) {
      serverAcc += Math.min(time.t - serverLast, MAX_FRAME_DELTA)
      serverLast = time.t
      let steps = 0
      while (serverAcc >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
        game.tick()
        serverAcc -= FIXED_DT
        steps++
      }
      if (serverAcc >= FIXED_DT) serverAcc = 0
      for (const p of game.players.all()) maxServerPending = Math.max(maxServerPending, p.inputs.pending)
    }

    if (time.t >= nextFrame) {
      nextFrame += FRAME_DT
      for (const c of clients) {
        if (inHitch(c.name)) continue // requestAnimationFrame does not fire; the next frame sees a long delta
        c.frame()
        if (onFrame) onFrame(c, time.t, game)
      }
    }
  }

  // Read the server's view BEFORE detaching: detach terminates the sockets,
  // which removes the players from the registry (as a real disconnect would).
  const serverPlayers = new Map()
  for (const p of game.players.all()) {
    const t = p.character.body.translation()
    serverPlayers.set(p.id, { spawn: p.spawn, position: { x: t.x, y: t.y, z: t.z } })
  }
  detach()
  game.destroy()
  return { clients, serverPlayers, maxServerPending }
}

/** Movement scripts in client time. Both players stay on the floor. */
const scripts = {
  A: (t) => ({
    forward: t >= 1 && t < 2.2,
    backward: t >= 3 && t < 4.2,
    right: t >= 4.6 && t < 5.4,
    left: t >= 7 && t < 8,
    yaw: t >= 1.5 && t < 2 ? (t - 1.5) * 2 : (t >= 2 ? 1 : 0), // turn while running
    reset: false,
  }),
  B: (t) => ({
    forward: (t >= 1 && t < 2.2) || (t >= 5.5 && t < 6.7),
    backward: t >= 3 && t < 4.2,
    right: false, left: false, yaw: 0, reset: false,
  }),
}
const scriptFor = (name, t) => scripts[name](t)

/**
 * How A sees B while B is at constant speed. B's phases are shifted by the link
 * delay and the input buffer on the server, and the clock renders 200 ms in the
 * past, so the windows are taken well inside each phase (in server time).
 */
function remoteWatcher() {
  const m = { starved: 0, samples: 0, minStep: Infinity, maxStep: 0, prev: null }
  const windows = [[1.6, 2.1], [3.6, 4.1], [6.1, 6.6]]
  return {
    metrics: m,
    onFrame(c) {
      if (c.name !== 'A' || !c.clock.isSynced()) return
      const renderTime = c.clock.serverNow() - INTERPOLATION_DELAY
      const [drawn] = Object.values(c.remotes.drawnPositions()) // A's only remote is B
      if (!drawn) return
      if (!windows.some(([a, b]) => renderTime >= a && renderTime <= b)) { m.prev = null; return }
      if (renderTime > c.newestServerTime) m.starved++ // nothing newer to interpolate toward
      if (m.prev) {
        const step = Math.hypot(drawn.x - m.prev.x, drawn.y - m.prev.y, drawn.z - m.prev.z)
        m.samples++
        m.minStep = Math.min(m.minStep, step)
        m.maxStep = Math.max(m.maxStep, step)
      }
      m.prev = drawn
    },
  }
}

test('ideal link: walking, turning, stopping and pressing R never correct the local player', async () => {
  const withReset = (name, t) => ({ ...scriptFor(name, t), reset: name === 'A' && t >= 6 && t < 6 + FIXED_DT })
  const { clients, serverPlayers } = await runSession({ scriptFor: withReset })
  const [A, B] = clients
  for (const c of [A, B]) {
    assert.equal(c.predictor.stats.corrections, 0, `${c.name} was corrected`)
    assert.equal(c.predictor.stats.largestMismatch, 0, `${c.name} saw a nonzero mismatch`)
    assert.ok(c.metrics.maxDrawnJump < 0.03, `${c.name} drawn jump ${c.metrics.maxDrawnJump}`)
  }
  // After R at 6 s, A walks left for one second (7..8 s): both sides must end
  // within 10 units of A's spawn, and must agree with each other.
  const serverA = serverPlayers.get(A.id)
  const fromSpawn = Math.hypot(serverA.position.x - serverA.spawn.x, serverA.position.z - serverA.spawn.z)
  assert.ok(fromSpawn <= MOVEMENT_SPEED * 1 + 0.5, `server A is ${fromSpawn} from spawn; R did not take`)
  const ct = A.body.translation()
  assert.ok(Math.hypot(ct.x - serverA.position.x, ct.z - serverA.position.z) < 1, 'client and server agree where A is')
})

test('80 ms +/- 60 ms jitter: corrections are rare and tiny, nothing drawn jumps, remotes move continuously, backlog is bounded', async () => {
  const watcher = remoteWatcher()
  const { clients, maxServerPending } = await runSession({ delay: 0.08, jitter: 0.06, seed: 7, scriptFor, onFrame: watcher.onFrame })
  const [A] = clients
  assert.ok(A.predictor.stats.corrections <= 6, `${A.predictor.stats.corrections} corrections`)
  assert.ok(A.predictor.stats.largestCorrection <= MOVEMENT_SPEED * FIXED_DT + 0.01,
    `largest correction ${A.predictor.stats.largestCorrection} exceeds one tick of motion`)
  assert.ok(A.metrics.maxDrawnJump < 0.08, `drawn jump ${A.metrics.maxDrawnJump}`)
  assert.ok(maxServerPending <= INPUT_QUEUE_MAX, `server backlog ${maxServerPending}`)
  const rttTicks = Math.ceil((2 * 0.14) / FIXED_DT)
  assert.ok(A.metrics.maxPending <= rttTicks + INPUT_BUFFER_TARGET + INPUT_QUEUE_MAX, `client pending ${A.metrics.maxPending}`)
  const m = watcher.metrics
  assert.ok(m.samples > 60, `too few remote samples (${m.samples})`)
  assert.equal(m.starved, 0, 'remote interpolation ran out of snapshots')
  const expected = MOVEMENT_SPEED * FRAME_DT
  assert.ok(m.minStep > expected * 0.6, `remote froze: min step ${m.minStep} vs expected ${expected}`)
  assert.ok(m.maxStep < expected * 1.5, `remote jumped: max step ${m.maxStep} vs expected ${expected}`)
})

test('a 150 ms client hitch and a 150 ms server hitch are absorbed with a few small corrections', async () => {
  const { clients } = await runSession({
    delay: 0.03, jitter: 0.01, seed: 3, scriptFor,
    hitches: [{ who: 'A', at: 1.6, duration: 0.15 }, { who: 'server', at: 3.6, duration: 0.15 }],
  })
  const [A] = clients
  const { corrections, largestCorrection, totalCorrection } = A.predictor.stats
  assert.ok(corrections > 0, 'the hitches should have caused at least one correction (otherwise this test proves nothing)')
  assert.ok(corrections <= 8, `${corrections} corrections`)
  assert.ok(largestCorrection < MAX_SMOOTHED_CORRECTION, 'every correction was small enough to smooth')
  // With an 80 ms time constant, an absorbed offset of size C glides at most
  // C * (1 - e^(-1/60/0.08)) ~= 0.19 C per frame: a visible but smooth drift.
  // Corrections that arrive close together stack, so the bound uses their sum.
  // A pop would show up as a drawn jump equal to a whole correction.
  assert.ok(A.metrics.maxDrawnJump <= totalCorrection * 0.25, `drawn jump ${A.metrics.maxDrawnJump} for corrections totalling ${totalCorrection}`)
  assert.ok(A.metrics.maxDrawnJump < largestCorrection * 0.5, `drawn jump ${A.metrics.maxDrawnJump} is a pop (largest correction ${largestCorrection})`)
})

test('walking off the floor respawns on both sides without a correction', async () => {
  const runOff = (name) => ({ forward: name === 'B', backward: false, left: false, right: false, yaw: 0, reset: false })
  const { clients, serverPlayers } = await runSession({ scriptFor: runOff, duration: 12 })
  const B = clients[1]
  const serverB = serverPlayers.get(B.id)
  // B runs at 10 units/s from within 4 units of the origin: off the 20-unit
  // floor after ~2.5 s, below FALL_RESET_Y about 2 s later, then it respawns
  // and runs off again. Without respawns it would be ~120 units out by now.
  assert.equal(B.predictor.stats.corrections, 0, 'the fall and the respawn were predicted exactly')
  assert.ok(serverB.position.z < 60, `server B at z=${serverB.position.z}: never respawned`)
  const cb = B.body.translation()
  assert.ok(Math.abs(serverB.position.z - cb.z) <= MOVEMENT_SPEED * 0.3,
    `client leads the server by at most the input buffer (${serverB.position.z} vs ${cb.z})`)
})

test('ideal link on a ramp and a kerb: climbing, falling off the ramp, stepping up and R never correct the local player', async () => {
  // A (spawns at x = -4) has a 30 degree ramp straight ahead; B (x = +4) a 0.3 m kerb.
  const level = {
    boxes: [
      ...FLAT_FLOOR.boxes,
      ramp({ x: -4, z: 4, degrees: 30, length: 8 }),
      box({ x: 4, top: KERB_HEIGHT, z: 8, halfHeight: KERB_HEIGHT / 2, halfDepth: 4 }),
    ],
  }
  // The usual scripts: A runs up the ramp and turns while on it, which takes
  // it off the ramp's side from about 3 m up; B walks onto the kerb, back off
  // it and onto it again. B also presses R while standing on the kerb.
  const withReset = (name, t) => ({ ...scriptFor(name, t), reset: name === 'B' && t >= 8 && t < 8 + FIXED_DT })
  const highest = { A: 0, B: 0 }
  const { clients, serverPlayers } = await runSession({
    scriptFor: withReset, level,
    // Between 1 s and 8 s: after both have dropped in from the spawn height
    // and before B's R puts it back up there.
    onFrame: (c, t) => { if (t > 1 && t < 8) highest[c.name] = Math.max(highest[c.name], c.body.translation().y) },
  })
  for (const c of clients) {
    assert.equal(c.predictor.stats.corrections, 0, `${c.name} was corrected`)
    assert.equal(c.predictor.stats.largestMismatch, 0, `${c.name} saw a nonzero mismatch`)
    const server = serverPlayers.get(c.id).position
    const client = c.body.translation()
    // Both scripts end standing still, and standing still is a fixed point
    // (shared/movement.js), so the client being a few ticks ahead of the
    // server makes no difference: the two positions are the same bits.
    assert.deepEqual({ x: client.x, y: client.y, z: client.z }, { x: server.x, y: server.y, z: server.z }, `client and server agree where ${c.name} ended up`)
  }
  // The scenario only means something if the obstacles were really used.
  assert.ok(highest.A > 2.5, `A never climbed the ramp (highest y = ${highest.A})`)
  assert.ok(Math.abs(highest.B - (KERB_HEIGHT + STANDING)) < 1e-3, `B never stood on the kerb (highest y = ${highest.B})`)
})

test('ideal link on a triangle-mesh level with spawn points: ramp, kerb, R and a fall off the world never correct the local player', async () => {
  // The ramp and the kerb of the scenario above, as the triangle mesh a baked
  // level is (top faces cut into 16 x 16 pieces), with two spawn points on the
  // ground: A in front of the ramp, B in front of the kerb.
  const level = meshLevelFromBoxes([
    ...FLAT_FLOOR.boxes,
    ramp({ x: -4, z: 4, degrees: 30, length: 8 }),
    box({ x: 4, top: KERB_HEIGHT, z: 8, halfHeight: KERB_HEIGHT / 2, halfDepth: 4 }),
  ], { topCells: 16, spawns: [{ x: -4, y: 0, z: 0, yaw: 0 }, { x: 4, y: 0, z: 0, yaw: 0 }] })
  // The usual scripts, and then B does everything a respawn can go wrong on:
  // R while standing on the kerb (8 s), then backward off the edge of the
  // floor (9 s on; over the edge at 11 s, below FALL_RESET_Y two seconds
  // later), still walking when it reappears, and it stops at 14.5 s.
  const script = (name, t) => {
    const keys = scriptFor(name, t)
    if (name !== 'B') return keys
    return { ...keys, reset: t >= 8 && t < 8 + FIXED_DT, backward: keys.backward || (t >= 9 && t < 14.5) }
  }
  const highest = { A: 0, B: 0 }
  let lowestB = Infinity
  const { clients, serverPlayers } = await runSession({
    scriptFor: script, level, duration: 16,
    spawnDraws: [0.1, 0.0, 0.5, 0.5, 0.999, 0.5], // per player: color, spawn point, skin tone
    onFrame: (c, t) => {
      if (t < 8) highest[c.name] = Math.max(highest[c.name], c.body.translation().y)
      if (c.name === 'B') lowestB = Math.min(lowestB, c.body.translation().y)
    },
  })
  const [A, B] = clients
  assert.deepEqual(serverPlayers.get(A.id).spawn, { x: -4, y: STANDING, z: 0, yaw: 0 }, 'A spawned standing at the first spawn point')
  assert.deepEqual(serverPlayers.get(B.id).spawn, { x: 4, y: STANDING, z: 0, yaw: 0 }, 'B spawned standing at the second')
  for (const c of clients) {
    assert.equal(c.predictor.stats.corrections, 0, `${c.name} was corrected`)
    assert.equal(c.predictor.stats.largestMismatch, 0, `${c.name} saw a nonzero mismatch`)
    const server = serverPlayers.get(c.id).position
    const client = c.body.translation()
    // Both end standing still, which is a fixed point, so the client being a
    // few ticks ahead makes no difference: the same bits on both sides.
    assert.deepEqual({ x: client.x, y: client.y, z: client.z }, { x: server.x, y: server.y, z: server.z }, `client and server agree where ${c.name} ended up`)
  }
  // The scenario only means something if all of it really happened.
  assert.ok(highest.A > 2.5, `A never climbed the ramp (highest y = ${highest.A})`)
  assert.ok(Math.abs(highest.B - (KERB_HEIGHT + STANDING)) < 1e-3, `B never stood on the kerb (highest y = ${highest.B})`)
  assert.ok(lowestB < -15, `B never fell off the world (lowest y = ${lowestB})`)
  const b = B.body.translation()
  assert.ok(Math.abs(b.y - STANDING) < 1e-3 && b.z < -5 && b.z > -20, `B is back on the floor, walking away from its spawn point (${b.x}, ${b.y}, ${b.z})`)
})

test('ideal link with jumps: hops on the floor, up a ramp and against a 1.1 m wall never correct the local player', async () => {
  // A has the ramp ahead and hops up it; B has a 1.1 m wall (a railing)
  // straight ahead, runs into it and keeps pressing Space there; both also
  // hop on the open floor. Space is pressed for one tick, as client/input.js
  // samples it, every 0.4 s: some presses come while the player is still in
  // the air and must do nothing on both sides.
  const level = {
    boxes: [
      ...FLAT_FLOOR.boxes,
      ramp({ x: -4, z: 4, degrees: 30, length: 8 }),
      box({ x: 4, top: 1.1, z: 6, halfHeight: 0.55, halfDepth: 1 }),
    ],
  }
  const script = (name, t) => ({
    ...scriptFor(name, t),
    forward: name === 'B' ? t >= 1 && t < 4 : scriptFor(name, t).forward,
    jump: t >= 0.5 && t < 7 && (t % 0.4) < FIXED_DT,
  })
  const highest = { A: 0, B: 0 }
  let airborneFrames = 0
  const { clients, serverPlayers } = await runSession({
    scriptFor: script, level,
    onFrame: (c, t) => {
      if (t > 1) highest[c.name] = Math.max(highest[c.name], c.body.translation().y)
      if (t > 1 && c.body.linvel().y !== 0) airborneFrames++
    },
  })
  for (const c of clients) {
    assert.equal(c.predictor.stats.corrections, 0, `${c.name} was corrected`)
    assert.equal(c.predictor.stats.largestMismatch, 0, `${c.name} saw a nonzero mismatch`)
    assert.ok(c.metrics.maxDrawnJump < 0.03, `${c.name} drawn jump ${c.metrics.maxDrawnJump}`)
    const server = serverPlayers.get(c.id).position
    const client = c.body.translation()
    // Both end standing still (the jumps stop at 7 s), a fixed point.
    assert.deepEqual({ x: client.x, y: client.y, z: client.z }, { x: server.x, y: server.y, z: server.z }, `client and server agree where ${c.name} ended up`)
  }
  assert.ok(airborneFrames > 200, `the players were hardly in the air (${airborneFrames} frames)`)
  assert.ok(highest.A > 2.5, `A never got up the ramp (highest y = ${highest.A})`)
  assert.ok(highest.B > STANDING + 0.55 && highest.B < STANDING + 0.61, `B's highest point was ${highest.B}: no jump, or over the wall`)
})

test('ideal link on ladders: climbing up onto a roof, hanging, and climbing down and away never correct the local player', async () => {
  // Two towers 3 m high, each with a ladder up its south face, on a mesh
  // level with a spawn point in front of each (design.md D28). A climbs to
  // the top and steps onto the roof. B climbs a metre and a half, hangs
  // there, climbs down and walks away backwards, then goes back up and lets
  // go to the side (A, toward +X), falling to the floor.
  const tower = (x) => box({ x, top: 3, z: 6, halfHeight: 1.5, halfDepth: 2 })
  const ladder = (x) => ({ name: `tower ${x}`, at: [x, 0, 3.8], yaw: 0, width: 0.8, height: 3 })
  const level = meshLevelFromBoxes([...FLAT_FLOOR.boxes, tower(-4), tower(4)], {
    spawns: [{ x: -4, y: 0, z: 0, yaw: 0 }, { x: 4, y: 0, z: 0, yaw: 0 }],
    ladders: [ladder(-4), ladder(4)],
  })
  const script = (name, t) => {
    const keys = { forward: false, backward: false, left: false, right: false, yaw: 0, reset: false }
    if (name === 'A') return { ...keys, forward: t >= 1 && t < 2.6 }
    return {
      ...keys,
      forward: (t >= 1 && t < 1.9) || (t >= 6 && t < 7),
      backward: t >= 3 && t < 4.6,
      left: t >= 7.5 && t < 8,
    }
  }
  const highest = { A: 0, B: 0 }
  let climbingFrames = 0
  let hangingFrames = 0
  const { clients, serverPlayers } = await runSession({
    scriptFor: script, level, duration: 10,
    spawnDraws: [0.1, 0.0, 0.5, 0.5, 0.999, 0.5], // per player: color, spawn point, skin tone
    onFrame: (c, t) => {
      const p = c.body.translation()
      highest[c.name] = Math.max(highest[c.name], p.y)
      const vy = c.character.velocity.y
      if (Math.abs(vy) === CLIMB_SPEED) climbingFrames++
      if (c.name === 'B' && t > 2 && t < 3 && vy === 0 && p.y > STANDING + 1) hangingFrames++
    },
  })
  for (const c of clients) {
    assert.equal(c.predictor.stats.corrections, 0, `${c.name} was corrected`)
    assert.equal(c.predictor.stats.largestMismatch, 0, `${c.name} saw a nonzero mismatch`)
    assert.ok(c.metrics.maxDrawnJump < 0.03, `${c.name} drawn jump ${c.metrics.maxDrawnJump}`)
    const server = serverPlayers.get(c.id).position
    const client = c.body.translation()
    assert.deepEqual({ x: client.x, y: client.y, z: client.z }, { x: server.x, y: server.y, z: server.z }, `client and server agree where ${c.name} ended up`)
  }
  const [A, B] = clients
  const a = A.body.translation()
  const b = B.body.translation()
  assert.ok(Math.abs(a.y - (3 + STANDING)) < 1e-3 && a.z > 4 && a.z < 8, `A ends on the roof (${a.x}, ${a.y}, ${a.z})`)
  assert.ok(highest.B > STANDING + 1.4 && highest.B < STANDING + 3, `B's highest point was ${highest.B}`)
  assert.ok(Math.abs(b.y - STANDING) < 1e-3 && b.x > 4.5, `B ends on the floor beside the ladder (${b.x}, ${b.y}, ${b.z})`)
  assert.ok(hangingFrames > 40, `B hardly hung on the ladder (${hangingFrames} frames)`)
  assert.ok(climbingFrames > 100, `hardly any climbing (${climbingFrames} frames)`)
})

test('ideal link with the ball: A runs into it and kicks it away, nobody is corrected, and both clients draw it where the server has it', async () => {
  // The ball lies 4 m ahead of A's spawn (x = -4), so A's run at 1 s kicks it.
  const level = { ...FLAT_FLOOR, points: { 'ball-spot': { x: -4, y: 0, z: 4 } } }
  let worst = 0
  let furthest = 0
  // The kick sends the ball off the far edge of the flat floor (16 m away)
  // and it falls until the server puts it back on its spot: a teleport the
  // client hears of a state late, like a respawn. Compared until it falls.
  let fell = false
  const { clients } = await runSession({
    scriptFor, level,
    onFrame: (c, t, game) => {
      const drawn = c.ball.current()
      const truth = game.ball.body.translation()
      fell ||= truth.y < 0
      if (drawn === null || fell) return
      worst = Math.max(worst, Math.hypot(drawn.x - truth.x, drawn.y - truth.y, drawn.z - truth.z))
      furthest = Math.max(furthest, Math.hypot(truth.x + 4, truth.z - 4))
    },
  })
  for (const c of clients) {
    assert.equal(c.predictor.stats.corrections, 0, `${c.name} was corrected`)
    assert.equal(c.predictor.stats.largestMismatch, 0, `${c.name} saw a nonzero mismatch`)
  }
  assert.ok(furthest > 3, `the ball was never kicked (furthest ${furthest.toFixed(2)} m from its spot)`)
  // On an ideal link the client's "now" is the server's, give or take the
  // clock's slew, and the newest state is at most a broadcast interval old:
  // the drawn ball is off only by what a kick or a bounce changed since then.
  // The worst is a kick not yet heard of: up to 0.1 s of a ball at 17 m/s
  // that the client still draws lying still (measured: 0.91 m, for a frame).
  assert.ok(worst < 1.5, `the drawn ball was ${worst.toFixed(2)} m from the server's`)
})
