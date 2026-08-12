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

import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import { FixedTimestepAccumulator } from '../shared/timestep.js'
import { sampleInput, getYaw, getPitch } from './input.js'
import { inputToImpulse } from '../shared/input.js'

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

  // Store previous physics state for render interpolation.
  // We snapshot BEFORE each physics step, so we can lerp between
  // the pre-step and post-step states using the accumulator alpha.
  let prevPos = { x: 0, y: 0, z: 0 }
  let prevRotY = 0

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
      // Snapshot current state BEFORE stepping (for interpolation)
      const pos = playerBody.translation()
      prevPos = { x: pos.x, y: pos.y, z: pos.z }

      // 1. Sample input for this tick
      const input = sampleInput(acc.tick)

      // 2. Apply input to the local player body (prediction)
      const impulse = inputToImpulse(input)
      playerBody.applyImpulse(
        new RAPIER.Vector3(impulse.x, 0, impulse.z),
        true
      )

      // 3. Step the physics world with fixed dt (set via world.timestep)
      world.step()

      // Track yaw for mesh rotation
      prevRotY = input.yaw

      acc.consume()

      if (onTick) {
        onTick(acc.tick)
      }
    }

    // 4. Render — interpolate between previous and current physics state
    const alpha = acc.alpha()

    const currentPos = playerBody.translation()
    const interpPos = {
      x: prevPos.x + (currentPos.x - prevPos.x) * alpha,
      y: prevPos.y + (currentPos.y - prevPos.y) * alpha,
      z: prevPos.z + (currentPos.z - prevPos.z) * alpha,
    }

    // Sync the visual player mesh with the interpolated physics state
    playerMesh.position.set(interpPos.x, interpPos.y, interpPos.z)
    playerMesh.rotation.y = prevRotY

    // --- Third-person camera (follows the player mesh) ---
    // Per original code: camera sits behind and above the player, looking down
    const yaw = getYaw()
    const pitch = getPitch()

    const forwardVec = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw))
    camera.position.copy(playerMesh.position).addScaledVector(forwardVec, -8)
    camera.position.y += 3 - Math.sin(pitch) * 4
    camera.lookAt(playerMesh.position)

    // Render is free-running (decoupled from fixed timestep)
    renderer.render(scene, camera)

    requestAnimationFrame(renderLoop)
  }

  requestAnimationFrame(renderLoop)
}
