// Camera collision: keep the third-person camera out of walls (design.md D18).
//
// The camera hangs on a "boom": a line from the player's head to the place
// the camera wants to be, behind and above the player (client/loop.js works
// that place out). In an alley or with the player's back to a wall, that
// place is inside or beyond the wall, and the picture would be the inside of
// a building. So every frame a small ball is swept along the boom, from the
// head outward, through the level's collision mesh. Where it first touches
// something is as far as the camera may go.
//
// Moving in is immediate: a camera that is allowed to be inside a wall for
// even one frame shows a flash of the wall's far side. Moving back out is
// eased, because the limit jumps (walk past a lamp post and it goes from 2 m
// to 8 m in one frame) and a camera that jumps with it is hard to watch.
//
// Why a ball and not a ray: the camera sees from a small rectangle in front
// of it (the near plane), not from a point. A ray keeps the point out of the
// wall while a corner of the rectangle still pokes through it. With the
// default near plane at 0.1 m and a 75 degree field of view, the corners are
// 0.19 m from the camera on a 16:9 screen and 0.22 m on a 21:9 one, so the
// ball has a radius of 0.25 m.
//
// Why the head: the sweep must start somewhere that is never inside a wall.
// The ball starts at the centre of the capsule's upper half-sphere, where it
// lies wholly inside the capsule (0.25 m inside 0.5 m), and the capsule is
// kept out of the level by the character controller.
//
// This cannot change the simulation
// ---------------------------------
// Prediction is bit-exact only if nothing but the shared per-tick code
// touches the player's motion (CLAUDE.md, "The per-tick contract"), so it
// matters that this file, which uses the same physics world, is harmless:
//
//   - castShape is a query. It reads the collision structure as of the last
//     world.step() and returns a hit; Rapier has no query that moves a body
//     or a collider, and the ball swept here is not in the world at all.
//   - The filter ONLY_FIXED makes the query see the static level and nothing
//     else. The player's own capsule, which the boom starts inside of, is on
//     a kinematic body and is skipped.
//   - What this file remembers (how far along the boom the camera is) is
//     used for drawing only. It is not motion state: nothing in shared/
//     reads it.
//
// test/camera.test.js checks the first point the hard way: two clients run
// the same inputs, one of them with a camera sweeping around between ticks,
// and their states stay equal to the last bit.

import RAPIER from '@dimforge/rapier3d-compat'
import { PLAYER_CAPSULE_HALF_HEIGHT } from '../shared/constants.js'

// Radius of the swept ball, in metres; see "Why a ball" above.
export const CAMERA_RADIUS = 0.25

// Where the camera wants to be: CAMERA_DISTANCE behind the player's centre
// and CAMERA_HEIGHT above it, looking at it. The `cameraDistance` slider
// brings it closer, down to CAMERA_MIN_DISTANCE, and scales the height with
// the distance so the camera looks down at the same angle (about 20 degrees)
// at every setting. 8 m is the old fixed distance and stays the farthest;
// at 2 m the camera is 0.75 m above the centre, about at the player's
// shoulders.
export const CAMERA_DISTANCE = 8
export const CAMERA_HEIGHT = 3
export const CAMERA_MIN_DISTANCE = 2

// How quickly the camera returns to its full distance once the way is clear:
// the remaining gap shrinks by a factor e every this many seconds, so it is
// 95 % of the way back after 0.6 s. Shorter looks like a jump, longer leaves
// the camera hugging the player long after they left the alley.
const EASE_OUT_SECONDS = 0.2

const NO_ROTATION = { x: 0, y: 0, z: 0, w: 1 }

/**
 * @param {RAPIER.World} world  the client's physics world; only queried, never changed
 */
export function createCameraBoom(world) {
  const ball = new RAPIER.Ball(CAMERA_RADIUS)
  // How far along the boom the camera is now: 0 at the head, 1 at the wanted
  // place. A fraction and not a length, so that in the open (1) the camera is
  // exactly at the wanted place even while the boom itself changes length,
  // which it does whenever the player looks up or down.
  let fraction = 1
  let enabled = true
  let distance = CAMERA_DISTANCE

  return {
    /** Set how far behind the player the camera wants to be, in metres. */
    setDistance(metres) { distance = metres },

    /** How far behind and above the player's centre the camera wants to be, in metres. */
    offset() { return { back: distance, up: CAMERA_HEIGHT * distance / CAMERA_DISTANCE } },

    /** Switch the collision off (the camera then sits at the wanted place) or back on. */
    setEnabled(on) { enabled = on },

    /**
     * Where the camera goes this frame.
     *
     * @param {{x:number, y:number, z:number}} player  the drawn position of the player (the capsule's centre)
     * @param {{x:number, y:number, z:number}} wanted  where the camera would be with nothing in the way
     * @param {number} dt  seconds since the previous frame
     * @returns {{x:number, y:number, z:number}}
     */
    place(player, wanted, dt) {
      if (!enabled) {
        fraction = 1 // so that switching back on starts from "nothing in the way"
        return { x: wanted.x, y: wanted.y, z: wanted.z }
      }
      const head = { x: player.x, y: player.y + PLAYER_CAPSULE_HALF_HEIGHT, z: player.z }
      const boom = { x: wanted.x - head.x, y: wanted.y - head.y, z: wanted.z - head.z }

      // The ball is given the whole boom as its velocity and one unit of time
      // to travel it, so the time of the hit is the fraction of the boom that
      // is free. `true`: if the ball starts out touching something, it stops
      // right there.
      const hit = world.castShape(head, NO_ROTATION, boom, ball, 0, 1, true, RAPIER.QueryFilterFlags.ONLY_FIXED)
      const free = hit ? hit.time_of_impact : 1

      if (free <= fraction) fraction = free                                      // in: at once
      else fraction += (free - fraction) * (1 - Math.exp(-dt / EASE_OUT_SECONDS)) // out: eased

      // In the open, the wanted place itself and not head + boom, which can
      // differ from it in the last bit.
      if (fraction === 1) return { x: wanted.x, y: wanted.y, z: wanted.z }
      return { x: head.x + boom.x * fraction, y: head.y + boom.y * fraction, z: head.z + boom.z * fraction }
    },
  }
}

/**
 * Register the camera's features. `cameraDistance` (metres, CAMERA_DISTANCE
 * by default and at most) brings the camera closer to the player.
 * `cameraCollision` is on by default; off puts the camera at its wanted place
 * whatever is in the way, to see what the collision does and what it costs.
 *
 * @param {object} context  see "Registering features" in client/features.js
 * @param {ReturnType<import('./features.js').createFeatures>} context.features
 * @param {ReturnType<typeof createCameraBoom>} context.cameraBoom
 */
export function registerCamera({ features, cameraBoom }) {
  features.range('cameraDistance', { min: CAMERA_MIN_DISTANCE, max: CAMERA_DISTANCE, step: 0.5 }, CAMERA_DISTANCE,
    (metres) => cameraBoom.setDistance(metres))
  features.boolean('cameraCollision', true, (on) => cameraBoom.setEnabled(on))
}
