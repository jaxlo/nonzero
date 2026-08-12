// Client entry point — wires rendering, input, physics, networking,
// prediction/reconciliation, and the fixed-timestep loop.
//
// Local player: predicted locally for responsiveness, reconciled to server
// authority via tick-based replay. Remote players: interpolated wireframes.

import { initClientPhysics } from './physics.js'
import { createRenderer, createFloor, createFpsCounter, updateFpsCounter } from './renderer.js'
import { setupPointerLock } from './input.js'
import { startClientLoop } from './loop.js'
import { createNetwork } from './network.js'
import { createClock } from './clock.js'
import { createReconciler } from './reconcile.js'
import { createRemotePlayers } from './remote-players.js'
import { TICK_RATE_HZ, WS_PORT } from '../shared/constants.js'
import { getBasis, assertValidBasis } from '../shared/orientation.js'
import { buildPingMessage } from '../shared/protocol.js'
import player from './player.js'

// --- Bootstrap ---

const canvas = document.querySelector('canvas.webgl')
const { scene, camera, renderer } = createRenderer(canvas)
createFloor(scene)
setupPointerLock(canvas)

const { world, playerBody } = await initClientPhysics()
assertValidBasis(getBasis(0), 'init yaw=0')
scene.add(player)

const clock = createClock()
const reconciler = createReconciler({ world, body: playerBody, clock })
const remotePlayers = createRemotePlayers(scene, clock)

let localPlayerId = null
const network = createNetwork({ port: WS_PORT })

network.onWelcome((msg) => {
  localPlayerId = msg.playerId
  player.material.color.set(msg.color)
  // Snap to the server's spawn and zero velocity (the body has been falling
  // since page load; without resetting it overshoots until the first state).
  playerBody.setTranslation({ x: msg.spawnX, y: 10, z: msg.spawnZ }, true)
  playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
})

network.onPong((msg) => {
  if (typeof msg.t === 'number') clock.recordPong(msg.t)
})

network.onState((state) => {
  // Capture the skew BEFORE updating the clock — using the post-update offset
  // for this same state would re-introduce the one-way-latency bias.
  const skew = clock.offset()
  clock.update(state.serverTime)

  if (localPlayerId === null) return

  reconciler.reconcile(state, localPlayerId, skew)
  remotePlayers.onState(state, localPlayerId)
})

network.onPlayerLeft((msg) => remotePlayers.removePlayer(msg.playerId))

network.onDisconnect(() => {
  console.warn('[client] Lost connection to the server')
  clearInterval(pingInterval)
})

// Probe RTT for clock-skew correction (see clock.js).
const pingInterval = setInterval(() => {
  if (network.isConnected()) network.send(buildPingMessage(performance.now() / 1000))
}, 1000)

// --- Start the loop ---

const fpsCounter = createFpsCounter()
console.log(`[client] Starting fixed-timestep loop at ${TICK_RATE_HZ}Hz`)

startClientLoop({
  world, playerBody, playerMesh: player, camera, renderer, scene,
  network, reconciler, remotePlayers,
  getPlayerId: () => localPlayerId,
  onTick: () => updateFpsCounter(fpsCounter, 1 + remotePlayers.count()),
})
