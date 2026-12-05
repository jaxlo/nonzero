// Dynamic resolution: decide how many pixels to render so the frame rate
// stays above the floor (design.md D3).
//
// On an integrated GPU the cost of a frame is mostly the number of pixels
// shaded (design.md section 2), so resolution is the one knob that reliably
// buys frame time. The "scale" here multiplies the canvas's drawing-buffer
// width and height; CSS stretches the result back to the window, so a scale
// of 0.5 shades a quarter of the pixels.
//
// The controller is only the decision: frame durations go in, a scale comes
// out. It touches no DOM and no renderer, which is what lets
// test/resolution.test.js drive it with made-up frame times.
// registerResolution(), at the bottom, is the wiring: it registers the
// `resolution` feature (auto, or a pinned scale) and applies the result every
// frame with renderer.setPixelRatio().
//
// How it decides
// --------------
// - The scale only ever takes one of SCALE_STEPS. Changing the drawing-buffer
//   size makes the browser reallocate it, which costs a visible hitch, so a
//   few coarse steps beat continuous tuning.
// - Frames are collected into a window of at least one second (and at least
//   WINDOW_MIN_FRAMES frames). At the end of each window the scale moves by at
//   most one step, so there is never more than one change per second.
// - The window is judged by its MEDIAN frame time. A median ignores the odd
//   long frame (a garbage collection, a shader compile, the reallocation hitch
//   this controller causes itself, or a minute spent in a background tab),
//   none of which a lower resolution would fix.
// - Hysteresis: step down when the median is above SLOW_FRAME_MS, step up only
//   when it is below FAST_FRAME_MS, do nothing in between. The gap is wide
//   enough that a step up does not cause the next step down IF frame time
//   were the cost of the frame (see the constants).
// - It is not: the browser shows a frame at the display's next refresh, so
//   what arrives here is the cost rounded up to a whole number of refresh
//   intervals. On a 50 Hz display an 18 ms frame is seen as 20 ms (fast, step
//   up), costs 26 ms at the next scale and is seen as 40 ms (slow, step back
//   down), every second, forever. No pair of thresholds is right for every
//   refresh rate. So the controller notices the pattern instead: when a step
//   up is undone by the very next decision, it does not try again for
//   RETRY_WINDOWS windows.
//
// Known limits:
// - It cannot tell WHY frames are slow. If the CPU is the bottleneck (too
//   many draw calls, say), it walks down to the smallest scale without
//   gaining anything. The profiler panel shows the CPU stages so that case
//   can be recognised; the `resolution` feature can pin the scale.
// - On a display of 45 Hz or less even a perfect frame is longer than
//   FAST_FRAME_MS, so the scale can go down there and never comes back up.

/** The scales the controller may choose, smallest first. From design.md D3. */
export const SCALE_STEPS = Object.freeze([0.5, 0.6, 0.7, 0.85, 1])

// Step down when a typical frame takes longer than this. The floor is 30 FPS
// (33.3 ms); the threshold sits a little past it so that a display running
// at exactly 30 Hz, or a browser alternating between 16.7 and 33.3 ms frames
// under vsync, is not counted as too slow.
export const SLOW_FRAME_MS = 36

// Step up only when a typical frame is shorter than this (about 45 FPS). The
// largest step, 0.5 -> 0.6, shades 1.44 times the pixels; if frame time grows
// by that whole factor, 22 ms becomes 31.7 ms, still under SLOW_FRAME_MS. So a
// step up never triggers an immediate step back down.
export const FAST_FRAME_MS = 22

// After a step up that had to be undone one window later, wait this many
// windows before trying again. Whatever made the higher scale too expensive
// may have gone (a crowd left), so the wait is not forever; half a minute
// keeps the two buffer reallocations of a failed attempt rare.
export const RETRY_WINDOWS = 30

const WINDOW_MS = 1000
// A window also needs this many frames, so that a single very long frame
// (which fills a "second" on its own) cannot be judged as if it were typical.
const WINDOW_MIN_FRAMES = 10

export function createResolutionController() {
  let step = SCALE_STEPS.length - 1 // start at full resolution
  let frames = []                   // durations in the current window, ms
  let elapsed = 0                   // their sum
  let steppedUp = false             // the previous window ended with a step up
  let wait = 0                      // windows left before a step up may be tried again

  return {
    /**
     * Feed the duration of the frame that just ended.
     * @param {number} frameMs
     * @returns {number} the scale to render the next frame at, one of SCALE_STEPS
     */
    frame(frameMs) {
      frames.push(frameMs)
      elapsed += frameMs
      if (elapsed >= WINDOW_MS && frames.length >= WINDOW_MIN_FRAMES) {
        frames.sort((a, b) => a - b)
        const median = frames[frames.length >> 1]
        const wasSteppedUp = steppedUp
        steppedUp = false
        if (wait > 0) wait--
        if (median > SLOW_FRAME_MS && step > 0) {
          step--
          if (wasSteppedUp) wait = RETRY_WINDOWS // that step up was one too many
        } else if (median < FAST_FRAME_MS && step < SCALE_STEPS.length - 1 && wait === 0) {
          step++
          steppedUp = true
        }
        frames = []
        elapsed = 0
      }
      return SCALE_STEPS[step]
    },
  }
}

/**
 * Register the `resolution` feature and apply it every frame. 'auto' lets a
 * controller lower the scale when frames are slow and raise it again when
 * they are fast; a number pins the scale, which is what a measurement wants.
 * A scale of 1 is one rendered pixel per CSS pixel.
 *
 * @param {object} context  see "Registering features" in client/features.js
 * @param {ReturnType<import('./features.js').createFeatures>} context.features
 * @param {{ getPixelRatio: () => number, setPixelRatio: (scale: number) => void }} context.renderer
 * @param {(listener: (timings: { frameMs: number }) => void) => void} context.onFrame
 */
export function registerResolution({ features, renderer, onFrame }) {
  let pinnedScale = null
  let controller = createResolutionController()
  features.choice('resolution', ['auto', ...SCALE_STEPS.map(String).reverse()], 'auto', (mode) => {
    pinnedScale = mode === 'auto' ? null : Number(mode)
    controller = createResolutionController() // auto starts over from full resolution
  })

  // Frame listeners run at the start of a frame, before drawing, which is
  // where this must happen: resizing the drawing buffer clears the canvas.
  onFrame(({ frameMs }) => {
    const scale = pinnedScale ?? controller.frame(frameMs)
    // Three.js reallocates the drawing buffer on every setPixelRatio call, even
    // for an unchanged value, so only call it on a real change.
    if (scale !== renderer.getPixelRatio()) renderer.setPixelRatio(scale)
  })
}
