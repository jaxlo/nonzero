// Client-side fixed-timestep game loop.
//
// Each fixed tick: sample input, predict (applyMovementInput + world.step),
// record for reconciliation, and send input at the lower send rate.
// Each render frame: interpolate the local mesh, position the camera, and
// interpolate remote players.

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { sampleInput, getYaw, getPitch, commitSentYaw } from './input.js'
import { applyMovementInput } from '../shared/movement.js'
import { orientationFromYawPitch, getCameraBasisFromYaw } from '../shared/orientation.js'
import { buildInputMessage } from '../shared/protocol.js'
import { INPUT_SEND_EVERY_TICKS } from '../shared/constants.js'

// Prevent spiral-of-death: clamp the per-frame delta (tab backgrounded, GC
// pause) and cap steps per frame so we shed backlog instead of amplifying it.
const MAX_FRAME_DELTA = 0.1
const MAX_STEPS_PER_FRAME = 5

export function startClientLoop({
  world, playerBody, playerMesh, camera, renderer, scene,
  network, reconciler, remotePlayers, getPlayerId, onTick, onFrame,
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

      const tick = acc.tick
      const isSendTick = tick % INPUT_SEND_EVERY_TICKS === 0

      // Commit the live yaw as the held prediction yaw BEFORE sampling, so
      // the entire send interval predicts with one consistent yaw.
      if (isSendTick) commitSentYaw()

      const input = sampleInput(tick)
      applyMovementInput(playerBody, input)
      world.step()
      reconciler.record(tick, input, playerBody)

      if (isSendTick) {
        const id = getPlayerId()
        if (id) network.send(buildInputMessage({ playerId: id, tick, ...input }))
      }

      acc.consume()
      if (onTick) onTick(tick)
      steps++
    }
    // If the step cap was hit we are still behind. Drop the leftover time:
    // otherwise alpha() below would exceed 1 and the render would extrapolate
    // past the current physics state, then jump back next frame.
    if (acc.shouldStep()) acc.reset()

    // --- Render ---
    if (reconciler.consumeCorrection()) {
      prevPos = { ...playerBody.translation() }
    }

    const alpha = acc.alpha()
    const cur = playerBody.translation()
    const pos = {
      x: prevPos.x + (cur.x - prevPos.x) * alpha,
      y: prevPos.y + (cur.y - prevPos.y) * alpha,
      z: prevPos.z + (cur.z - prevPos.z) * alpha,
    }

    // Mesh + camera use the LIVE yaw/pitch for smooth mouse rotation.
    const yaw = getYaw()
    playerMesh.position.set(pos.x, pos.y, pos.z)
    playerMesh.quaternion.copy(orientationFromYawPitch(yaw, 0))

    const pitch = getPitch()
    const { forward } = getCameraBasisFromYaw(yaw, pitch)
    camera.position.copy(playerMesh.position).addScaledVector(forward, -8)
    camera.position.y += 3
    camera.lookAt(playerMesh.position)

    remotePlayers.update()
    renderer.render(scene, camera)
    if (onFrame) onFrame() // once per rendered frame, unlike onTick (once per physics step)
    requestAnimationFrame(renderLoop)
  }

  requestAnimationFrame(renderLoop)
}
