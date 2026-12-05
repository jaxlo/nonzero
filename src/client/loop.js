// Client-side game loop: fixed-timestep prediction inside a free-running
// render loop.
//
// requestAnimationFrame fires at whatever rate the display runs (60, 120,
// 144 Hz...) and the physics must not depend on that, so real elapsed time is
// poured into an accumulator and the simulation is stepped in whole FIXED_DT
// chunks (shared/timestep.js), exactly like the server. Each fixed tick:
//
//   1. sample the input for this tick (seq = tick index),
//   2. predict: apply it to the local body and step the local world,
//   3. send the same input to the server.
//
// Each rendered frame then draws the local player interpolated between the
// previous and current physics states (so 30 Hz physics looks smooth at any
// frame rate), positions the camera, and updates the remote players. The
// loop does not know what a player looks like: it hands the drawn position
// and yaw to `drawPlayer`.
//
// The camera wants to be CAMERA_DISTANCE behind the player and CAMERA_HEIGHT
// above, looking at them. The camera boom (client/camera.js) then pulls it
// in along the line to the player's head as far as the level requires, so it
// never ends up inside a wall. Only the position is pulled in: the direction
// of view stays the one from the wanted place, so the picture does not swing
// when the camera slides.
//
// Reconciliation happens outside this file, when a state message arrives
// (client/main.js). If it moves the body, applyCorrection() is told by how
// much: the interpolation's previous position is shifted along so the blend
// stays continuous, and the shift is handed to the correction smoother
// (client/smoothing.js) so the drawn player glides to the corrected place over
// a few frames instead of popping. The camera follows the drawn position, so
// it glides too.
//
// The loop also times itself for the profiler (client/profiler.js): how long
// the frame took in total and how much of that was spent on the CPU in each of
// three stages (fixed ticks, scene update, render submit). onFrame receives
// those numbers for the frame that just ENDED, at the start of the next one,
// before anything is drawn. That order matters: a listener may resize the
// drawing buffer (dynamic resolution), which clears the canvas, and a canvas
// cleared after its frame was drawn would be shown blank.

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { getCameraBasisFromYaw } from '../shared/orientation.js'
import { buildInputMessage } from '../shared/protocol.js'
import { createCorrectionSmoother } from './smoothing.js'

// Spiral-of-death guards, same reasoning as the server loop: clamp how much
// time one frame may add (tab was in the background, GC pause), cap the steps
// per frame, and drop whatever is still left so alpha stays in [0, 1).
const MAX_FRAME_DELTA = 0.1
const MAX_STEPS_PER_FRAME = 5

// Third-person camera placement relative to the player.
const CAMERA_DISTANCE = 8
const CAMERA_HEIGHT = 3

export function startClientLoop({
  playerBody, camera, renderer, scene,
  input, network, predictor, remotePlayers, cameraBoom, isReady, onFrame,
  drawPlayer, // (position: { x, y, z }, yaw) => void, once per frame, see client/avatars.js
  fixedCamera = null, // debug only: { position: [x,y,z], target: [x,y,z] }, see client/debug.js
  gpuTimer = null,    // from client/gpu-timer.js; null where the browser cannot time the GPU
}) {
  const acc = new FixedTimestepAccumulator()
  const smoother = createCorrectionSmoother()
  let prevPos = { ...playerBody.translation() }
  let lastTime = performance.now()
  let stages = { simMs: 0, sceneMs: 0, renderMs: 0 } // CPU time per stage of the previous frame

  function renderLoop() {
    const now = performance.now()
    if (onFrame) onFrame({ frameMs: now - lastTime, ...stages })
    const frameDt = Math.min((now - lastTime) / 1000, MAX_FRAME_DELTA)
    acc.update(frameDt)
    lastTime = now

    // --- Simulate ---
    const simStart = performance.now() // after onFrame, so its own cost is in no stage
    let steps = 0
    while (acc.shouldStep() && steps < MAX_STEPS_PER_FRAME) {
      prevPos = { ...playerBody.translation() }

      const snapshot = input.sample(acc.tick)
      const teleported = predictor.step(snapshot)
      // A respawn moves the body far in one tick. Interpolating from the old
      // position would draw a one-tick glide across the map; snap instead.
      if (teleported) prevPos = { ...playerBody.translation() }
      // Only talk to the server once it has told us who we are (welcome).
      if (isReady()) network.send(buildInputMessage(snapshot))

      acc.consume()
      steps++
    }
    if (acc.shouldStep()) acc.reset() // still behind after the cap: shed the backlog

    // --- Update the scene ---
    const sceneStart = performance.now()
    const alpha = acc.alpha()
    const cur = playerBody.translation()
    const visual = smoother.advance(frameDt) // fading remainder of recent corrections
    const pos = {
      x: prevPos.x + (cur.x - prevPos.x) * alpha + visual.x,
      y: prevPos.y + (cur.y - prevPos.y) * alpha + visual.y,
      z: prevPos.z + (cur.z - prevPos.z) * alpha + visual.z,
    }

    // The figure and camera use the LIVE yaw/pitch so mouse look is smooth at
    // frame rate; the body only needs the per-tick yaw.
    const yaw = input.getYaw()
    const pitch = input.getPitch()
    drawPlayer(pos, yaw)

    if (fixedCamera) {
      camera.position.set(...fixedCamera.position)
      camera.lookAt(...fixedCamera.target)
    } else {
      const { forward } = getCameraBasisFromYaw(yaw, pitch)
      camera.position.set(pos.x, pos.y, pos.z).addScaledVector(forward, -CAMERA_DISTANCE)
      camera.position.y += CAMERA_HEIGHT
      camera.lookAt(pos.x, pos.y, pos.z)
      const allowed = cameraBoom.place(pos, camera.position, frameDt)
      camera.position.set(allowed.x, allowed.y, allowed.z)
    }

    remotePlayers.update()

    // --- Render ---
    // "Render" is the CPU side only: Three.js walking the scene and issuing
    // WebGL calls. The GPU does the actual drawing later, on its own time,
    // which only the GPU timer can see.
    const renderStart = performance.now()
    gpuTimer?.begin()
    renderer.render(scene, camera)
    gpuTimer?.end()
    const renderEnd = performance.now()
    stages = { simMs: sceneStart - simStart, sceneMs: renderStart - sceneStart, renderMs: renderEnd - renderStart }
    requestAnimationFrame(renderLoop)
  }

  requestAnimationFrame(renderLoop)

  return {
    /**
     * Reconciliation moved the body's present by this much. Shift the
     * interpolation's "previous" position along so the blend stays continuous,
     * and let the smoother hide the shift from the viewer.
     * @param {{dx:number, dy:number, dz:number}} delta
     */
    applyCorrection(delta) {
      prevPos.x += delta.dx
      prevPos.y += delta.dy
      prevPos.z += delta.dz
      smoother.absorb(delta)
    },

    /**
     * The body was placed somewhere new outside of a tick (the welcome message
     * put it at the spawn point). Restart the interpolation there, so the first
     * frames do not draw a streak from wherever the body was before.
     */
    snapToBody() {
      prevPos = { ...playerBody.translation() }
    },

    /** How far the drawn player currently is from its physics position (HUD). */
    visualOffset() { return smoother.magnitude() },
  }
}
