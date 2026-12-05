// Remote players (src/client/remote-players.js) hand each player to the
// avatars once per frame: where it is, which way it faces, and whether it is
// in the air. The interpolation itself is covered by acceptance.test.js and
// fake-players.test.js; this file checks what reaches the drawing side, with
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
    draw: (figure, x, y, z, yaw, falling) => drawn.push({ color: figure.color, x, y, z, yaw, falling }),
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
