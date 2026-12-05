// The clock estimate must be stable under jitter (a minimum filter), follow a
// route that gets slower, and never jump once warmed up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createClock } from '../src/client/clock.js'

/** A controllable clock: `advance(dt)` moves client time forward. */
function virtualTime(start = 100) {
  let t = start
  return { now: () => t, advance: (dt) => { t += dt } }
}

const SKEW = 42.5 // client clock minus server clock, arbitrary

test('with jittery delays the offset settles on the fastest packet, not the average', () => {
  const vt = virtualTime()
  const clock = createClock({ now: vt.now })
  const delays = [0.08, 0.13, 0.095, 0.11, 0.14, 0.081, 0.12, 0.10, 0.09, 0.135]
  for (const delay of delays) {
    vt.advance(0.1)
    // A state stamped `serverTime` arrives `delay` seconds later.
    clock.update(vt.now() - SKEW - delay)
  }
  const expected = SKEW + Math.min(...delays)
  assert.ok(Math.abs(clock.offset() - expected) < 1e-9, `offset ${clock.offset()} vs ${expected}`)
  assert.ok(Math.abs(clock.serverNow() - (vt.now() - expected)) < 1e-9)
})

test('serverNow advances at wall-clock rate between updates', () => {
  const vt = virtualTime()
  const clock = createClock({ now: vt.now })
  clock.update(vt.now() - SKEW - 0.05)
  const a = clock.serverNow()
  vt.advance(0.25)
  assert.ok(Math.abs(clock.serverNow() - a - 0.25) < 1e-9)
})

test('once warmed up, a changed estimate is slewed in, never jumped', () => {
  const vt = virtualTime()
  const clock = createClock({ now: vt.now })
  for (let i = 0; i < 10; i++) { vt.advance(0.1); clock.update(vt.now() - SKEW - 0.05) }
  const before = clock.serverNow()
  // The route suddenly gets 100 ms faster: a much smaller sample arrives.
  vt.advance(0.1)
  clock.update(vt.now() - SKEW + 0.05)
  vt.advance(1 / 60)
  const after = clock.serverNow()
  const elapsed = 0.1 + 1 / 60
  // Wall time passed is `elapsed`; the estimate may run at most 5% faster than that.
  assert.ok(after - before <= elapsed * 1.05 + 1e-9, `jumped by ${after - before - elapsed}`)
  assert.ok(after - before > elapsed, 'but it does move toward the new estimate')
})

test('a route that got slower is followed once the fast samples age out of the window', () => {
  const vt = virtualTime()
  const clock = createClock({ now: vt.now })
  for (let i = 0; i < 10; i++) { vt.advance(0.1); clock.update(vt.now() - SKEW - 0.05) }
  // Latency rises to 150 ms and stays there for longer than the window.
  for (let i = 0; i < 80; i++) { vt.advance(0.1); clock.update(vt.now() - SKEW - 0.15); clock.serverNow() }
  assert.ok(Math.abs(clock.offset() - (SKEW + 0.15)) < 0.01, `offset ${clock.offset()} should track the new minimum`)
})

test('isSynced is false until the first state; rtt is an average of pongs', () => {
  const vt = virtualTime()
  const clock = createClock({ now: vt.now })
  assert.equal(clock.isSynced(), false)
  assert.equal(clock.serverNow(), 0)
  clock.update(vt.now() - 1)
  assert.equal(clock.isSynced(), true)
  const sent = vt.now()
  vt.advance(0.08)
  clock.recordPong(sent)
  assert.ok(Math.abs(clock.rtt() - 0.08) < 1e-9)
})
