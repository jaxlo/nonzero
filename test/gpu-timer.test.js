// Tests for the GPU timer (src/client/gpu-timer.js) against a fake WebGL
// context that records the calls made on it. `npm test` has no GPU, so what
// these check is the bookkeeping: calls are paired, only one query is ever in
// flight, and unreliable results are dropped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createGpuTimer } from '../src/client/gpu-timer.js'

/** A stand-in for the few WebGL2 members the timer uses. The test sets `available`, `disjoint` and `resultNs`. */
function fakeGl({ extensionName = 'EXT_disjoint_timer_query_webgl2' } = {}) {
  const gl = {
    QUERY_RESULT: 'result',
    QUERY_RESULT_AVAILABLE: 'available',
    calls: [],
    available: false,
    disjoint: false,
    resultNs: 0,
    getExtension(name) {
      return name === extensionName ? { TIME_ELAPSED_EXT: 'time', GPU_DISJOINT_EXT: 'disjoint' } : null
    },
    createQuery() { gl.calls.push('create'); return {} },
    beginQuery() { gl.calls.push('begin') },
    endQuery() { gl.calls.push('end') },
    deleteQuery() { gl.calls.push('delete') },
    getQueryParameter(query, name) { return name === 'available' ? gl.available : gl.resultNs },
    getParameter() { return gl.disjoint },
  }
  return gl
}

test('without the extension there is no timer', () => {
  assert.equal(createGpuTimer(fakeGl({ extensionName: null })), null)
})

test('the older extension name, which Firefox uses, is accepted too', () => {
  assert.notEqual(createGpuTimer(fakeGl({ extensionName: 'EXT_disjoint_timer_query' })), null)
})

test('a measurement is begun, ended, and read once the driver has the result', () => {
  const gl = fakeGl()
  const timer = createGpuTimer(gl)
  timer.begin()
  timer.end()
  assert.equal(timer.read(), null, 'not available yet')

  gl.available = true
  gl.resultNs = 2_500_000
  assert.equal(timer.read(), 2.5)
  assert.deepEqual(gl.calls, ['create', 'begin', 'end', 'delete'])
  assert.equal(timer.read(), 2.5, 'the last value stays until the next one arrives')
})

test('only one query is in flight: frames are skipped until the result was read', () => {
  const gl = fakeGl()
  const timer = createGpuTimer(gl)
  for (let frame = 0; frame < 3; frame++) {
    timer.begin()
    timer.end()
    timer.read()
  }
  assert.deepEqual(gl.calls, ['create', 'begin', 'end'], 'frames 2 and 3 must not touch WebGL')

  gl.available = true
  timer.read()
  timer.begin()
  timer.end()
  assert.deepEqual(gl.calls, ['create', 'begin', 'end', 'delete', 'create', 'begin', 'end'])
})

test('a result is not read while its query is still being measured', () => {
  const gl = fakeGl()
  const timer = createGpuTimer(gl)
  gl.available = true
  gl.resultNs = 1_000_000
  timer.begin()
  assert.equal(timer.read(), null)
  timer.end()
  assert.equal(timer.read(), 1)
})

test('a disjoint result is thrown away and the previous value kept', () => {
  const gl = fakeGl()
  const timer = createGpuTimer(gl)
  gl.available = true
  gl.resultNs = 3_000_000
  timer.begin()
  timer.end()
  assert.equal(timer.read(), 3)

  gl.disjoint = true
  gl.resultNs = 900_000_000
  timer.begin()
  timer.end()
  assert.equal(timer.read(), 3)
  assert.equal(gl.calls.at(-1), 'delete', 'the query is still freed')
})
