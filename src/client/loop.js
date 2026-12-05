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
// frame rate), positions the camera, and updates the remote players.
//
// Reconciliation happens outside this file, when a state message arrives
// (client/main.js). If it moves the body, applyCorrection() is told by how
// much so that the interpolation does not briefly blend from a stale
// position. A later commit adds visual smoothing of that shift.

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { orientationFromYawPitch, getCameraBasisFromYaw } from '../shared/orientation.js'
import { buildInputMessage } from '../shared/protocol.js'

// Spiral-of-death guards, same reasoning as the server loop: clamp how much
// time one frame may add (tab was in the background, GC pause), cap the steps
// per frame, and drop whatever is still left so alpha stays in [0, 1).
const MAX_FRAME_DELTA = 0.1
const MAX_STEPS_PER_FRAME = 5

// Third-person camera placement relative to the player.
const CAMERA_DISTANCE = 8
const CAMERA_HEIGHT = 3

export function startClientLoop({
  playerBody, playerMesh, camera, renderer, scene,
  input, network, predictor, remotePlayers, isReady, onFrame,
}) {
  const acc = new FixedTimestepAccumulator()
  let prevPos = { ...playerBody.translation() }
  let lastTime = performance.now()

  function renderLoop() {
    const now = performance.now()
    acc.update(Math.min((now - lastTime) / 1000, MAX_FRAME_DELTA))
    lastTime = now

    let steps = 0
    while (acc.shouldStep() && steps < MAX_STEPS_PER_FRAME) {
      prevPos = { ...playerBody.translation() }

      const snapshot = input.sample(acc.tick)
      predictor.step(snapshot)
      // Only talk to the server once it has told us who we are (welcome).
      if (isReady()) network.send(buildInputMessage(snapshot))

      acc.consume()
      steps++
    }
    if (acc.shouldStep()) acc.reset() // still behind after the cap: shed the backlog

    // --- Render ---
    const alpha = acc.alpha()
    const cur = playerBody.translation()
    const pos = {
      x: prevPos.x + (cur.x - prevPos.x) * alpha,
      y: prevPos.y + (cur.y - prevPos.y) * alpha,
      z: prevPos.z + (cur.z - prevPos.z) * alpha,
    }

    // The mesh and camera use the LIVE yaw/pitch so mouse look is smooth at
    // frame rate; the body only needs the per-tick yaw.
    const yaw = input.getYaw()
    const pitch = input.getPitch()
    playerMesh.position.set(pos.x, pos.y, pos.z)
    playerMesh.quaternion.copy(orientationFromYawPitch(yaw, 0))

    const { forward } = getCameraBasisFromYaw(yaw, pitch)
    camera.position.copy(playerMesh.position).addScaledVector(forward, -CAMERA_DISTANCE)
    camera.position.y += CAMERA_HEIGHT
    camera.lookAt(playerMesh.position)

    remotePlayers.update()
    renderer.render(scene, camera)
    if (onFrame) onFrame()
    requestAnimationFrame(renderLoop)
  }

  requestAnimationFrame(renderLoop)

  return {
    /**
     * Reconciliation moved the body's present by this much; shift the
     * interpolation's "previous" position along so the blend stays continuous.
     * @param {{dx:number, dy:number, dz:number}} delta
     */
    applyCorrection(delta) {
      prevPos.x += delta.dx
      prevPos.y += delta.dy
      prevPos.z += delta.dz
    },
  }
}
