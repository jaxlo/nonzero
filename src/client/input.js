// Keyboard (WASD) + mouse look (yaw/pitch), sampled into an InputSnapshot
// each fixed tick.
//
// Two yaw values are kept distinct:
//   - yaw (live):      updated every mousemove, used for rendering only.
//   - sentYaw (held):  updated only when we send input (every 3 ticks).
//
// sampleInput() returns sentYaw so the client predicts with exactly the yaw
// the server holds (the server re-applies the last received yaw every tick).
// If we predicted with the live yaw instead, client and server would integrate
// in different directions while turning, diverging every packet. The live yaw
// still drives the camera/mesh for smooth mouse rotation.

const keys = { w: false, a: false, s: false, d: false }

window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() in keys) {
    keys[e.key.toLowerCase()] = true
    e.preventDefault()
  }
})

window.addEventListener('keyup', (e) => {
  if (e.key.toLowerCase() in keys) {
    keys[e.key.toLowerCase()] = false
  }
})

let yaw = 0
let pitch = 0
let sentYaw = 0
let isMouseLocked = false

const MOUSE_SENSITIVITY = 0.005

export function setupPointerLock(canvas) {
  canvas.addEventListener('click', () => canvas.requestPointerLock())

  document.addEventListener('pointerlockchange', () => {
    isMouseLocked = document.pointerLockElement === canvas
  })
  document.addEventListener('pointerlockerror', () => {
    console.error('[client] Pointer lock failed')
  })

  document.addEventListener('mousemove', (e) => {
    if (!isMouseLocked) return
    const mx = e.movementX || e.mozMovementX || e.webkitMovementX || 0
    const my = e.movementY || e.mozMovementY || e.webkitMovementY || 0

    yaw -= mx * MOUSE_SENSITIVITY
    yaw = ((yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)

    pitch -= my * MOUSE_SENSITIVITY
    pitch = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, pitch))
  })
}

// Sample input for the given tick. Uses sentYaw (held) so prediction matches
// the server. The loop commits a new sentYaw when it actually sends.
export function sampleInput(tick) {
  return { tick, forward: keys.w, backward: keys.s, left: keys.a, right: keys.d, yaw: sentYaw, pitch }
}

// Commit the live yaw as the new held/sent yaw. Called at the send instant.
export function commitSentYaw() { sentYaw = yaw }

// Live yaw for rendering (camera/mesh) — updates every mousemove.
export function getYaw() { return yaw }

// Live pitch for rendering — camera-only, never applied to the body.
export function getPitch() { return pitch }
