// The correction smoother hides small reconciliation shifts from the viewer
// without ever touching physics, and refuses to hide large ones.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCorrectionSmoother, MAX_SMOOTHED_CORRECTION } from '../src/client/smoothing.js'

test('right after a correction the drawn position has not moved at all', () => {
  const s = createCorrectionSmoother()
  const bodyBefore = { x: 1, y: 1, z: 1 }
  const delta = { dx: 0.3, dy: 0, dz: -0.2 }
  const bodyAfter = { x: bodyBefore.x + delta.dx, y: bodyBefore.y + delta.dy, z: bodyBefore.z + delta.dz }
  s.absorb(delta)
  const o = s.advance(0)
  assert.deepEqual({ x: bodyAfter.x + o.x, y: bodyAfter.y + o.y, z: bodyAfter.z + o.z }, bodyBefore)
})

test('the offset decays monotonically to zero', () => {
  const s = createCorrectionSmoother({ timeConstant: 0.1 })
  s.absorb({ dx: 0.5, dy: 0, dz: 0 })
  let previous = s.magnitude()
  for (let i = 0; i < 60; i++) {
    s.advance(1 / 60)
    const now = s.magnitude()
    assert.ok(now <= previous, `grew at frame ${i}`)
    previous = now
  }
  assert.equal(s.magnitude(), 0, 'fully faded within a second')
})

test('decay is frame-rate independent', () => {
  const a = createCorrectionSmoother({ timeConstant: 0.1 })
  const b = createCorrectionSmoother({ timeConstant: 0.1 })
  a.absorb({ dx: 1, dy: 0, dz: 0 })
  b.absorb({ dx: 1, dy: 0, dz: 0 })
  a.advance(0.1)
  for (let i = 0; i < 10; i++) b.advance(0.01)
  assert.ok(Math.abs(a.magnitude() - b.magnitude()) < 1e-9)
  assert.ok(Math.abs(a.magnitude() - Math.exp(-1)) < 1e-9, 'one time constant leaves 1/e')
})

test('a correction larger than MAX_SMOOTHED_CORRECTION is not smoothed (snap)', () => {
  const s = createCorrectionSmoother()
  s.absorb({ dx: MAX_SMOOTHED_CORRECTION + 0.1, dy: 0, dz: 0 })
  assert.equal(s.magnitude(), 0)
})

test('several small corrections accumulate, and snap once their sum is too large', () => {
  const s = createCorrectionSmoother({ maxSmoothed: 1 })
  s.absorb({ dx: 0.4, dy: 0, dz: 0 })
  s.absorb({ dx: 0.4, dy: 0, dz: 0 })
  assert.ok(Math.abs(s.magnitude() - 0.8) < 1e-12)
  s.absorb({ dx: 0.4, dy: 0, dz: 0 })
  assert.equal(s.magnitude(), 0)
})
