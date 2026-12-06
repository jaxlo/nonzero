// Things that move but are not players: the soccer ball (design.md D30) and
// the street-cleaner robot (D31). Each is a baked prop mesh
// (public/baked/props/soccer-ball.mesh.bin, street-cleaner.mesh.bin) drawn
// as ONE object that this module moves and turns every frame.
//
// WHERE THEY ARE
//   the ball    where client/ball.js says: the server's newest state of it,
//               extrapolated to the estimated server time, with its
//               rotation. Hidden until the first state.
//   the robot   a pure function of the server time (createRoute below) on
//               the scene's named points robot-route-0, -1, ... (the lane
//               loop's corners, scenes/sump/SO.js). Every client has the
//               same points and estimates the same server time
//               (client/clock.js), so everyone sees it in the same place,
//               with no message and no server code. Hidden until the clock
//               has synced, and on a level without the points.
//
// HOW THEY ARE LIT
// Exactly like the avatars: a vertex shader that includes the world's own
// lighting code (FACE_LIGHT_GLSL, SURFACE_PIXEL_GLSL in world-material.js)
// on the world's uniform objects (the avatars' `lighting`, which the world
// writes every frame), and whose LIGHTING, GRAIN and FOG follow the world's
// modes (world.follow()). The world's own shader may not be turned (it uses
// the stored normal as it is, CLAUDE.md), so this one turns the normal by
// the object's matrix, which only turns and moves. No surface noise: it is
// anchored to the world and would swim over a moving object. Both objects
// share one material; their vertex data is the world's (createWorldMesh).
//
// The robot's amber beacon and its two headlights are emissive palette
// entries, so they also glow: world.halosFor() makes the halos of its mesh
// in its own coordinates, and that halo mesh is the robot's child, so it
// rides along (client/halos.js, "Halos that move"). Three halos, one extra
// draw call, no work per frame.
//
// THE ROUTE (createRoute)
// A closed polygon whose every corner is rounded off by a circular arc of
// TURN_RADIUS, tangent to both sides: the robot turns as it drives (a smooth
// turn, not a pivot on the spot), its heading changing evenly along the arc.
// It drives the arcs at TURN_SPEED and the straights at CRUISE_SPEED, braking
// before a corner and speeding up after it at ACCELERATION. Each piece has a
// fixed length and duration, so the whole loop has a fixed period and the
// pose at time t is that at t modulo the period: it loops forever.

import * as THREE from 'three'
import { orientationFromYawPitch } from '../shared/orientation.js'
import { FACE_LIGHT_GLSL, SURFACE_PIXEL_GLSL } from './world-material.js'
import { createWorldMesh, fetchMesh } from './world.js'

// About walking pace for a machine, as D31 asks: 32 m sides take about 25 s.
export const CRUISE_SPEED = 1.5 // m/s
// A third of the cruise: slow enough that the turn reads as careful.
export const TURN_SPEED = 0.5 // m/s
// The lane is 4 m wide and the robot 0.8 m: an arc of 2 m cuts a square
// corner by 2 (sqrt 2 - 1) = 0.83 m at its middle, so the robot's inner side
// stays 0.8 m inside the lane's inner edge.
export const TURN_RADIUS = 2 // m
// Braking from cruise to turn speed takes 2 s and 2 m.
export const ACCELERATION = 0.5 // m/s^2

const BAKED_PROPS = '/baked/props/'

/** An angle wrapped into (-PI, PI]. */
const wrapAngle = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle))

/**
 * A straight from `from` to `to` (each { x, y, z }) driven from `slow` up to
 * at most `fast` and back down to `slow`, at `acceleration`. A straight too
 * short to reach `fast` peaks lower.
 */
function straight(from, to, yaw, slow, fast, acceleration) {
  const length = Math.hypot(to.x - from.x, to.z - from.z)
  const peak = Math.min(fast, Math.sqrt(slow * slow + acceleration * length))
  const rampTime = (peak - slow) / acceleration
  const rampLength = (peak * peak - slow * slow) / (2 * acceleration)
  const cruiseTime = (length - 2 * rampLength) / peak
  return {
    duration: 2 * rampTime + cruiseTime,
    /** Where it is, `t` seconds into the piece, and how fast it goes. */
    at(t) {
      let s, speed
      if (t < rampTime) {
        s = slow * t + (acceleration * t * t) / 2
        speed = slow + acceleration * t
      } else if (t < rampTime + cruiseTime) {
        s = rampLength + peak * (t - rampTime)
        speed = peak
      } else {
        const u = t - rampTime - cruiseTime
        s = length - rampLength + peak * u - (acceleration * u * u) / 2
        speed = peak - acceleration * u
      }
      const share = length > 0 ? s / length : 0
      return {
        x: from.x + (to.x - from.x) * share,
        y: from.y + (to.y - from.y) * share,
        z: from.z + (to.z - from.z) * share,
        yaw,
        speed,
      }
    },
  }
}

/**
 * An arc of `radius` from `start` (heading `yaw`), turning by `turn` radians
 * (positive turns toward +yaw), driven at `speed`.
 */
function arc(start, yaw, turn, radius, speed) {
  const length = radius * Math.abs(turn)
  const curvature = turn / length // radians of heading per metre
  return {
    duration: length / speed,
    at(t) {
      const heading = yaw + curvature * (t * speed)
      // The heading is (sin yaw, cos yaw) in x and z (shared/orientation.js:
      // yaw 0 faces +Z); integrated along the arc, that is:
      return {
        x: start.x + (Math.cos(yaw) - Math.cos(heading)) / curvature,
        y: start.y,
        z: start.z + (Math.sin(heading) - Math.sin(yaw)) / curvature,
        yaw: heading,
        speed,
      }
    },
  }
}

/**
 * The robot's loop through `corners`, as a pure function of time (see THE
 * ROUTE above).
 *
 * @param {{x:number, y:number, z:number}[]} corners  three or more, in driving order; the loop closes
 * @param {{ cruise?: number, turnSpeed?: number, radius?: number, acceleration?: number }} [options]
 * @returns {{ period: number, at: (t: number) => { x: number, y: number, z: number, yaw: number, speed: number } }}
 *   `at(t)` for any t, negative too: the pose and speed at t seconds; yaw 0
 *   faces +Z (shared/orientation.js)
 */
export function createRoute(corners, { cruise = CRUISE_SPEED, turnSpeed = TURN_SPEED, radius = TURN_RADIUS, acceleration = ACCELERATION } = {}) {
  const n = corners.length
  const headingTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z)
  // The point `distance` from a corner toward a heading's direction.
  const along = (p, yaw, distance) => ({ x: p.x + Math.sin(yaw) * distance, y: p.y, z: p.z + Math.cos(yaw) * distance })

  // Each corner's arc: where it starts and ends, and the headings in and out.
  const turns = corners.map((corner, i) => {
    const yawIn = headingTo(corners[(i + n - 1) % n], corner)
    const yawOut = headingTo(corner, corners[(i + 1) % n])
    const turn = wrapAngle(yawOut - yawIn)
    const cut = radius * Math.tan(Math.abs(turn) / 2) // from the corner to where the arc meets each side
    return { yawIn, yawOut, turn, start: along(corner, yawIn, -cut), end: along(corner, yawOut, cut) }
  })

  const pieces = []
  turns.forEach((corner, i) => {
    if (corner.turn !== 0) pieces.push(arc(corner.start, corner.yawIn, corner.turn, radius, turnSpeed))
    pieces.push(straight(corner.end, turns[(i + 1) % n].start, corner.yawOut, turnSpeed, cruise, acceleration))
  })
  const period = pieces.reduce((sum, piece) => sum + piece.duration, 0)

  return {
    period,
    at(t) {
      let left = ((t % period) + period) % period
      for (const piece of pieces) {
        if (left < piece.duration) return piece.at(left)
        left -= piece.duration
      }
      return pieces[0].at(0) // rounding at the very end of the period
    },
  }
}

/** The scene's route corners robot-route-0, -1, ... in order, or null if there are fewer than three. */
export function routeCorners(points = {}) {
  const corners = []
  while (points[`robot-route-${corners.length}`]) corners.push(points[`robot-route-${corners.length}`])
  return corners.length >= 3 ? corners : null
}

const VERTEX_SHADER = /* glsl */ `
  attribute vec2 face; // x: the palette index (world-geometry.js)
  ${FACE_LIGHT_GLSL}
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    // The object's matrix only turns and moves, so it turns the normal too.
    lightFace(int(face.x + 0.5), normalize(mat3(modelMatrix) * normal), 0.0);
    fogBehind(world.xyz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`

const FRAGMENT_SHADER = /* glsl */ `
  ${SURFACE_PIXEL_GLSL}
  void main() {
    gl_FragColor = vec4(surfaceColour(0.0, 1.0, 1.0 / gl_FragCoord.w), 1.0);
  }
`

/**
 * Load and draw the ball and the robot. No features of its own.
 *
 * @param {object} context  see "Registering features" in client/features.js
 * @param {THREE.Scene} context.scene
 * @param {ReturnType<import('./avatars.js').createAvatars>} context.avatars  their `lighting` is the world's light
 * @param {ReturnType<import('./clock.js').createClock>} context.clock
 * @param {ReturnType<import('./ball.js').createBallTracker>} context.ball
 * @param {{ points?: object }} context.level  the level the page predicts on; its points hold the route
 * @param {(listener: Function) => void} context.onFrame
 * @param {ReturnType<import('./world.js').registerWorld>} context.world  for follow() and halosFor()
 * @returns {{ loaded: Promise<void>, debugState: () => object }}
 */
export function registerMovers({ scene, avatars, clock, ball, level, onFrame, world }) {
  const material = new THREE.ShaderMaterial({
    defines: { LIGHTING: 0, GRAIN: 1, FOG: 1 },
    uniforms: { ...avatars.lighting },
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
  })
  world.follow(material)

  const corners = routeCorners(level.points)
  const route = corners && createRoute(corners)
  let ballObject = null
  let robot = null

  const ballLoaded = fetchMesh(`${BAKED_PROPS}soccer-ball.mesh.bin`).then((mesh) => {
    if (!mesh) return
    ballObject = createWorldMesh(mesh, material)
    ballObject.visible = false
    scene.add(ballObject)
  })
  // The halos need the colormap, which the world loads.
  const robotLoaded = !route ? null : Promise.all([fetchMesh(`${BAKED_PROPS}street-cleaner.mesh.bin`), world.loaded]).then(([mesh]) => {
    if (!mesh) return
    robot = createWorldMesh(mesh, material)
    robot.visible = false
    const halos = world.halosFor(mesh)
    if (halos) robot.add(halos)
    scene.add(robot)
  })
  const loaded = Promise.all([ballLoaded, robotLoaded]).catch((error) => {
    console.error(`[client] The ball or the robot could not be loaded (was "npm run bake" run?): ${error.message}`)
  })

  let robotPose = null
  onFrame(() => {
    if (ballObject) {
      const b = ball.current()
      ballObject.visible = b !== null
      if (b) {
        ballObject.position.set(b.x, b.y, b.z)
        ballObject.quaternion.set(b.qx, b.qy, b.qz, b.qw)
      }
    }
    if (robot) {
      robot.visible = clock.isSynced()
      robotPose = robot.visible ? route.at(clock.serverNow()) : null
      if (robotPose) {
        robot.position.set(robotPose.x, robotPose.y, robotPose.z)
        robot.quaternion.copy(orientationFromYawPitch(robotPose.yaw, 0))
      }
    }
  })

  return {
    /** Settles when loading has ended, whether it worked or not. */
    loaded,

    /** For window.debugState: the robot's pose this frame (null when not drawn) and whether the ball is drawn. */
    debugState: () => ({ robot: robotPose, ballDrawn: ballObject?.visible ?? false }),
  }
}
