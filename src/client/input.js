// This module tracks keyboard state (WASD) and mouse look (yaw/pitch),
// and produces an InputSnapshot at each fixed tick.
//
// Note: yaw is tracked here only so it can be sampled into the InputSnapshot
// and later written into the Rapier body's quaternion (in shared/movement.js).
// Nothing reads yaw directly for rendering anymore — the body's quaternion is
// the single source of truth for facing, read back via shared/orientation.js.
// Pitch stays a live camera-only value (see getPitch).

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

// Mouse look state
let yaw = 0
let pitch = 0
let isMouseLocked = false

const MOUSE_SENSITIVITY = 0.005

/**
 * Set up pointer lock on canvas click.
 *
 * @param {HTMLCanvasElement} canvas
 */
export function setupPointerLock(canvas) {
  canvas.addEventListener('click', () => {
    canvas.requestPointerLock()
  })

  document.addEventListener('pointerlockchange', () => {
    isMouseLocked = document.pointerLockElement === canvas
  })

  document.addEventListener('pointerlockerror', () => {
    console.error('[client] Pointer lock failed')
  })

  document.addEventListener('mousemove', (e) => {
    if (!isMouseLocked) return

    const movementX = e.movementX || e.mozMovementX || e.webkitMovementX || 0
    const movementY = e.movementY || e.mozMovementY || e.webkitMovementY || 0

    yaw -= movementX * MOUSE_SENSITIVITY
    yaw = ((yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)

    pitch -= movementY * MOUSE_SENSITIVITY
    pitch = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, pitch))
  })
}

/**
 * Sample the current input state into an InputSnapshot for the given tick.
 *
 * Per netcode.md §2: "Sample input every fixed tick, not every render frame".
 * This is called from the fixed-timestep loop, NOT from requestAnimationFrame.
 *
 * @param {number} tick
 * @returns {InputSnapshot}
 */
export function sampleInput(tick) {
  return {
    tick,
    forward: keys.w,
    backward: keys.s,
    left: keys.a,
    right: keys.d,
    yaw,
    pitch,
  }
}

/**
 * Get the current pitch for rendering (mouse look). Pitch is a camera-only
 * value: it is composed with the body's yaw quaternion in
 * shared/orientation.js#getCameraBasis, never applied to the body itself.
 * @returns {number}
 */
export function getPitch() {
  return pitch
}
