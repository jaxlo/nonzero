// Keyboard (WASD) and mouse-look input, sampled into an InputSnapshot once per
// fixed tick.
//
// Why sample per tick instead of reacting to events directly? The server does
// not receive key events; it receives "for tick N the player held W and faced
// yaw Y". The client applies exactly the same per-tick snapshot to its own
// predicted body, stores it, and can replay it later if the server disagrees
// about where the player ended up (client/prediction.js). Discrete per-tick
// commands are what make that replay possible; raw events or mouse deltas
// would not be replayable.
//
// Yaw is sampled at the tick like everything else, so the yaw the client
// predicts with is exactly the yaw the server receives for that tick. Between
// ticks the camera and the local mesh follow the live yaw (getYaw) so turning
// looks smooth at any frame rate; the body itself only needs the per-tick value.
//
// Emotes (design.md D27) are not part of the per-tick snapshot: they move
// nothing, so prediction must never see them. A key press is kept until
// main.js collects it with takeEmote(), once a frame.
//
// This is a factory rather than module-level state so that nothing happens at
// import time: the module can be imported in Node tests with fake window and
// document objects, and destroy() can remove every listener again.

import { EMOTES } from '../shared/protocol.js'

const MOUSE_SENSITIVITY = 0.005 // radians of rotation per pixel of mouse movement

// Physical key positions (KeyboardEvent.code), not characters (KeyboardEvent.key).
// `code` names the key's position on a US layout regardless of the user's
// actual layout, so the "W A S D" cluster works on AZERTY, Dvorak and friends,
// and holding Shift (which turns key 'w' into 'W') changes nothing.
const KEY_BINDINGS = Object.freeze({
  KeyW: 'forward',
  KeyS: 'backward',
  KeyA: 'left',
  KeyD: 'right',
})

// One-shot actions: fire once per key press, on the tick after the press.
// Holding the key does not repeat them: a held Space jumps once, not again
// on every landing (design.md D23).
const ONE_SHOT_BINDINGS = Object.freeze({
  KeyR: 'reset',
  Space: 'jump',
})

// The emote keys: 1 and 2 on the digit row and on the numeric keypad (the
// keypad's codes are the same whether Num Lock is on or not).
const EMOTE_KEYS = Object.freeze({
  Digit1: EMOTES[0], Numpad1: EMOTES[0], // wave
  Digit2: EMOTES[1], Numpad2: EMOTES[1], // pushups
})

// Keep the camera from flipping over the top or bottom. The small margin keeps
// the forward vector away from exactly vertical, where "right" is undefined.
const MAX_PITCH = Math.PI / 2 - 0.1

/**
 * Set up input handling on a canvas.
 *
 * @param {object} options
 * @param {EventTarget & { requestPointerLock: () => void }} options.canvas
 * @param {EventTarget} [options.win]  defaults to window
 * @param {EventTarget & { pointerLockElement: any }} [options.doc]  defaults to document
 */
export function createInput({ canvas, win = globalThis.window, doc = globalThis.document }) {
  const keys = { forward: false, backward: false, left: false, right: false }
  let yaw = 0
  let pitch = 0
  let pointerLocked = false
  // Set by pressing R or Space, consumed by the next sample(). Being part of
  // the sampled input means a reset or a jump is predicted, sent and replayed
  // like any movement.
  const requested = { reset: false, jump: false }
  // The emote whose key was pressed last, until takeEmote() collects it.
  let emoteRequested = null

  /**
   * Forget every held key. A `keyup` is never delivered for a key that was
   * held while the window lost focus (alt-tab, clicking another window) or
   * while pointer lock ended (Esc), so without this the player would keep
   * running until the key is pressed and released again.
   */
  function releaseAllKeys() {
    for (const action of Object.keys(keys)) keys[action] = false
  }

  function onKeyDown(e) {
    // Key combinations belong to the browser and the OS: Ctrl+R must reload
    // the page, Ctrl+S must save, Cmd+W must close the tab. Only bare keys are
    // game input. (onKeyUp deliberately has no such filter: a key pressed
    // bare and released while a modifier happens to be held must still be
    // released, or it would stick.)
    if (e.ctrlKey || e.metaKey || e.altKey) return
    const oneShot = ONE_SHOT_BINDINGS[e.code]
    if (oneShot) {
      // e.repeat is true for the auto-repeat events of a key that is held
      // down; a held R must respawn once, not thirty times a second.
      if (!e.repeat) requested[oneShot] = true
      e.preventDefault() // Space would otherwise scroll the page
      return
    }
    if (EMOTE_KEYS[e.code]) {
      if (!e.repeat) emoteRequested = EMOTE_KEYS[e.code]
      e.preventDefault()
      return
    }
    const action = KEY_BINDINGS[e.code]
    if (!action) return
    keys[action] = true
    e.preventDefault() // e.g. stop the page scrolling or find-as-you-type
  }

  function onKeyUp(e) {
    const action = KEY_BINDINGS[e.code]
    if (action) keys[action] = false
  }

  function onPointerLockChange() {
    pointerLocked = doc.pointerLockElement === canvas
    if (!pointerLocked) releaseAllKeys()
  }

  function onPointerLockError() {
    console.error('[client] Pointer lock failed')
  }

  function onMouseMove(e) {
    if (!pointerLocked) return
    yaw -= e.movementX * MOUSE_SENSITIVITY
    // Keep yaw in [0, 2*PI). Note the double modulo: JS `%` keeps the sign of
    // the dividend, so a single `% (2*PI)` would leave negative values.
    yaw = ((yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
    pitch -= e.movementY * MOUSE_SENSITIVITY
    pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, pitch))
  }

  function onCanvasClick() {
    canvas.requestPointerLock()
  }

  win.addEventListener('keydown', onKeyDown)
  win.addEventListener('keyup', onKeyUp)
  win.addEventListener('blur', releaseAllKeys)
  canvas.addEventListener('click', onCanvasClick)
  doc.addEventListener('pointerlockchange', onPointerLockChange)
  doc.addEventListener('pointerlockerror', onPointerLockError)
  doc.addEventListener('mousemove', onMouseMove)

  return {
    /**
     * Sample the input for one fixed tick. `seq` is the tick index; it becomes
     * the sequence number the server acknowledges.
     * @param {number} seq
     * @returns {{ seq: number, forward: boolean, backward: boolean, left: boolean, right: boolean, yaw: number, reset: boolean, jump: boolean }}
     */
    sample(seq) {
      const snapshot = { seq, ...keys, yaw, ...requested }
      // One-shot: only the first sample after the press carries it.
      requested.reset = false
      requested.jump = false
      return snapshot
    },

    /** The emote whose key was pressed since the last call ('wave', 'pushups'), or null. */
    takeEmote() {
      const emote = emoteRequested
      emoteRequested = null
      return emote
    },

    /** Live yaw for rendering (camera and local mesh); updates on every mouse move. */
    getYaw() { return yaw },

    /** Face this way, e.g. the spawn point's yaw on welcome. Kept in [0, 2*PI) like a mouse turn. */
    setYaw(value) { yaw = ((value % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) },

    /** Live pitch for rendering. Camera-only: never sent, never applied to the body. */
    getPitch() { return pitch },

    isPointerLocked() { return pointerLocked },

    /** Remove every listener (tests, or tearing the game down). */
    destroy() {
      win.removeEventListener('keydown', onKeyDown)
      win.removeEventListener('keyup', onKeyUp)
      win.removeEventListener('blur', releaseAllKeys)
      canvas.removeEventListener('click', onCanvasClick)
      doc.removeEventListener('pointerlockchange', onPointerLockChange)
      doc.removeEventListener('pointerlockerror', onPointerLockError)
      doc.removeEventListener('mousemove', onMouseMove)
    },
  }
}
