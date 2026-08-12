// Client-side fixed-timestep game loop.
//
// Per netcode.md §1:
//   "Run physics on a fixed timestep, decoupled from render framerate
//    (Three.js render loop stays free-running at whatever FPS)."
//
// Per netcode.md §3 (client-side prediction):
//   "On every tick, the client:
//    1. Grabs current input.
//    2. Immediately applies it to its own local Rapier rigid body.
//    3. Renders the result immediately."
//
// The render loop (requestAnimationFrame) is free-running.  Inside it,
// we accumulate real delta time and step physics in fixed FIXED_DT chunks.
// Between physics steps, we interpolate the rendered transform using an
// alpha value from the accumulator.
//
// Orientation: the player's facing is owned by the Rapier body's quaternion
// (written each tick in shared/movement.js). The mesh and the camera both
// read that quaternion back via shared/orientation.js — no hand-rolled trig
// and no separate yaw float that can drift out of sync with the body.

import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { sampleInput, getPitch } from './input.js'
import { applyMovementInput } from '../shared/movement.js'
import { asQuaternion, getCameraBasis } from '../shared/orientation.js'

/**
 * Start the client's fixed-timestep game loop.
 *
 * @param {RAPIER.World} world
 * @param {RAPIER.RigidBody} playerBody
 * @param {THREE.Object3D} playerMesh   — the visual player mesh to sync
 * @param {THREE.PerspectiveCamera} camera
 * @param {THREE.WebGLRenderer} renderer
 * @param {THREE.Scene} scene
 * @param {function(number): void} onTick  — called after each physics step
 */
export function startClientLoop(world, playerBody, playerMesh, camera, renderer, scene, onTick) {
  const acc = new FixedTimestepAccumulator()

  // Store previous physics position for render interpolation.
  // We snapshot BEFORE each physics step, so we can lerp between the pre-step
  // and post-step position using the accumulator alpha. Rotation is read
  // directly from the body's quaternion at render time (it is driven solely
  // by our setRotation each tick and locked against physics perturbation),
  // so it needs no separate interpolation state.
  let prevPos = { x: 0, y: 0, z: 0 }

  // Initialize prevPos from the body's starting position
  const startPos = playerBody.translation()
  prevPos = { x: startPos.x, y: startPos.y, z: startPos.z }

  let lastTime = performance.now()

  function renderLoop() {
    const now = performance.now()
    const realDeltaSeconds = (now - lastTime) / 1000
    lastTime = now

    // Accumulate real elapsed time
    acc.update(realDeltaSeconds)

    // Step physics in fixed chunks
    while (acc.shouldStep()) {
      // Snapshot current position BEFORE stepping (for interpolation)
      const pos = playerBody.translation()
      prevPos = { x: pos.x, y: pos.y, z: pos.z }

      // 1. Sample input for this tick
      const input = sampleInput(acc.tick)

      // 2. Apply input to the local player body (prediction). This writes the
      //    yaw into the body's quaternion (the single source of truth for
      //    facing) and applies the movement impulse derived from it.
      applyMovementInput(playerBody, input)

      // 3. Step the physics world with fixed dt (set via world.timestep)
      world.step()

      acc.consume()

      if (onTick) {
        onTick(acc.tick)
      }
    }

    // 4. Render — interpolate between previous and current physics position
    const alpha = acc.alpha()

    const currentPos = playerBody.translation()
    const interpPos = {
      x: prevPos.x + (currentPos.x - prevPos.x) * alpha,
      y: prevPos.y + (currentPos.y - prevPos.y) * alpha,
      z: prevPos.z + (currentPos.z - prevPos.z) * alpha,
    }

    // Sync the visual player mesh with the interpolated position, and point
    // it along the body's orientation quaternion (single source of truth).
    playerMesh.position.set(interpPos.x, interpPos.y, interpPos.z)
    playerMesh.quaternion.copy(asQuaternion(playerBody.rotation()))

    // --- Third-person camera (follows the player, orbits with look) ---
    // The camera orbits behind the player using the body's yaw (read from its
    // quaternion) composed with the live pitch — all derived from the one
    // orientation module, no hand-rolled sin/cos.
    const pitch = getPitch()
    const { forward } = getCameraBasis(playerBody.rotation(), pitch)
    camera.position.copy(playerMesh.position).addScaledVector(forward, -8)
    camera.position.y += 3
    camera.lookAt(playerMesh.position)

    // Render is free-running (decoupled from fixed timestep)
    renderer.render(scene, camera)

    requestAnimationFrame(renderLoop)
  }

  requestAnimationFrame(renderLoop)
}
