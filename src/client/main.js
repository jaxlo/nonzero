// Client entry point: wires rendering, input, physics, networking, prediction
// and the loop together.
//
// Local player:   predicted locally for responsiveness (client/prediction.js),
//                 corrected against server states by exact replay.
// Remote players: interpolated between server snapshots
//                 (client/remote-players.js).
// Both are drawn as animated figures by client/avatars.js, all of them in
// one draw call.
// Emotes:         keys 1 and 2 (client/input.js) start an emote on the local
//                 figure, if the player stands still, and announce it; the
//                 server relays it to the others, whose remote-players.js
//                 starts it on the interpolated timeline (design.md D27).
// The ball:       simulated by the server only; client/ball.js keeps the
//                 newest state of it and extrapolates it to "now", and
//                 client/movers.js draws it there.
// The robot:      drawn by client/movers.js where a function of the server
//                 time puts it; nobody sends anything about it.
//
// The level:      its collision mesh is fetched before the physics world is
//                 created (client/load-level.js). The welcome message says
//                 which level the server runs on; if this page has another
//                 one, or none, the HUD says so in red. Its drawn mesh, the
//                 sky and the time of day are client/world.js.
//
// With `?debug` in the URL, the hooks in client/debug.js apply: a fixed
// camera, scripted input, and window.debugState() for scripts/shot.mjs.
//
// Anything that can be switched or tuned while the game runs is registered
// in the feature registry (client/features.js) and shows up in the profiler
// panel (client/profiler.js, press P). `?set=name:value,...` presets features
// and `?panel` opens the panel, with or without `?debug`. The modules register
// their own features: each exports one register function, and this file calls
// them, one per line, under "Features" below.

import { initClientPhysics } from './physics.js'
import { fetchLevel } from './load-level.js'
import { createRenderer, createFloor, registerWireframe } from './renderer.js'
import { createInput } from './input.js'
import { startClientLoop } from './loop.js'
import { createNetwork } from './network.js'
import { createClock } from './clock.js'
import { createPredictor } from './prediction.js'
import { createRemotePlayers } from './remote-players.js'
import { createBallTracker } from './ball.js'
import { createHud } from './hud.js'
import { createFeatures } from './features.js'
import { createProfiler, drawnTriangles } from './profiler.js'
import { registerResolution } from './resolution.js'
import { createAvatars, loadAvatar } from './avatars.js'
import { registerWorld } from './world.js'
import { registerMovers } from './movers.js'
import { createGpuTimer } from './gpu-timer.js'
import { createCameraBoom, registerCameraCollision } from './camera.js'
import { registerCollisionView } from './collision-view.js'
import { parseDebugParams, createScriptedInput } from './debug.js'
import { getBasis, assertValidBasis } from '../shared/orientation.js'
import { setCharacterState, FLAT_FLOOR } from '../shared/physics.js'
import { levelMismatch } from '../shared/level.js'
import { isGrounded } from '../shared/movement.js'
import { buildEmoteMessage, buildPingMessage } from '../shared/protocol.js'
import { LEVEL_NAME } from '../shared/constants.js'

// --- Bootstrap ---------------------------------------------------------------

const canvas = document.querySelector('canvas.webgl')
const { scene, camera, renderer } = createRenderer(canvas)
const floor = createFloor(scene)
const debug = parseDebugParams(location.search) // null unless the URL asks for it
const script = debug?.script ? createScriptedInput(debug.script) : null
const input = script ?? createInput({ canvas })
const hudElement = document.getElementById('hud')
const hud = createHud(hudElement)
const features = createFeatures(location.search)

// The static geometry this page predicts on: the baked level, or the flat
// floor if it could not be fetched. The server names its own in the welcome
// message, and the two must be the same level.
const level = await fetchLevel()
const missingLevel = level === FLAT_FLOOR ? `NO BAKED LEVEL "${LEVEL_NAME}": flat floor` : null
let levelProblem = missingLevel // a sentence for the HUD while something is wrong with the level
const { world, character } = await initClientPhysics(level)
const playerBody = character.body // the loop only reads its position
assertValidBasis(getBasis(0), 'init yaw=0') // dev-only sanity check of the orientation convention

// Everyone on screen is drawn by `avatars`: the local player through
// `playerFigure` (grey until the server assigns a colour), the others through
// remotePlayers. It reads the level's ladders to draw climbers climbing.
const avatars = createAvatars(scene, await loadAvatar(), level.ladders ?? [])
const playerFigure = avatars.createFigure('#888888')

const clock = createClock()
const predictor = createPredictor({ world, character })
const cameraBoom = createCameraBoom(world) // only asks the world questions; see client/camera.js
const remotePlayers = createRemotePlayers(avatars, clock)
const ball = createBallTracker(clock) // data only: the client's world never holds the ball

let localPlayerId = null
let spawn = null // from the welcome message; only read by window.debugState
let dayStart = null // server time at which a day began, from the welcome message (shared/daytime.js)
const network = createNetwork()

// --- Network events ----------------------------------------------------------

network.onWelcome((msg) => {
  localPlayerId = msg.playerId
  spawn = msg.spawn
  dayStart = msg.dayStart
  avatars.setColor(playerFigure, msg.color, msg.skin)

  // Prediction is only exact on the server's own geometry. On any other the
  // player would be corrected again and again, so say what is wrong instead.
  const mismatch = levelMismatch(msg.level, level)
  levelProblem = mismatch ?? missingLevel
  if (mismatch) {
    console.error(`[client] ${levelProblem}. Movement will be corrected constantly. Reload the page; if that does not help, the server and the page were not built from the same baked files.`)
  }

  // Start from the server's spawn with no velocity and no stale predictions:
  // the character has been sitting at the origin since page load.
  setCharacterState(character, { x: msg.spawn.x, y: msg.spawn.y, z: msg.spawn.z, vx: 0, vy: 0, vz: 0 })
  predictor.setSpawn(msg.spawn)
  predictor.reset()
  loop.snapToBody()
  // Face the way the spawn point faces (a ring round the Root faces it). A
  // debug script plays from the spawn point, and from its yaw too.
  const facing = msg.spawn.yaw ?? 0
  if (script) script.start(facing)
  else input.setYaw(facing)

  remotePlayers.clear()
  ball.clear()
  for (const p of msg.players) {
    remotePlayers.addPlayer(p.playerId, p.color, p.skin)
    if (p.emote) remotePlayers.startEmote(p.playerId, p.emote.emote, p.emote.serverTime, true)
  }
})

network.onPlayerJoined((msg) => remotePlayers.addPlayer(msg.playerId, msg.color, msg.skin))
network.onPlayerLeft((msg) => remotePlayers.removePlayer(msg.playerId))

network.onEmote((msg) => remotePlayers.startEmote(msg.playerId, msg.emote, msg.serverTime))

network.onPong((msg) => {
  if (typeof msg.t === 'number') clock.recordPong(msg.t)
})

network.onState((state) => {
  clock.update(state.serverTime)
  if (localPlayerId === null) return

  remotePlayers.onState(state, localPlayerId)
  ball.onState(state)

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

// --- Features ----------------------------------------------------------------

// What a module needs to register its features, as one object; each register
// function takes the fields it wants. "Registering features" in
// client/features.js describes every field. Add a field here when a new
// module needs something else.
const frameListeners = []
const context = {
  features, scene, camera, renderer, clock, avatars, cameraBoom, level, floor, ball,
  onFrame: (listener) => { frameListeners.push(listener) },
  dayStart: () => dayStart,
}

// One line per module that has features. The order is the order of the
// controls in the profiler panel. To add a module: import its register
// function above and add its line at the end of this list.
registerResolution(context)
registerWireframe(context)
registerCameraCollision(context)
registerCollisionView(context)
const drawnWorld = registerWorld({ ...context, levelName: LEVEL_NAME })
const movers = registerMovers({ ...context, world: drawnWorld })

// Every feature is registered above this line, so that the check for misspelt
// names in `?set=` sees all of them.
const unknownFeatures = features.unknownOverrides()
if (unknownFeatures.length > 0) {
  console.error(`[client] ?set= names no feature: ${unknownFeatures.join(', ')}`)
}

// --- Profiler ----------------------------------------------------------------

const gpuTimer = createGpuTimer(renderer.getContext()) // null in browsers without the timer extension
const profiler = createProfiler({
  element: document.getElementById('profiler'),
  renderer,
  features,
  gpuTimer,
  open: new URLSearchParams(location.search).has('panel'),
})

// --- Emotes ------------------------------------------------------------------

// A velocity of exactly 0 is a player standing still (shared/movement.js
// brakes to exactly 0, and "on the ground" is vy === 0). Any other velocity
// ends an emote, the local one here and a remote one from its interpolated
// velocity (client/remote-players.js), so both end by the same rule.
const isMoving = () => {
  const v = character.velocity
  return v.x !== 0 || v.y !== 0 || v.z !== 0
}

/** Collect an emote key pressed since the last frame; start it and tell the server, unless the player moves. */
function startLocalEmote() {
  const emote = input.takeEmote()
  if (emote === null || localPlayerId === null || isMoving()) return
  avatars.startEmote(playerFigure, emote)
  network.send(buildEmoteMessage(emote))
}

// --- Start the loop ----------------------------------------------------------

const loop = startClientLoop({
  playerBody, camera, renderer, scene,
  // In the air means a vertical velocity that is not 0 (shared/movement.js).
  drawPlayer: (position, yaw) => avatars.draw(playerFigure, position.x, position.y, position.z, yaw, !isGrounded(character), isMoving()),
  input, network, predictor, remotePlayers, cameraBoom,
  isReady: () => localPlayerId !== null,
  fixedCamera: debug?.camera,
  gpuTimer,
  onFrame: (timings) => {
    // An empty crowd before anyone is drawn; frameMs is how long the drawn
    // positions had to move since the last frame (client/avatars.js).
    avatars.beginFrame(timings.frameMs / 1000)
    startLocalEmote()
    profiler.frame(timings)
    for (const listener of frameListeners) listener(timings)
    hud.frame()
    hud.update(() => ({
      connected: localPlayerId !== null,
      players: 1 + remotePlayers.count(),
      pingMs: clock.rtt() * 1000,
      corrections: predictor.stats.corrections,
      pending: predictor.pending,
      problem: levelProblem,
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
      level: { name: level.name, hash: level.hash }, // what this page predicts on
      levelProblem,                                  // null, or what is wrong with it
      position: { x: p.x, y: p.y, z: p.z },
      velocity: { x: v.x, y: v.y, z: v.z },
      grounded: isGrounded(character),
      yaw: input.getYaw(),
      camera: { x: camera.position.x, y: camera.position.y, z: camera.position.z }, // after camera collision
      scriptDone: script ? script.done() : null,
      remotes: remotePlayers.drawnPositions(),
      ball: ball.current(), // null before the first state; extrapolated to the estimated server time
      corrections: predictor.stats.corrections,
      largestMismatch: predictor.stats.largestMismatch,
      pending: predictor.pending,
      hud: hudElement.textContent,
      features: Object.fromEntries(features.list().map((f) => [f.name, f.value])),
      profiler: profiler.stats(), // frameMs, simMs, sceneMs, renderMs (half-second averages), gpuMs, drawCalls, triangles
      // drawn: players drawn in the last frame, the local one included (0
      // without the baked figure); clip: the local player's animation (idle,
      // run, fall, climb, wave or pushups).
      avatars: { ...avatars.stats(), clip: playerFigure.clip },
      movers: movers.debugState(), // robot: its pose ({ x, y, z, yaw, speed }) or null; ballDrawn
      world: drawnWorld.debugState(), // level (null: the demo assets), triangles, dayFraction, lightIntensity; {} while loading
      drawCalls: renderer.info.render.calls,
      triangles: drawnTriangles(renderer.info), // wireframes included (client/profiler.js)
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
