// The soccer ball (design.md D30): one dynamic Rapier body, on the server only.
//
// What it is
// ----------
// A giant football, 1 m tall (the maintainer's choice, 2026-12-06), with a
// size-5 football's mass and bounce, so it moves like an inflatable:
// radius 0.5 m, 0.43 kg, a hollow shell. Rapier's solver
// moves it (gravity, bounces, rolling), unlike the players' characters, which
// are kinematic and moved by our own code. It collides with the static level,
// and the players push it: a kinematic body moving into a dynamic one shoves
// it out of the way as if it had infinite mass. On the server each player's
// character also carries a foot (addFoot below), a flat-bottomed cylinder
// that fills the capsule's lower half-sphere, so a ball at ankle height is
// pushed straight on instead of being pressed into the floor.
//
// Why it cannot change how any player moves (the reason it is allowed at all)
// ---------------------------------------------------------------------------
// Client prediction is exact because a client's lone character computes,
// bit for bit, what the server's computes among everyone else (CLAUDE.md,
// "The per-tick contract"). The ball is on the server and not on the client,
// so it must not be able to touch a character's motion. Two facts make sure:
//
//   - Every query a character's movement makes (the controller's sweep, the
//     ground sweep, the headroom and overlap checks, shared/movement.js)
//     passes QueryFilterFlags.ONLY_FIXED. The ball's body is dynamic, so
//     those queries never see it.
//   - A kinematic body is never moved by contacts. world.step() puts it where
//     setNextKinematicTranslation said, whatever it pushes on the way.
//
// test/ball.test.js runs a game in which a player dribbles the ball and a
// lone client world without it on the same inputs, and asserts the player's
// states are identical to the last bit, on boxes and on a triangle mesh.
//
// The one-collider rule for the level (shared/physics.js) still holds: the
// level is the only FIXED collider, and ONLY_FIXED queries walk only fixed
// colliders, so no tie between two of them can arise. The ball is a dynamic
// collider; for the character it is as absent as the other players are.
//
// Where it lives
// --------------
// Its spot is the scene point 'ball-spot' if the level has one, otherwise
// BALL_SPOT_AHEAD in front of the level's first spawn point (where every
// newcomer looks), otherwise the same distance in front of the origin. It is
// dropped from BALL_DROP above the spot, so a spot given at ground height or
// a little off it still works. It goes back there whenever it falls below
// FALL_RESET_Y, as a player does. D30 also sends it back when it "leaves
// the plaza"; the way out of the Sump is the overlook's drop, which takes it
// below FALL_RESET_Y, so the one rule covers both. A ball that comes to rest
// where nobody can reach it stays there until the server restarts.
//
// Cost, measured on the Sump with 20 players walking about and the ball
// kicked every 2 s (design.md D30, "As implemented"): world.step() takes
// 0.10 ms instead of 0.05 ms while the ball rolls, the snapshot's ray 0.01 ms
// per broadcast, against about 5 ms for the whole tick (the players'
// movement). A sleeping ball costs nothing measurable. Of the 0.05 ms, CCD
// is too little to measure and the contact margin below about 0.02 ms. The
// 20 players' feet add about 0.015 ms to every step.

import RAPIER from '@dimforge/rapier3d-compat'
import { FALL_RESET_Y, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT } from '../shared/constants.js'
import { getBasis } from '../shared/orientation.js'

export const BALL_RADIUS = 0.5  // m: 1 m tall, as tall as a player's hip
export const BALL_MASS = 0.43   // kg, a size-5 football's (an inflatable's weight)

// 0.7: a size-5 ball dropped on hard ground comes back to about half the
// height it fell from (e = sqrt(0.5)). Max as the combine rule makes it the
// ball's own number against everything (the level and the players have 0;
// the default rule, the average, would halve it). A player running at
// MOVEMENT_SPEED (10 m/s) into a ball at rest sends it off at 13 to 17 m/s
// (measured; (1 + 0.7) x 10 head-on, less for a glancing hit).
const RESTITUTION = 0.7
// Rubber on concrete. Averaged with the level's default 0.5.
const FRICTION = 0.6
// Rapier's damping slows a body by v * damping every second. 0.5 stands in
// for rolling resistance and air drag: a ball kicked at 13 m/s rolls about
// 25 m (v / damping), and at 5 m/s about 10 m. Real rolling resistance is a
// constant deceleration; this is the simplest thing that stops a ball.
const LINEAR_DAMPING = 0.5
const ANGULAR_DAMPING = 0.5
// A football is a thin shell: its moment of inertia is 2/3 m r^2, not the
// 2/5 m r^2 of the solid ball Rapier would derive from the shape.
const INERTIA = (2 / 3) * BALL_MASS * BALL_RADIUS * BALL_RADIUS

const CONTACT_MARGIN = 0.4 // m (Rapier's length unit is 1 m); see createBall

// The ball's top speed, m/s: the top of the measured run-up kicks (13 to
// 17 m/s, above). A crowd pressing the ball against the level or against
// each other's feet made the solver throw it out at 21 to 35 m/s (4 to 40
// players chasing it), and a client extrapolating that for its 0.25 s
// (client/ball.js) drew the ball metres off. A fall from more than 16 m is
// slowed by it too, which nobody can tell from air drag.
const MAX_SPEED = 18

// A player's foot (see addFoot): a cylinder as wide as the capsule, from the
// capsule's bottom up to the centre of its lower half-sphere.
const FOOT_HALF_HEIGHT = PLAYER_CAPSULE_RADIUS / 2
const FOOT_CENTRE = -(PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS) + FOOT_HALF_HEIGHT // below the body's centre

const BALL_SPOT_AHEAD = 2 // m in front of the first spawn point
const BALL_DROP = 0.3     // m between the bottom of the ball and the spot when it is put there

// The ball counts as in the air when nothing of the level is within this
// distance straight below its centre. 1.5 radii: on a 45 degree ramp the
// ground under a resting ball is r / cos 45 = 1.41 r below its centre.
const GROUND_REACH = 1.5 * BALL_RADIUS
const DOWN = { x: 0, y: -1, z: 0 }

/**
 * Where the ball's centre goes when it is put on its spot.
 *
 * @param {{ points?: object, spawns?: {x:number, y:number, z:number, yaw:number}[] }} level
 * @returns {{x:number, y:number, z:number}}
 */
export function ballSpot(level) {
  const lift = BALL_RADIUS + BALL_DROP
  const point = level.points?.['ball-spot']
  if (point && [point.x, point.y, point.z].every(Number.isFinite)) return { x: point.x, y: point.y + lift, z: point.z }
  const spawn = level.spawns?.[0] ?? { x: 0, y: 0, z: 0, yaw: 0 }
  const { forward } = getBasis(spawn.yaw ?? 0)
  return { x: spawn.x + forward.x * BALL_SPOT_AHEAD, y: spawn.y + lift, z: spawn.z + forward.z * BALL_SPOT_AHEAD }
}

/**
 * Put the ball into a world, on its spot.
 *
 * @param {RAPIER.World} world  the server's world, already holding the level
 * @param {{x:number, y:number, z:number}} spot  from ballSpot()
 */
export function createBall(world, spot) {
  // CCD: a kicked ball travels 0.56 m in a tick at 16.7 m/s, more than
  // twice its own diameter, and would pass straight through a thin wall without it.
  // Contacts are only found between colliders that are already touching or
  // nearly so at the start of a step. A capsule running at MOVEMENT_SPEED
  // moves 0.33 m in a tick, and Rapier's default margin is 2 mm, so the
  // contact with the ball was found a tick late, with the capsule's rounded
  // bottom already over the ball: the ball was pressed into the floor and
  // the player walked through it (measured: no push at all in about half of
  // the run-ups). With a 0.4 m margin the contact is found the tick before
  // they meet, and the solver lets them close the gap. The foot (addFoot)
  // does not make the margin unnecessary: without the margin, a player who
  // meets the ball near the edge of its foot still runs through it (measured:
  // 2 of 17 run-ups). The margin is a world setting, but on
  // the server only the ball has contacts at all (characters are kinematic,
  // and kinematic bodies have none with the fixed level or each other), and
  // no query depends on it.
  world.integrationParameters.normalizedPredictionDistance = CONTACT_MARGIN
  const body = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spot.x, spot.y, spot.z)
      .setLinearDamping(LINEAR_DAMPING)
      .setAngularDamping(ANGULAR_DAMPING)
      .setCcdEnabled(true)
  )
  world.createCollider(
    RAPIER.ColliderDesc.ball(BALL_RADIUS)
      .setMassProperties(BALL_MASS, { x: 0, y: 0, z: 0 }, { x: INERTIA, y: INERTIA, z: INERTIA }, { x: 0, y: 0, z: 0, w: 1 })
      .setRestitution(RESTITUTION)
      .setRestitutionCombineRule(RAPIER.CoefficientCombineRule.Max)
      .setFriction(FRICTION),
    body
  )
  const ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, DOWN)

  return {
    body,

    /**
     * Give a player's character a foot to kick with: a cylinder on its
     * kinematic body, in this (server) world only. The capsule alone meets a
     * ball 0.22 m tall with its lower half-sphere, whose centre is 0.52 m up,
     * so it pushes the ball down into the floor at about 42 degrees as much
     * as forward. A player catching up with a ball they kicked (a rolling
     * ball slows below MOVEMENT_SPEED) squeezed it into the floor and ran
     * over it, sometimes shooting it out backward under them (measured: 7
     * of 17 straight chases on a flat floor; test/ball.test.js). The foot fills the half-sphere out to a
     * flat-bottomed cylinder, so the ball meets a vertical face and is
     * pushed straight on: the player dribbles it.
     *
     * Like the ball, the foot cannot touch anyone's motion: it is a collider
     * of a kinematic body, which ONLY_FIXED queries never see, and kinematic
     * bodies have no contacts with the level or with each other. The client
     * has no foot, as it has no ball.
     *
     * @param {RAPIER.RigidBody} characterBody
     */
    addFoot(characterBody) {
      world.createCollider(
        RAPIER.ColliderDesc.cylinder(FOOT_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS).setTranslation(0, FOOT_CENTRE, 0),
        characterBody
      )
    },

    /** After world.step(): a ball faster than MAX_SPEED is slowed to it, and one that fell out of the world goes back to its spot, at rest. */
    settle() {
      const v = body.linvel()
      const speed = Math.hypot(v.x, v.y, v.z)
      if (speed > MAX_SPEED) body.setLinvel({ x: v.x * MAX_SPEED / speed, y: v.y * MAX_SPEED / speed, z: v.z * MAX_SPEED / speed }, true)
      if (body.translation().y >= FALL_RESET_Y) return
      body.setTranslation(spot, true)
      body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true)
      body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    },

    /**
     * The ball as the state message carries it (shared/protocol.js):
     * position, velocity, rotation, angular velocity, and whether it is in
     * the air, which tells the client whether to add gravity when it
     * extrapolates. Called once per broadcast, so the ray costs one query
     * every third tick.
     */
    snapshot() {
      const p = body.translation()
      const v = body.linvel()
      const q = body.rotation()
      const w = body.angvel()
      ray.origin = p
      const air = world.castRay(ray, GROUND_REACH, true, RAPIER.QueryFilterFlags.ONLY_FIXED) === null
      return { x: p.x, y: p.y, z: p.z, vx: v.x, vy: v.y, vz: v.z, qx: q.x, qy: q.y, qz: q.z, qw: q.w, wx: w.x, wy: w.y, wz: w.z, air }
    },
  }
}
