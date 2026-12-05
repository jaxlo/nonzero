// Visual smoothing of reconciliation corrections.
//
// When reconciliation moves the predicted body (client/prediction.js), the
// physics state must change immediately: prediction continues from the
// corrected state. The DRAWN position does not have to. The mesh keeps an
// offset equal to the opposite of the correction and lets it decay to zero
// over a few frames, so the eye sees a brief, smooth drift instead of a pop.
// Only the picture is smoothed; physics is never bent toward the picture,
// which would make the next prediction wrong.
//
// Large corrections are not smoothed. If the server put us somewhere far away
// (a respawn, a long stall, a teleport), gliding there over a tenth of a
// second would look stranger than the jump, and gliding through geometry is
// worse. Beyond MAX_SMOOTHED_CORRECTION the offset is dropped and the mesh
// snaps.
//
// The decay is exponential: each frame the offset is multiplied by
// exp(-dt / SMOOTHING_TIME_CONSTANT). After one time constant 37% is left,
// after three about 5%. Exponential decay is frame-rate independent (two
// half-steps equal one full step) and can never overshoot.

export const SMOOTHING_TIME_CONSTANT = 0.08 // seconds: a correction has mostly faded after ~0.25 s
export const MAX_SMOOTHED_CORRECTION = 2.0 // units: anything larger is drawn as a snap

/**
 * @param {object} [options]
 * @param {number} [options.timeConstant] seconds, see SMOOTHING_TIME_CONSTANT
 * @param {number} [options.maxSmoothed]  units, see MAX_SMOOTHED_CORRECTION
 */
export function createCorrectionSmoother({
  timeConstant = SMOOTHING_TIME_CONSTANT,
  maxSmoothed = MAX_SMOOTHED_CORRECTION,
} = {}) {
  const offset = { x: 0, y: 0, z: 0 }

  return {
    /**
     * The body's present just moved by `delta`. Hold the picture where it was
     * by offsetting it the other way; the offset then decays in advance().
     * @param {{dx:number, dy:number, dz:number}} delta
     */
    absorb(delta) {
      offset.x -= delta.dx
      offset.y -= delta.dy
      offset.z -= delta.dz
      if (Math.hypot(offset.x, offset.y, offset.z) > maxSmoothed) {
        offset.x = 0
        offset.y = 0
        offset.z = 0
      }
    },

    /**
     * Let `dt` seconds pass. Returns the offset to ADD to the drawn position
     * for this frame (the same object every call; do not keep it).
     * @param {number} dt
     */
    advance(dt) {
      const keep = Math.exp(-dt / timeConstant)
      offset.x *= keep
      offset.y *= keep
      offset.z *= keep
      // Below a tenth of a millimetre nobody can tell; stop the tail.
      if (Math.hypot(offset.x, offset.y, offset.z) < 1e-4) {
        offset.x = 0
        offset.y = 0
        offset.z = 0
      }
      return offset
    },

    /** Current magnitude of the visual offset, for diagnostics. */
    magnitude() {
      return Math.hypot(offset.x, offset.y, offset.z)
    },
  }
}
