// Remote players (src/client/remote-players.js) hand each player to the
// avatars once per frame: where it is, which way it faces, and whether it is
// in the air, whether it moves, and when it starts an emote. The interpolation
// itself is covered by acceptance.test.js; this file checks what reaches the
// drawing side, with
// a stand-in for client/avatars.js that records the calls.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRemotePlayers } from '../src/client/remote-players.js'
import { INTERPOLATION_DELAY } from '../src/shared/constants.js'

function setup() {
  const clock = { t: 10, serverNow() { return this.t }, isSynced: () => true }
  const drawn = [] // one entry per draw() call
  const avatars = {
    createFigure: (color) => ({ color }),
    draw: (figure, x, y, z, yaw, falling, moving) => drawn.push({ color: figure.color, x, y, z, yaw, falling, moving }),
    startEmote: (figure, name, seconds) => drawn.push({ color: figure.color, emote: name, seconds }),
  }
  return { clock, drawn, remotePlayers: createRemotePlayers(avatars, clock) }
}

const player = (x, vy) => ({ x, y: 1.02, z: 0, vx: 0, vy, vz: 0, yaw: 0 })

test('a remote is drawn once per update with its own figure, between its snapshots', () => {
  const { clock, drawn, remotePlayers } = setup()
  remotePlayers.addPlayer('7', '#ff0000')
  remotePlayers.update()
  assert.deepEqual(drawn, [], 'no snapshot yet: not drawn')
  assert.deepEqual(remotePlayers.drawnPositions(), {})

  remotePlayers.onState({ serverTime: 10, players: { 7: player(0, 0) } }, 'me')
  remotePlayers.onState({ serverTime: 10.1, players: { 7: player(1, 0) } }, 'me')
  clock.t = 10.05 + INTERPOLATION_DELAY // the render time is half way between the two
  remotePlayers.update()
  assert.equal(drawn.length, 1)
  assert.equal(drawn[0].color, '#ff0000')
  assert.ok(Math.abs(drawn[0].x - 0.5) < 1e-9)
  assert.equal(drawn[0].falling, false)
  assert.deepEqual(Object.keys(remotePlayers.drawnPositions()), ['7'])

  remotePlayers.removePlayer('7')
  remotePlayers.update()
  assert.equal(drawn.length, 1, 'a removed player is not drawn again')
})

test('a remote is in the air while the snapshot it is drawn from has a vertical velocity', () => {
  const { clock, drawn, remotePlayers } = setup()
  remotePlayers.addPlayer('7', '#ff0000')
  remotePlayers.onState({ serverTime: 10, players: { 7: player(0, 0) } }, 'me')
  remotePlayers.onState({ serverTime: 10.1, players: { 7: player(1, -3) } }, 'me')
  remotePlayers.onState({ serverTime: 10.2, players: { 7: player(2, 0) } }, 'me')
  const fallingAt = (renderTime) => {
    clock.t = renderTime + INTERPOLATION_DELAY
    remotePlayers.update()
    return drawn.at(-1).falling
  }
  assert.equal(fallingAt(10.05), false, 'still on the ground at the earlier snapshot')
  assert.equal(fallingAt(10.15), true)
  assert.equal(fallingAt(10.3), false, 'landed, held at the newest snapshot')
})

test('a relayed emote starts when the render time reaches its server time, and moving is the interpolated velocity', () => {
  const { clock, drawn, remotePlayers } = setup()
  remotePlayers.addPlayer('7', '#ff0000')
  const at = (x, vx) => ({ x, y: 1.02, z: 0, vx, vy: 0, vz: 0, yaw: 0 })
  remotePlayers.onState({ serverTime: 10, players: { 7: at(0, 3) } }, 'me')
  remotePlayers.onState({ serverTime: 10.1, players: { 7: at(0.2, 0) } }, 'me')
  remotePlayers.onState({ serverTime: 10.2, players: { 7: at(0.2, 0) } }, 'me')
  remotePlayers.startEmote('7', 'wave', 10.12)
  remotePlayers.startEmote('nobody', 'wave', 10) // a player that left: ignored
  const frame = (renderTime) => {
    drawn.length = 0
    clock.t = renderTime + INTERPOLATION_DELAY
    remotePlayers.update()
    return drawn
  }
  assert.deepEqual(frame(10.05).map((d) => d.emote ?? d.moving), [true], 'still slowing down, no emote yet')
  assert.deepEqual(frame(10.11).map((d) => d.emote ?? d.moving), [false], 'stopped, the emote not due yet')
  assert.deepEqual(frame(10.13).map((d) => d.emote ?? d.moving), ['wave', false], 'started, before the figure is drawn')
  assert.deepEqual(frame(10.15).map((d) => d.emote ?? d.moving), [false], 'started once')
})

test('a relayed emote waits for the remote to stop: the server stamps it before applying the inputs still queued', () => {
  // The client sends an emote the frame it stops, but the server is still
  // to apply the last inputs of the stop (server/input-queue.js keeps
  // INPUT_BUFFER_TARGET of them), so at the stamp it is still slowing down.
  const { clock, drawn, remotePlayers } = setup()
  remotePlayers.addPlayer('7', '#ff0000')
  const at = (x, vx) => ({ x, y: 1.02, z: 0, vx, vy: 0, vz: 0, yaw: 0 })
  remotePlayers.onState({ serverTime: 10, players: { 7: at(0, 3) } }, 'me')
  remotePlayers.onState({ serverTime: 10.1, players: { 7: at(0.2, 1) } }, 'me')
  remotePlayers.onState({ serverTime: 10.2, players: { 7: at(0.25, 0) } }, 'me')
  remotePlayers.onState({ serverTime: 10.3, players: { 7: at(0.25, 0) } }, 'me')
  remotePlayers.startEmote('7', 'pushups', 10.05)
  const frame = (renderTime) => {
    drawn.length = 0
    clock.t = renderTime + INTERPOLATION_DELAY
    remotePlayers.update()
    return drawn.map((d) => d.emote ?? d.moving)
  }
  assert.deepEqual(frame(10.06), [true], 'due, but still moving: not started')
  assert.deepEqual(frame(10.15), [true])
  assert.deepEqual(frame(10.21), ['pushups', false], 'started once it stands still')
  assert.deepEqual(frame(10.25), [false], 'started once')
})

test('a relayed emote that never finds the remote standing is dropped', () => {
  const { clock, drawn, remotePlayers } = setup()
  remotePlayers.addPlayer('7', '#ff0000')
  const at = (x) => ({ x, y: 1.02, z: 0, vx: 3, vy: 0, vz: 0, yaw: 0 })
  remotePlayers.onState({ serverTime: 10, players: { 7: at(0) } }, 'me')
  remotePlayers.onState({ serverTime: 11, players: { 7: at(3) } }, 'me')
  remotePlayers.startEmote('7', 'wave', 10)
  clock.t = 10.9 + INTERPOLATION_DELAY
  remotePlayers.update()
  // It stops long after: the old emote must not start now.
  remotePlayers.onState({ serverTime: 11.1, players: { 7: { ...at(3), vx: 0 } } }, 'me')
  remotePlayers.onState({ serverTime: 11.2, players: { 7: { ...at(3), vx: 0 } } }, 'me')
  drawn.length = 0
  clock.t = 11.15 + INTERPOLATION_DELAY
  remotePlayers.update()
  assert.deepEqual(drawn.map((d) => d.emote ?? d.moving), [false])
})

test('an emote from the welcome roster starts as far into its clip as the render time is past its stamp', () => {
  const { clock, drawn, remotePlayers } = setup()
  remotePlayers.addPlayer('7', '#ff0000')
  const still = { x: 0, y: 1.02, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0 }
  remotePlayers.onState({ serverTime: 30, players: { 7: still } }, 'me')
  remotePlayers.onState({ serverTime: 30.1, players: { 7: still } }, 'me')
  remotePlayers.startEmote('7', 'pushups', 12, true) // began 18 s before this render time
  clock.t = 30 + INTERPOLATION_DELAY
  remotePlayers.update()
  assert.deepEqual(drawn[0], { color: '#ff0000', emote: 'pushups', seconds: 18 })
})
