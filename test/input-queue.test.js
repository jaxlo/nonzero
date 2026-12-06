// The server-side input queue decides which input is applied on each tick,
// what happens when none arrived in time, and what happens when too many did.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createInputQueue } from '../src/server/input-queue.js'
import { INPUT_QUEUE_MAX, INPUT_HOLD_MAX_TICKS, INPUT_BUFFER_TARGET } from '../src/shared/constants.js'

const input = (seq, overrides = {}) => ({ seq, forward: false, backward: false, left: false, right: false, yaw: 0, ...overrides })

test('nothing is applied until INPUT_BUFFER_TARGET inputs are waiting', () => {
  const q = createInputQueue()
  assert.equal(q.next(), null, 'empty: still buffering')
  q.push(input(0))
  for (let i = 0; i < INPUT_BUFFER_TARGET - 1; i++) {
    assert.equal(q.next(), null, 'one input is not enough')
    assert.equal(q.flowing, false)
  }
  q.push(input(1))
  assert.equal(q.next().seq, 0, 'buffer full: the first input is applied')
  assert.equal(q.flowing, true)
  assert.equal(q.ack, 0)
  assert.equal(q.stats.buffering, INPUT_BUFFER_TARGET)
})

test('inputs are applied exactly once, in order, and the ack follows them', () => {
  const q = createInputQueue({ bufferTarget: 1 })
  assert.equal(q.ack, -1)
  q.push(input(0)); q.push(input(1)); q.push(input(2))
  assert.equal(q.pending, 3)
  assert.equal(q.next().seq, 0); assert.equal(q.ack, 0)
  assert.equal(q.next().seq, 1); assert.equal(q.ack, 1)
  assert.equal(q.next().seq, 2); assert.equal(q.ack, 2)
  assert.equal(q.pending, 0)
})

test('duplicate or out-of-order inputs are rejected', () => {
  const q = createInputQueue({ bufferTarget: 1 })
  assert.equal(q.push(input(5)), true)
  assert.equal(q.push(input(5)), false, 'duplicate')
  assert.equal(q.push(input(3)), false, 'older')
  assert.equal(q.push(input(6)), true)
  assert.equal(q.stats.rejected, 2)
  assert.equal(q.pending, 2)
})

test('an empty queue re-applies the last input for INPUT_HOLD_MAX_TICKS ticks without advancing the ack', () => {
  const q = createInputQueue({ bufferTarget: 1 })
  q.push(input(0, { forward: true, yaw: 0.7 }))
  assert.equal(q.next().seq, 0)
  for (let i = 0; i < INPUT_HOLD_MAX_TICKS; i++) {
    const held = q.next()
    assert.equal(held.forward, true, `tick ${i} still holds forward`)
    assert.equal(held.yaw, 0.7)
    assert.equal(q.ack, 0, 'ack must not advance for a held input')
  }
  assert.equal(q.stats.held, INPUT_HOLD_MAX_TICKS)
})

test('after the hold limit the player goes idle but keeps facing the same way', () => {
  const q = createInputQueue({ bufferTarget: 1 })
  q.push(input(0, { forward: true, right: true, yaw: 2.1 }))
  q.next()
  for (let i = 0; i < INPUT_HOLD_MAX_TICKS; i++) q.next()
  const idle = q.next()
  assert.equal(idle.forward, false)
  assert.equal(idle.right, false)
  assert.equal(idle.yaw, 2.1, 'yaw is kept so the player does not spin to 0')
  assert.equal(q.ack, 0)
  assert.equal(q.stats.idle, 1)
})

test('a held input never repeats a one-shot reset or jump', () => {
  const q = createInputQueue({ bufferTarget: 1 })
  q.push(input(0, { reset: true, jump: true, forward: true }))
  const real = q.next()
  assert.equal(real.reset, true, 'the real input resets once')
  assert.equal(real.jump, true, 'and jumps once')
  const held = q.next()
  assert.equal(held.reset, false, 'the held copy must not reset again')
  assert.equal(held.jump, false, 'nor jump again')
  assert.equal(held.forward, true, 'but movement is still held')
})

test('a late input ends the hold and is applied normally', () => {
  const q = createInputQueue({ bufferTarget: 1 })
  q.push(input(0, { forward: true }))
  q.next()
  q.next() // held
  q.push(input(1, { left: true }))
  const applied = q.next()
  assert.equal(applied.seq, 1)
  assert.equal(applied.left, true)
  assert.equal(q.ack, 1)
})

test('an overfull queue keeps only the newest INPUT_QUEUE_MAX inputs', () => {
  const q = createInputQueue({ bufferTarget: 1 })
  for (let s = 0; s < INPUT_QUEUE_MAX + 3; s++) q.push(input(s))
  assert.equal(q.pending, INPUT_QUEUE_MAX)
  assert.equal(q.stats.dropped, 3)
  assert.equal(q.next().seq, 3, 'the oldest three were dropped, so seq 3 is applied first')
  assert.equal(q.ack, 3)
})

test('queue limits are configurable for tests and tuning', () => {
  const q = createInputQueue({ queueMax: 2, holdMaxTicks: 1, bufferTarget: 1 })
  q.push(input(0)); q.push(input(1)); q.push(input(2))
  assert.equal(q.pending, 2)
  q.next(); q.next()
  q.next() // held once
  assert.equal(q.next().forward, false)
  assert.equal(q.stats.idle, 1)
})
