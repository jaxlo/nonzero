// Client-side fixed-timestep game loop.
//
// Per netcode.md §1: physics runs on a fixed timestep decoupled from render
// framerate. Per §3 the client predicts the local player every tick for
// responsiveness and renders the result immediately. Per §6 everything that
// isn't the local player is interpolated (handled by remotePlayers).
//
// Each fixed tick:
//   1. Sample input.
//   2. Apply it to the local predicted Rapier body (shared applyMovementInput —
//      identical to the server's authoritative path).
//   3. Step the local world.
//   4. Record the predicted state for snap-to-server reconciliation.
//   5. Every INPUT_SEND_EVERY_TICKS, send the input to the server.
//
// Each render frame: interpolate the local mesh between physics states, point
// the camera from the body's orientation quaternion, and interpolate all
// remote players to the delayed render time.

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { sampleInput, getPitch } from './input.js'
import { applyMovementInput } from '../shared/movement.js'
import { asQuaternion, getCameraBasis } from '../shared/orientation.js'
import { buildInputMessage } from '../shared/protocol.js'
import { INPUT_SEND_EVERY_TICKS } from '../shared/constants.js'

/**
 * @param {object} opts
 * @param {RAPIER.World} opts.world
 * @param {RAPIER.RigidBody} opts.playerBody
 * @param {THREE.Object3D} opts.playerMesh
 * @param {THREE.PerspectiveCamera} opts.camera
 * @param {THREE.WebGLRenderer} opts.renderer
 * @param {THREE.Scene} opts.scene
 * @param {{ send: (msg: any) => void, isConnected: () => boolean }} opts.network
 * @param {{ record: (b: RAPIER.RigidBody) => void, reconcile: (s: any, id: string, b: RAPIER.RigidBody) => void }} opts.reconciler
 * @param {{ update: () => void }} opts.remotePlayers
 * @param {() => (string|null)} opts.getPlayerId
 * @param {function(number): void} [opts.onTick]
 */
export function startClientLoop({
  world, playerBody, playerMesh, camera, renderer, scene,
  network, reconciler, remotePlayers, getPlayerId, onTick,
}) {
  const acc = new FixedTimestepAccumulator()

  // Previous physics position for render interpolation (rotation is read
  // straight from the body's quaternion each frame).
  let prevPos = { x: 0, y: 0, z: 0 }
  const startPos = playerBody.translation()
  prevPos = { x: startPos.x, y: startPos.y, z: startPos.z }

  let lastTime = performance.now()

  function renderLoop() {
    const now = performance.now()
    const realDeltaSeconds = (now - lastTime) / 1000
    lastTime = now

    acc.update(realDeltaSeconds)

    while (acc.shouldStep()) {
      const pos = playerBody.translation()
      prevPos = { x: pos.x, y: pos.y, z: pos.z }

      // 1. Sample input for this tick.
      const input = sampleInput(acc.tick)

      // 2. Predict: apply input to the local body (same path the server uses).
      applyMovementInput(playerBody, input)

      // 3. Step the local physics world.
      world.step()

      // 4. Record predicted state for snap-to-server comparison.
      reconciler.record(playerBody)

      const tick = acc.tick

      // 5. Send input to the server at the lower send rate.
      if (tick % INPUT_SEND_EVERY_TICKS === 0) {
        const id = getPlayerId()
        if (id) {
          network.send(buildInputMessage({
            playerId: id,
            tick,
            forward: input.forward,
            backward: input.backward,
            left: input.left,
            right: input.right,
            yaw: input.yaw,
            timestamp: performance.now() / 1000,
          }))
        }
      }

      acc.consume()

      if (onTick) onTick(tick)
    }

    // --- Render ---
    const alpha = acc.alpha()
    const currentPos = playerBody.translation()
    const interpPos = {
      x: prevPos.x + (currentPos.x - prevPos.x) * alpha,
      y: prevPos.y + (currentPos.y - prevPos.y) * alpha,
      z: prevPos.z + (currentPos.z - prevPos.z) * alpha,
    }

    // Local player mesh follows the predicted (interpolated) body, oriented
    // by the body's quaternion — the single source of truth for facing.
    playerMesh.position.set(interpPos.x, interpPos.y, interpPos.z)
    playerMesh.quaternion.copy(asQuaternion(playerBody.rotation()))

    // Third-person camera orbits behind the player using the body's yaw
    // (from its quaternion) composed with the live pitch.
    const pitch = getPitch()
    const { forward } = getCameraBasis(playerBody.rotation(), pitch)
    camera.position.copy(playerMesh.position).addScaledVector(forward, -8)
    camera.position.y += 3
    camera.lookAt(playerMesh.position)

    // Remote players interpolate to the delayed render time.
    remotePlayers.update()

    renderer.render(scene, camera)
    requestAnimationFrame(renderLoop)
  }

  requestAnimationFrame(renderLoop)
}
