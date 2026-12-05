// Client entry point: wires rendering, input, physics, networking, prediction
// and the loop together.
//
// Local player:   predicted locally for responsiveness (client/prediction.js),
//                 corrected against server states by exact replay.
// Remote players: wireframes interpolated between server snapshots
//                 (client/remote-players.js).

import { initClientPhysics } from './physics.js'
import { createRenderer, createFloor } from './renderer.js'
import { createInput } from './input.js'
import { startClientLoop } from './loop.js'
import { createNetwork } from './network.js'
import { createClock } from './clock.js'
import { createPredictor } from './prediction.js'
import { createRemotePlayers } from './remote-players.js'
import { createHud } from './hud.js'
import { getBasis, assertValidBasis } from '../shared/orientation.js'
import { buildPingMessage } from '../shared/protocol.js'
import player from './player.js'

// --- Bootstrap ---------------------------------------------------------------

const canvas = document.querySelector('canvas.webgl')
const { scene, camera, renderer } = createRenderer(canvas)
createFloor(scene)
const input = createInput({ canvas })
const hud = createHud(document.getElementById('hud'))

const { world, playerBody } = await initClientPhysics()
assertValidBasis(getBasis(0), 'init yaw=0') // dev-only sanity check of the orientation convention
scene.add(player)

const clock = createClock()
const predictor = createPredictor({ world, body: playerBody })
const remotePlayers = createRemotePlayers(scene, clock)

let localPlayerId = null
const network = createNetwork()

// --- Network events ----------------------------------------------------------

network.onWelcome((msg) => {
  localPlayerId = msg.playerId
  player.material.color.set(msg.color)

  // Start from the server's spawn with no velocity and no stale predictions:
  // the body has been sitting at the origin since page load.
  playerBody.setTranslation(msg.spawn, true)
  playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
  predictor.setSpawn(msg.spawn)
  predictor.reset()
  loop.snapToBody()

  remotePlayers.clear()
  for (const p of msg.players) remotePlayers.addPlayer(p.playerId, p.color)
})

network.onPlayerJoined((msg) => remotePlayers.addPlayer(msg.playerId, msg.color))
network.onPlayerLeft((msg) => remotePlayers.removePlayer(msg.playerId))

network.onPong((msg) => {
  if (typeof msg.t === 'number') clock.recordPong(msg.t)
})

network.onState((state) => {
  clock.update(state.serverTime)
  if (localPlayerId === null) return

  remotePlayers.onState(state, localPlayerId)

  const me = state.players[localPlayerId]
  if (me) {
    const correction = predictor.reconcile(me, state.ack)
    if (correction) loop.applyCorrection(correction)
  }
})

network.onDisconnect(() => {
  console.warn('[client] Lost connection to the server')
  localPlayerId = null
  clearInterval(pingInterval)
})

// Probe round-trip time once a second (for the HUD and the clock estimate).
const pingInterval = setInterval(() => {
  if (network.isConnected()) network.send(buildPingMessage(performance.now() / 1000))
}, 1000)

// --- Start the loop ----------------------------------------------------------

const loop = startClientLoop({
  playerBody, playerMesh: player, camera, renderer, scene,
  input, network, predictor, remotePlayers,
  isReady: () => localPlayerId !== null,
  onFrame: () => {
    hud.frame()
    hud.update(() => ({
      connected: localPlayerId !== null,
      players: 1 + remotePlayers.count(),
      pingMs: clock.rtt() * 1000,
      corrections: predictor.stats.corrections,
      pending: predictor.pending,
    }))
  },
})
