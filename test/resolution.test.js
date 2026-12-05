// Tests for the dynamic-resolution controller (src/client/resolution.js). It
// is pure: frame durations in, a scale out, so every scenario here is just a
// list of made-up frame times.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createResolutionController, SCALE_STEPS, SLOW_FRAME_MS, FAST_FRAME_MS, RETRY_WINDOWS } from '../src/client/resolution.js'

const SMOOTH = 1000 / 60 // a 60 Hz frame
const SLOW = 50          // 20 FPS, well under the floor

/**
 * Feed `seconds` worth of identical frames. Returns every change as
 * { at, scale }, `at` being the milliseconds fed so far across all calls on
 * this controller (kept on the controller object for the test's convenience).
 */
function run(controller, frameMs, seconds) {
  controller.fedMs ??= 0
  controller.last ??= 1
  const changes = []
  const end = controller.fedMs + seconds * 1000
  while (controller.fedMs < end) {
    controller.fedMs += frameMs
    const scale = controller.frame(frameMs)
    if (scale !== controller.last) changes.push({ at: controller.fedMs, scale })
    controller.last = scale
  }
  return changes
}

test('starts at full resolution and stays there while frames are fast', () => {
  const controller = createResolutionController()
  assert.equal(controller.frame(SMOOTH), 1)
  assert.deepEqual(run(controller, SMOOTH, 10), [])
})

test('slow frames step down through every step to the smallest, then stop', () => {
  const controller = createResolutionController()
  const changes = run(controller, SLOW, 10)
  assert.deepEqual(changes.map((c) => c.scale), [0.85, 0.7, 0.6, 0.5])
})

test('fast frames step back up to full resolution', () => {
  const controller = createResolutionController()
  run(controller, SLOW, 10)
  const changes = run(controller, SMOOTH, 10)
  assert.deepEqual(changes.map((c) => c.scale), [0.6, 0.7, 0.85, 1])
})

test('there is never more than one change per second', () => {
  const controller = createResolutionController()
  const changes = [...run(controller, SLOW, 10), ...run(controller, SMOOTH, 10), ...run(controller, 200, 10)]
  assert.ok(changes.length >= 10, 'the scenario should change the scale many times')
  for (let i = 1; i < changes.length; i++) {
    const gap = changes[i].at - changes[i - 1].at
    assert.ok(gap >= 1000, `changes ${gap} ms apart`)
  }
})

test('hysteresis: a frame time between the two thresholds holds the current scale', () => {
  const between = (SLOW_FRAME_MS + FAST_FRAME_MS) / 2
  const atFull = createResolutionController()
  assert.deepEqual(run(atFull, between, 10), [])

  const lowered = createResolutionController()
  run(lowered, SLOW, 2.5) // two steps down
  assert.equal(lowered.last, 0.7)
  assert.deepEqual(run(lowered, between, 10), [])
})

test('a step up cannot cause the next step down', () => {
  // If cost is proportional to pixels, a frame just fast enough to step up
  // must still be under the slow threshold after the step.
  for (let i = 1; i < SCALE_STEPS.length; i++) {
    const pixelRatio = (SCALE_STEPS[i] / SCALE_STEPS[i - 1]) ** 2
    assert.ok(FAST_FRAME_MS * pixelRatio < SLOW_FRAME_MS, `${SCALE_STEPS[i - 1]} -> ${SCALE_STEPS[i]}`)
  }
})

test('under vsync, a step up that has to be undone is not tried again every second', () => {
  // The controller never sees what a frame cost. The browser shows a frame
  // at the display's next refresh, so the time between two frames is the cost
  // rounded UP to a whole number of refresh intervals. On a 50 Hz display a
  // frame that costs 18 ms is seen as 20 ms (fast: step up), then costs 26 ms
  // at the next scale and is seen as 40 ms (slow: step back down), and so on.
  // Model: cost = fixed + pixel * scale^2 milliseconds, over a grid of both.
  for (const hz of [30, 48, 50, 60, 75, 144]) {
    const interval = 1000 / hz
    let worst = 0
    for (let fixed = 0; fixed <= 30; fixed += 3) {
      for (let pixel = 0; pixel <= 150; pixel += 6) {
        const controller = createResolutionController()
        let scale = 1
        let fedMs = 0
        let lateChanges = 0
        while (fedMs < 120_000) {
          const cost = fixed + pixel * scale * scale
          const frameMs = Math.max(1, Math.ceil(cost / interval - 1e-9)) * interval
          fedMs += frameMs
          const next = controller.frame(frameMs)
          if (next !== scale && fedMs > 60_000) lateChanges++
          scale = next
        }
        worst = Math.max(worst, lateChanges)
      }
    }
    // One failed attempt (up and back down) every RETRY_WINDOWS seconds at most.
    assert.ok(worst <= 2 * Math.ceil(60 / RETRY_WINDOWS), `${hz} Hz: ${worst} changes in the second minute`)
  }
})

test('a step up that holds does not delay the next one', () => {
  const controller = createResolutionController()
  run(controller, SLOW, 10)
  const changes = run(controller, SMOOTH, 10)
  assert.deepEqual(changes.map((c) => c.scale), [0.6, 0.7, 0.85, 1])
  for (let i = 1; i < changes.length; i++) assert.ok(changes[i].at - changes[i - 1].at < 1100, 'one step per second')
})

test('after an undone step up, the scale goes up again once the wait is over', () => {
  const controller = createResolutionController()
  run(controller, SLOW, 10)                                   // down to 0.5
  assert.deepEqual(run(controller, SMOOTH, 1.1).map((c) => c.scale), [0.6])
  assert.deepEqual(run(controller, SLOW, 1.1).map((c) => c.scale), [0.5], 'undone a second later')
  assert.deepEqual(run(controller, SMOOTH, RETRY_WINDOWS - 2), [], 'no new attempt during the wait')
  assert.deepEqual(run(controller, SMOOTH, 6).map((c) => c.scale), [0.6, 0.7, 0.85, 1], 'then back up as usual')
})

test('occasional long frames do not lower the resolution', () => {
  const controller = createResolutionController()
  for (let i = 0; i < 600; i++) {
    const hitch = i % 10 === 0 // every tenth frame is a 200 ms hitch
    assert.equal(controller.frame(hitch ? 200 : SMOOTH), 1)
  }
})

test('a minute in a background tab is one long frame, not a slow second', () => {
  const controller = createResolutionController()
  run(controller, SMOOTH, 0.5)
  assert.equal(controller.frame(60_000), 1)
  assert.deepEqual(run(controller, SMOOTH, 5), [])
})
