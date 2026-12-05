// Keyboard (WASD) and mouse-look input, sampled into an InputSnapshot once per
// fixed tick.
//
// Why sample per tick instead of reacting to events directly? The server does
// not receive key events; it receives "for tick N the player held W and faced
// yaw Y". The client applies exactly the same per-tick snapshot to its own
// predicted body, stores it, and can replay it later if the server disagrees
// about where the player ended up. Discrete per-tick commands are what make
// that replay possible; raw events or mouse deltas would not be replayable.
//
// Two yaw values are kept on purpose:
//   - yaw (live):     updated on every mouse move; drives the camera and the
//                     local mesh so turning feels instant and smooth.
//   - sentYaw (held): the yaw the server currently knows. Input is sent every
//                     INPUT_SEND_EVERY_TICKS ticks and the server re-applies
//                     the last received yaw every tick until the next arrives,
//                     so prediction must use the same held value or the two
//                     sides would integrate movement in different directions
//                     while turning. The loop commits a new sentYaw at the
//                     moment it sends.
//
// This is a factory rather than module-level state so that nothing happens at
// import time: the module can be imported in Node tests with fake window and
// document objects, and destroy() can remove every listener again.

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
  let sentYaw = 0
  let pointerLocked = false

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
     * Sample the input for one fixed tick. Uses the HELD yaw so prediction
     * matches what the server holds (see the header comment).
     * @param {number} tick
     * @returns {import('../shared/input.js').InputSnapshot}
     */
    sample(tick) {
      return { tick, ...keys, yaw: sentYaw, pitch }
    },

    /** Commit the live yaw as the held/sent yaw. The loop calls this when it sends. */
    commitSentYaw() { sentYaw = yaw },

    /** Live yaw for rendering (camera and local mesh); updates on every mouse move. */
    getYaw() { return yaw },

    /** Live pitch for rendering. Camera-only: never applied to the body. */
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
