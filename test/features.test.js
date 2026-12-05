// Tests for the feature registry (src/client/features.js): registration,
// changes, validation and URL overrides. Pure logic, no browser needed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createFeatures } from '../src/client/features.js'

/** A callback that records every value it is called with. */
function recorder() {
  const calls = []
  const onChange = (value) => calls.push(value)
  return { calls, onChange }
}

test('the callback gets the starting value at registration and every change after', () => {
  const features = createFeatures()
  const { calls, onChange } = recorder()
  features.boolean('fog', true, onChange)
  assert.deepEqual(calls, [true])

  features.set('fog', false)
  assert.equal(features.get('fog'), false)
  assert.deepEqual(calls, [true, false])
})

test('setting the value it already has does not call back', () => {
  const features = createFeatures()
  const { calls, onChange } = recorder()
  features.range('fakePlayers', { min: 0, max: 1000 }, 0, onChange)
  features.set('fakePlayers', 0)
  assert.deepEqual(calls, [0])
})

test('all three kinds hold their own type of value', () => {
  const features = createFeatures()
  features.boolean('wireframe', false, () => {})
  features.choice('grain', ['off', 'bayer', 'white'], 'bayer', () => {})
  features.range('fakePlayers', { min: 0, max: 1000, step: 10 }, 0, () => {})

  features.set('wireframe', true)
  features.set('grain', 'white')
  features.set('fakePlayers', 200)
  assert.deepEqual(features.list(), [
    { name: 'wireframe', type: 'boolean', value: true },
    { name: 'grain', type: 'choice', options: ['off', 'bayer', 'white'], value: 'white' },
    { name: 'fakePlayers', type: 'range', min: 0, max: 1000, step: 10, value: 200 },
  ])
})

test('a value the feature cannot take throws and changes nothing', () => {
  const features = createFeatures()
  const { calls, onChange } = recorder()
  features.boolean('wireframe', false, () => {})
  features.choice('grain', ['off', 'bayer'], 'off', onChange)
  features.range('fakePlayers', { min: 0, max: 1000 }, 0, () => {})

  assert.throws(() => features.set('wireframe', 1), /"wireframe" must be true or false/)
  assert.throws(() => features.set('grain', 'blue'), /"grain" must be one of off, bayer/)
  assert.throws(() => features.set('fakePlayers', 1001), /"fakePlayers" must be a number from 0 to 1000/)
  assert.throws(() => features.set('fakePlayers', NaN), /"fakePlayers" must be a number/)
  assert.equal(features.get('grain'), 'off')
  assert.deepEqual(calls, ['off'])
})

test('unknown and duplicate names throw', () => {
  const features = createFeatures()
  features.boolean('fog', true, () => {})
  assert.throws(() => features.get('fgo'), /no feature named "fgo"/)
  assert.throws(() => features.set('fgo', true), /no feature named "fgo"/)
  assert.throws(() => features.boolean('fog', false, () => {}), /"fog" is registered twice/)
})

test('a bad default throws at registration', () => {
  const features = createFeatures()
  assert.throws(() => features.choice('grain', ['off', 'bayer'], 'white', () => {}), /"grain" must be one of/)
})

test('the URL replaces defaults, typed by the kind of feature', () => {
  const features = createFeatures('?debug&set=wireframe:1,grain:white,fakePlayers:200,fog:false')
  const seen = {}
  features.boolean('wireframe', false, (v) => { seen.wireframe = v })
  features.boolean('fog', true, (v) => { seen.fog = v })
  features.choice('grain', ['off', 'bayer', 'white'], 'bayer', (v) => { seen.grain = v })
  features.range('fakePlayers', { min: 0, max: 1000 }, 0, (v) => { seen.fakePlayers = v })
  features.boolean('untouched', true, (v) => { seen.untouched = v })

  // The callbacks saw the URL's value, never the default.
  assert.deepEqual(seen, { wireframe: true, fog: false, grain: 'white', fakePlayers: 200, untouched: true })
  assert.deepEqual(features.unknownOverrides(), [])
})

test('a bad URL value throws when its feature registers', () => {
  const features = createFeatures('?set=wireframe:maybe,grain:blue,fakePlayers:lots,scale:')
  assert.throws(() => features.boolean('wireframe', false, () => {}), /"wireframe" must be true or false/)
  assert.throws(() => features.choice('grain', ['off', 'bayer'], 'off', () => {}), /"grain" must be one of/)
  assert.throws(() => features.range('fakePlayers', { min: 0, max: 1000 }, 0, () => {}), /"fakePlayers" must be a number/)
  assert.throws(() => features.range('scale', { min: 0, max: 1 }, 1, () => {}), /"scale" must be a number/)
})

test('a malformed set parameter throws straight away', () => {
  assert.throws(() => createFeatures('?set=wireframe'), /set must look like "name:value,name:value", got "wireframe"/)
  assert.throws(() => createFeatures('?set=wireframe:1,,fog:0'), /set must look like/)
})

test('names in the URL that nobody registered are reported', () => {
  const features = createFeatures('?set=wirefram:1,fog:0')
  features.boolean('wireframe', false, () => {})
  features.boolean('fog', true, () => {})
  assert.deepEqual(features.unknownOverrides(), ['wirefram'])
})
