// Fake players: a crowd that exists only in this browser, to measure what a
// crowd costs to draw (design.md D13: design for 200 visible players).
//
// Getting 200 real clients onto a development machine is impractical, and the
// question "how many players can this machine render" does not need them. The
// fakes are fed into client/remote-players.js through the same two calls the
// network uses for real players: addPlayer() for the roster and onState() for
// a snapshot of everyone, ten times a second like the server's broadcast. So
// they take the same path as a real remote from there on: the same snapshot
// buffer, the same interpolation, the same meshes and draw calls. Whatever
// remote players are drawn with in future, the fakes get it too.
//
// What they do NOT exercise: the network, the server, and physics. Nothing is
// sent, the server never hears of them, and nobody can bump into them. They
// measure rendering only. They also count as players in the HUD.
//
// Each fake walks a Lissajous figure (two sine waves of different frequency,
// one per axis) across the floor, facing the way it moves. Its position is a
// pure function of its index and the time, so there is no per-fake state to
// keep and tests can check the path directly.
//
// How many there are is the `fakePlayers` feature, registered by
// registerFakePlayers at the bottom.

import { BROADCAST_RATE_HZ, FLOOR_SIZE, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT } from '../shared/constants.js'

// The floor reaches FLOOR_SIZE from the origin; stay a little inside the edge.
const WANDER_RADIUS = FLOOR_SIZE * 0.9
// Height of a standing capsule's centre above the floor.
const STANDING_Y = PLAYER_CAPSULE_RADIUS + PLAYER_CAPSULE_HALF_HEIGHT

/** The fractional part of x, in [0, 1). */
function frac(x) {
  return x - Math.floor(x)
}

/**
 * Where fake number `index` is at time `t`.
 *
 * Multiples of an irrational number have evenly spread fractional parts, which
 * gives every fake its own speeds without a random generator; the index itself
 * (in radians) does the same for where on its figure it starts. Top speed is
 * WANDER_RADIUS * 0.4 = 7.2 units/s per axis, in the range of a real player.
 *
 * @param {number} index  0, 1, 2, ...
 * @param {number} t      seconds
 * @returns {{ x: number, y: number, z: number, yaw: number }}
 */
export function fakePlayerAt(index, t) {
  const rateX = 0.15 + 0.25 * frac(index * 0.618034) // radians per second
  const rateZ = 0.15 + 0.25 * frac(index * 0.754878)
  const angleX = rateX * t + index
  const angleZ = rateZ * t + index * 1.7
  // The velocity is the derivative of the position; yaw 0 faces +Z and
  // forward is (sin yaw, 0, cos yaw), so the facing is atan2(vx, vz).
  const vx = rateX * Math.cos(angleX)
  const vz = rateZ * Math.cos(angleZ)
  return {
    x: WANDER_RADIUS * Math.sin(angleX),
    y: STANDING_Y,
    z: WANDER_RADIUS * Math.sin(angleZ),
    yaw: Math.atan2(vx, vz),
  }
}

const fakeId = (index) => `fake-${index}`
// 137.5 degrees is the golden angle: consecutive fakes get well-separated hues.
const fakeColor = (index) => `hsl(${Math.round((index * 137.5) % 360)}, 80%, 60%)`

/**
 * @param {object} options
 * @param {ReturnType<import('./remote-players.js').createRemotePlayers>} options.remotePlayers
 * @param {{ serverNow: () => number, isSynced: () => boolean }} options.clock  see client/clock.js
 */
export function createFakePlayers({ remotePlayers, clock }) {
  let count = 0
  let timer = null

  /** Hand remote-players one snapshot of every fake, as a state message would. */
  function feed() {
    // Remote players are drawn on the server's clock, so the fakes need it too.
    if (!clock.isSynced()) return
    const serverTime = clock.serverNow()
    const players = {}
    for (let i = 0; i < count; i++) {
      // Every time, not once: addPlayer does nothing for a player it already
      // has, and this way the fakes come back after the roster is cleared
      // (which the welcome message does).
      remotePlayers.addPlayer(fakeId(i), fakeColor(i))
      players[fakeId(i)] = fakePlayerAt(i, serverTime)
    }
    remotePlayers.onState({ serverTime, players }, null)
  }

  return {
    /** Have exactly `n` fakes: removes the surplus now, adds missing ones at the next feed. */
    setCount(n) {
      for (let i = n; i < count; i++) remotePlayers.removePlayer(fakeId(i))
      count = n
      clearInterval(timer)
      timer = n > 0 ? setInterval(feed, 1000 / BROADCAST_RATE_HZ) : null
    },

    /** One snapshot now. The timer calls this; tests call it directly. */
    feed,
  }
}

/**
 * Register the `fakePlayers` feature: how many fakes there are, 0 by default.
 *
 * @param {object} context  see "Registering features" in client/features.js
 * @param {ReturnType<import('./features.js').createFeatures>} context.features
 * @param {ReturnType<import('./remote-players.js').createRemotePlayers>} context.remotePlayers
 * @param {{ serverNow: () => number, isSynced: () => boolean }} context.clock
 */
export function registerFakePlayers({ features, remotePlayers, clock }) {
  const fakePlayers = createFakePlayers({ remotePlayers, clock })
  features.range('fakePlayers', { min: 0, max: 1000, step: 10 }, 0, fakePlayers.setCount)
}
