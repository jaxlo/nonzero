// What the client knows of the soccer ball (design.md D30): the newest state
// the server sent of it, and where that puts the ball now.
//
// The ball is simulated on the server only (server/ball.js). The client has
// no body for it and adds nothing to its physics world, so the ball cannot
// touch the client's prediction. This module holds the ball of the newest
// state message and, asked each frame, carries it forward to the estimated
// server "now" (client/clock.js):
//
//   position   + velocity * dt, plus gravity's 1/2 g dt^2 while the server
//              said the ball was in the air (on the ground, gravity is what
//              the ground holds up, and adding it would sink the ball)
//   rotation   turned by the angular velocity for dt
//
// Why extrapolate, when remote players are interpolated 200 ms in the past?
// A player runs into the ball and expects it to move. Interpolated, a kick
// would show 0.3 s late; extrapolated it shows about one round trip late
// (D30). The price is that a bounce or a kick the client has not heard of
// yet is drawn as the ball carrying on, then jumps to the truth when the
// next state arrives (at BROADCAST_RATE_HZ, so the error is at most what a
// tenth of a second of the wrong motion adds up to).
//
// MAX_EXTRAPOLATION bounds the guess: when states stop coming (a stall, a
// lost connection) the ball stops 0.25 s past the last one instead of
// flying off. 0.25 s is two and a half broadcast intervals, room for the
// usual jitter.
//
// Nothing here draws: client/movers.js calls current() once per frame.

import { GRAVITY } from '../shared/constants.js'

export const MAX_EXTRAPOLATION = 0.25 // seconds

/**
 * Carry a ball snapshot forward by dt seconds.
 *
 * @param {{x:number,y:number,z:number,vx:number,vy:number,vz:number,qx:number,qy:number,qz:number,qw:number,wx:number,wy:number,wz:number,air:boolean}} b
 * @param {number} dt
 * @returns {{x:number, y:number, z:number, qx:number, qy:number, qz:number, qw:number}}
 */
export function extrapolateBall(b, dt) {
  const fall = b.air ? 0.5 * dt * dt : 0
  // The rotation by angle |w| dt about the axis w / |w|, as a quaternion d,
  // applied before the ball's own: d * q (w is in world axes).
  const speed = Math.hypot(b.wx, b.wy, b.wz)
  let dx = 0, dy = 0, dz = 0, dw = 1
  if (speed > 0) {
    const half = (speed * dt) / 2
    const s = Math.sin(half) / speed
    dx = b.wx * s; dy = b.wy * s; dz = b.wz * s; dw = Math.cos(half)
  }
  return {
    x: b.x + b.vx * dt + GRAVITY.x * fall,
    y: b.y + b.vy * dt + GRAVITY.y * fall,
    z: b.z + b.vz * dt + GRAVITY.z * fall,
    qx: dw * b.qx + dx * b.qw + dy * b.qz - dz * b.qy,
    qy: dw * b.qy - dx * b.qz + dy * b.qw + dz * b.qx,
    qz: dw * b.qz + dx * b.qy - dy * b.qx + dz * b.qw,
    qw: dw * b.qw - dx * b.qx - dy * b.qy - dz * b.qz,
  }
}

/**
 * @param {{ serverNow: () => number }} clock  client/clock.js
 */
export function createBallTracker(clock) {
  let newest = null // { serverTime, ball } of the newest state that carried a ball

  /**
   * The ball at a given server time: null before the first state. Never
   * before the newest state, and never more than MAX_EXTRAPOLATION after it.
   */
  function at(serverTime) {
    if (newest === null) return null
    const dt = Math.min(Math.max(serverTime - newest.serverTime, 0), MAX_EXTRAPOLATION)
    return extrapolateBall(newest.ball, dt)
  }

  return {
    /** Call with every state message. */
    onState(state) {
      if (!state.ball) return
      if (newest !== null && state.serverTime <= newest.serverTime) return // never go back in time
      newest = { serverTime: state.serverTime, ball: state.ball }
    },

    /** Forget the ball (a new connection: its states are on another server clock). */
    clear() { newest = null },

    at,

    /** The ball now, for drawing: { x, y, z, qx, qy, qz, qw }, or null before the first state. */
    current: () => at(clock.serverNow()),
  }
}
