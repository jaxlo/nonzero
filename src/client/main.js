// Client entry point — wires together rendering, input, physics, the
// network connection, prediction/reconciliation, and the fixed-timestep loop.
//
// Local player: predicted locally for responsiveness, snapped to the server's
// authoritative state when it disagrees (no replay yet).
// Remote players: rendered as interpolated wireframe capsules.

import { initClientPhysics } from './physics.js'
import { createRenderer, createFloor, createFpsCounter, updateFpsCounter } from './renderer.js'
import { setupPointerLock } from './input.js'
import { startClientLoop } from './loop.js'
import { createNetwork } from './network.js'
import { createClock } from './clock.js'
import { createReconciler } from './reconcile.js'
import { createRemotePlayers } from './remote-players.js'
import { FIXED_DT, TICK_RATE_HZ, WS_PORT } from '../shared/constants.js'
import { getBasis, assertValidBasis } from '../shared/orientation.js'
import player from './player.js'

// --- Bootstrap ---

// 1. Three.js renderer, scene, camera
const canvas = document.querySelector('canvas.webgl')
const { scene, camera, renderer, sizes } = createRenderer(canvas)

// 2. Visual floor
createFloor(scene)

// 3. Input (pointer lock for mouse look, keyboard for WASD)
setupPointerLock(canvas)

// 4. Local predicted physics world (same gravity/floor as server)
const { world, playerBody } = await initClientPhysics()

// 4a. Validate the orientation convention once at startup (dev invariant).
assertValidBasis(getBasis(0), 'init yaw=0')

// 5. Add the local player mesh to the scene
scene.add(player)

// 6. Multiplayer wiring: clock sync, reconciliation, remote players, network
const clock = createClock()
const reconciler = createReconciler(clock)
const remotePlayers = createRemotePlayers(scene, clock)

// The server assigns our id on connect; until then we don't know who we are.
let localPlayerId = null

const network = createNetwork({ port: WS_PORT })

network.onWelcome((msg) => {
  localPlayerId = msg.playerId
  // The server assigns each player a unique color — show it on the local mesh.
  player.material.color.set(msg.color)
  console.log(`[client] Joined as player ${msg.playerId} (color ${msg.color})`)
})

network.onState((state) => {
  // Sync the client/server clock first (needed for reconcile + interpolation).
  clock.update(state.serverTime)

  if (localPlayerId === null) return // don't know who we are yet — skip

  // Snap local player to server authority if prediction diverged.
  reconciler.reconcile(state, localPlayerId, playerBody)

  // Feed remote-player snapshots for interpolation (skips the local player).
  remotePlayers.onState(state, localPlayerId)
})

network.onPlayerLeft((msg) => {
  remotePlayers.removePlayer(msg.playerId)
})

network.onDisconnect(() => {
  console.warn('[client] Lost connection to the server')
})

// 7. FPS counter
const fpsCounter = createFpsCounter()

// --- Start the fixed-timestep game loop ---

console.log(`[client] Starting fixed-timestep loop at ${TICK_RATE_HZ}Hz (FIXED_DT=${FIXED_DT.toFixed(4)}s)`)

startClientLoop({
  world,
  playerBody,
  playerMesh: player,
  camera,
  renderer,
  scene,
  network,
  reconciler,
  remotePlayers,
  getPlayerId: () => localPlayerId,
  onTick: (tick) => {
    // Update the FPS counter (and report total player count: local + remotes)
    updateFpsCounter(fpsCounter, 1 + remotePlayers.count())
  },
})
