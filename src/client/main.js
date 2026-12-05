// Client entry point: wires rendering, input, physics, networking, prediction
// and the loop together.
//
// Local player:   predicted locally for responsiveness (client/prediction.js),
//                 corrected against server states by exact replay.
// Remote players: wireframes interpolated between server snapshots
//                 (client/remote-players.js).
//
// With `?debug` in the URL, the hooks in client/debug.js apply: a fixed
// camera, scripted input, and window.debugState() for scripts/shot.mjs.
//
// Anything that can be switched or tuned while the game runs is registered
// in the feature registry (client/features.js) and shows up in the profiler
// panel (client/profiler.js, press P). `?set=name:value,...` presets features
// and `?panel` opens the panel, with or without `?debug`.

import { initClientPhysics } from './physics.js'
import { createRenderer, createFloor } from './renderer.js'
import { createInput } from './input.js'
import { startClientLoop } from './loop.js'
import { createNetwork } from './network.js'
import { createClock } from './clock.js'
import { createPredictor } from './prediction.js'
import { createRemotePlayers } from './remote-players.js'
import { createHud } from './hud.js'
import { createFeatures } from './features.js'
import { createProfiler } from './profiler.js'
import { parseDebugParams, createScriptedInput } from './debug.js'
import { getBasis, assertValidBasis } from '../shared/orientation.js'
import { buildPingMessage } from '../shared/protocol.js'
import player from './player.js'

// --- Bootstrap ---------------------------------------------------------------

const canvas = document.querySelector('canvas.webgl')
const { scene, camera, renderer } = createRenderer(canvas)
createFloor(scene)
const debug = parseDebugParams(location.search) // null unless the URL asks for it
const script = debug?.script ? createScriptedInput(debug.script) : null
const input = script ?? createInput({ canvas })
const hudElement = document.getElementById('hud')
const hud = createHud(hudElement)
const features = createFeatures(location.search)

const { world, playerBody } = await initClientPhysics()
assertValidBasis(getBasis(0), 'init yaw=0') // dev-only sanity check of the orientation convention
scene.add(player)

const clock = createClock()
const predictor = createPredictor({ world, body: playerBody })
const remotePlayers = createRemotePlayers(scene, clock)

let localPlayerId = null
let spawn = null // from the welcome message; only read by window.debugState
const network = createNetwork()

// --- Network events ----------------------------------------------------------

network.onWelcome((msg) => {
  localPlayerId = msg.playerId
  spawn = msg.spawn
  player.material.color.set(msg.color)

  // Start from the server's spawn with no velocity and no stale predictions:
  // the body has been sitting at the origin since page load.
  playerBody.setTranslation(msg.spawn, true)
  playerBody.setLinvel({ x: 0, y: 0, z: 0 }, true)
  predictor.setSpawn(msg.spawn)
  predictor.reset()
  loop.snapToBody()
  script?.start() // a debug script plays from the spawn point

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

// --- Features and profiler ---------------------------------------------------

// Register features above this line (or in the modules created above), so
// that the check for misspelt names in `?set=` sees all of them.
const unknownFeatures = features.unknownOverrides()
if (unknownFeatures.length > 0) {
  console.error(`[client] ?set= names no feature: ${unknownFeatures.join(', ')}`)
}

const profiler = createProfiler({
  element: document.getElementById('profiler'),
  renderer,
  features,
  open: new URLSearchParams(location.search).has('panel'),
})

// --- Start the loop ----------------------------------------------------------

const loop = startClientLoop({
  playerBody, playerMesh: player, camera, renderer, scene,
  input, network, predictor, remotePlayers,
  isReady: () => localPlayerId !== null,
  fixedCamera: debug?.camera,
  onFrame: (timings) => {
    profiler.frame(timings)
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

// --- Debug state -------------------------------------------------------------

// What a screenshot cannot show, as plain data. scripts/shot.mjs calls this
// and stores the result next to the picture. Add to it freely when a new
// feature has something worth checking; it only exists with ?debug.
if (debug) {
  const gl = renderer.getContext()
  const gpuInfo = gl.getExtension('WEBGL_debug_renderer_info')
  window.debugState = () => {
    const p = playerBody.translation()
    const v = playerBody.linvel()
    return {
      connected: localPlayerId !== null,
      playerId: localPlayerId,
      spawn,
      position: { x: p.x, y: p.y, z: p.z },
      velocity: { x: v.x, y: v.y, z: v.z },
      yaw: input.getYaw(),
      scriptDone: script ? script.done() : null,
      remotes: remotePlayers.drawnPositions(),
      corrections: predictor.stats.corrections,
      largestMismatch: predictor.stats.largestMismatch,
      pending: predictor.pending,
      hud: hudElement.textContent,
      features: Object.fromEntries(features.list().map((f) => [f.name, f.value])),
      profiler: profiler.stats(), // half-second averages: frameMs, simMs, sceneMs, renderMs, drawCalls, triangles
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      // "llvmpipe" or "SwiftShader" here means software rendering, and frame
      // times measured on it say nothing about a real GPU.
      gpu: gpuInfo ? gl.getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    }
  }
}
