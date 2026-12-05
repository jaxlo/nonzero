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
import { createRenderer, createFloor, setWireframeOnly } from './renderer.js'
import { createInput } from './input.js'
import { startClientLoop } from './loop.js'
import { createNetwork } from './network.js'
import { createClock } from './clock.js'
import { createPredictor } from './prediction.js'
import { createRemotePlayers } from './remote-players.js'
import { createHud } from './hud.js'
import { createFeatures } from './features.js'
import { createProfiler } from './profiler.js'
import { createResolutionController, SCALE_STEPS } from './resolution.js'
import { createFakePlayers } from './fake-players.js'
import { createGpuTimer } from './gpu-timer.js'
import { parseDebugParams, createScriptedInput } from './debug.js'
import { getBasis, assertValidBasis } from '../shared/orientation.js'
import { setCharacterState } from '../shared/physics.js'
import { isGrounded } from '../shared/movement.js'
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

const { world, character } = await initClientPhysics()
const playerBody = character.body // the loop only reads its position
assertValidBasis(getBasis(0), 'init yaw=0') // dev-only sanity check of the orientation convention
scene.add(player)

const clock = createClock()
const predictor = createPredictor({ world, character })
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
  // the character has been sitting at the origin since page load.
  setCharacterState(character, { x: msg.spawn.x, y: msg.spawn.y, z: msg.spawn.z, vx: 0, vy: 0, vz: 0 })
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

// Resolution scale (design.md D3). 'auto' lets the controller in
// client/resolution.js lower the scale when frames are slow and raise it
// again when they are fast; a number pins it, which is what a measurement
// wants. A scale of 1 is one rendered pixel per CSS pixel, as before.
let pinnedScale = null
let resolutionController = createResolutionController()
features.choice('resolution', ['auto', ...SCALE_STEPS.map(String).reverse()], 'auto', (mode) => {
  pinnedScale = mode === 'auto' ? null : Number(mode)
  resolutionController = createResolutionController() // auto starts over from full resolution
})

/** Called at the start of every frame, before drawing: resizing clears the canvas. */
function applyResolution(frameMs) {
  const scale = pinnedScale ?? resolutionController.frame(frameMs)
  // Three.js reallocates the drawing buffer on every setPixelRatio call, even
  // for an unchanged value, so only call it on a real change.
  if (scale !== renderer.getPixelRatio()) renderer.setPixelRatio(scale)
}

features.boolean('wireframe', false, (on) => setWireframeOnly(scene, on))

// A crowd that exists only in this browser, to measure what drawing one costs
// (design.md D13). Nothing is sent to the server.
const fakePlayers = createFakePlayers({ remotePlayers, clock })
features.range('fakePlayers', { min: 0, max: 1000, step: 10 }, 0, fakePlayers.setCount)

// Register features above this line (or in the modules created above), so
// that the check for misspelt names in `?set=` sees all of them.
const unknownFeatures = features.unknownOverrides()
if (unknownFeatures.length > 0) {
  console.error(`[client] ?set= names no feature: ${unknownFeatures.join(', ')}`)
}

const gpuTimer = createGpuTimer(renderer.getContext()) // null in browsers without the timer extension
const profiler = createProfiler({
  element: document.getElementById('profiler'),
  renderer,
  features,
  gpuTimer,
  open: new URLSearchParams(location.search).has('panel'),
})

// --- Start the loop ----------------------------------------------------------

const loop = startClientLoop({
  playerBody, playerMesh: player, camera, renderer, scene,
  input, network, predictor, remotePlayers,
  isReady: () => localPlayerId !== null,
  fixedCamera: debug?.camera,
  gpuTimer,
  onFrame: (timings) => {
    profiler.frame(timings)
    applyResolution(timings.frameMs)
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
    const v = character.velocity
    return {
      connected: localPlayerId !== null,
      playerId: localPlayerId,
      spawn,
      position: { x: p.x, y: p.y, z: p.z },
      velocity: { x: v.x, y: v.y, z: v.z },
      grounded: isGrounded(character),
      yaw: input.getYaw(),
      scriptDone: script ? script.done() : null,
      remotes: remotePlayers.drawnPositions(),
      corrections: predictor.stats.corrections,
      largestMismatch: predictor.stats.largestMismatch,
      pending: predictor.pending,
      hud: hudElement.textContent,
      features: Object.fromEntries(features.list().map((f) => [f.name, f.value])),
      profiler: profiler.stats(), // frameMs, simMs, sceneMs, renderMs (half-second averages), gpuMs, drawCalls, triangles
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      // "llvmpipe" or "SwiftShader" here means software rendering, and frame
      // times measured on it say nothing about a real GPU.
      gpu: gpuInfo ? gl.getParameter(gpuInfo.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      // 0 when WebGL has no complaint. A wrong attribute, buffer size or enum
      // draws nothing and logs nothing a script can read (Firefox's "WebGL
      // warning" lines do not reach scripts/shot.mjs), so this is the only
      // place such a mistake shows. It is the FIRST error since the previous
      // call, as a WebGL constant: 1280 INVALID_ENUM, 1281 INVALID_VALUE,
      // 1282 INVALID_OPERATION, 1285 OUT_OF_MEMORY, 1286
      // INVALID_FRAMEBUFFER_OPERATION. Asking costs a round trip to the GPU
      // process, which is fine once per screenshot and not per frame.
      glError: gl.getError(),
    }
  }
}
