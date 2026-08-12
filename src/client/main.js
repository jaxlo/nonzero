// Client entry point — wires together rendering, input, physics, and the
// fixed-timestep game loop.
//
// Per netcode.md §11 step 1:
//   "Fixed-timestep loop on both client and server, Rapier stepping
//    identically in isolation (no networking yet) — verify stability first."
//
// For step 1 there is NO WebSocket connection.  The client runs its own
// local Rapier world, reads keyboard/mouse input, and renders via Three.js.
// The server runs its own identical world independently.

import { initClientPhysics } from './physics.js'
import { createRenderer, createFloor, createFpsCounter, updateFpsCounter } from './renderer.js'
import { setupPointerLock } from './input.js'
import { startClientLoop } from './loop.js'
import { FIXED_DT, TICK_RATE_HZ } from '../shared/constants.js'
import { getBasis, assertValidBasis } from '../shared/orientation.js'
import player from './player.js'

// --- Bootstrap ---

// 1. Create the Three.js renderer, scene, camera
const canvas = document.querySelector('canvas.webgl')
const { scene, camera, renderer, sizes } = createRenderer(canvas)

// 2. Create the floor (visual)
createFloor(scene)

// 3. Set up input handling (pointer lock for mouse look, keyboard for WASD)
setupPointerLock(canvas)

// 4. Initialize the client's physics world (same gravity, floor, player body as server)
const { world, playerBody } = await initClientPhysics()

// 4a. Validate the orientation convention once at startup. In dev this
// throws immediately if forward/right ever stop being orthonormal — catching
// the entire class of "movement disagrees with facing" bug at load / on
// hot-reload instead of at runtime. (It is a no-op in production.)
assertValidBasis(getBasis(0), 'init yaw=0')

// 5. Add the player mesh to the scene
scene.add(player)

// 6. Set up FPS counter
const fpsCounter = createFpsCounter()

// --- Start the fixed-timestep game loop ---

console.log(`[client] Starting fixed-timestep loop at ${TICK_RATE_HZ}Hz (FIXED_DT=${FIXED_DT.toFixed(4)}s)`)

startClientLoop(world, playerBody, player, camera, renderer, scene, (tick) => {
  // Update FPS counter
  updateFpsCounter(fpsCounter, 1)
})
