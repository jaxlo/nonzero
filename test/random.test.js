// Seeded randomness: the same seed always gives the same numbers (the bake
// cache depends on it), different seeds give different ones, and the noise is
// smooth and bounded.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRng, hash3, valueNoise } from '../src/bake/random.js'

test('the same seed gives the same sequence; another seed gives another', () => {
  const take = (seed) => {
    const rng = createRng(seed)
    return Array.from({ length: 20 }, () => rng.next())
  }
  assert.deepEqual(take(7), take(7))
  assert.notDeepEqual(take(7), take(8))
})

test('the sequence is pinned: these exact numbers on every machine', () => {
  // Any change here changes every baked asset that uses randomness, so it
  // should only ever happen on purpose.
  const rng = createRng(1)
  assert.deepEqual([rng.next(), rng.next(), rng.next()], [0.6270739405881613, 0.002735721180215478, 0.5274470399599522])
})

test('next is in [0, 1) and reasonably uniform', () => {
  const rng = createRng(42)
  const buckets = new Array(10).fill(0)
  for (let i = 0; i < 10000; i++) {
    const v = rng.next()
    assert.ok(v >= 0 && v < 1)
    buckets[Math.floor(v * 10)]++
  }
  for (const count of buckets) assert.ok(count > 850 && count < 1150, `a tenth of the range got ${count} of 10000`)
})

test('range and pick stay within what they were given', () => {
  const rng = createRng(5)
  const seen = new Set()
  for (let i = 0; i < 200; i++) {
    const v = rng.range(-2, 3)
    assert.ok(v >= -2 && v < 3)
    seen.add(rng.pick(['a', 'b', 'c']))
  }
  assert.deepEqual([...seen].sort(), ['a', 'b', 'c'])
})

test('hash3 is a pure function of its inputs, in [0, 1), and neighbours are unrelated', () => {
  assert.equal(hash3(1, 2, 3, 4), hash3(1, 2, 3, 4))
  assert.notEqual(hash3(1, 2, 3, 4), hash3(1, 2, 3, 5), 'the seed matters')
  assert.notEqual(hash3(1, 2, 3), hash3(2, 1, 3), 'the axes are not interchangeable')
  let sum = 0
  for (let i = -50; i < 50; i++) {
    const v = hash3(i, -i * 3, 7)
    assert.ok(v >= 0 && v < 1)
    sum += v
  }
  assert.ok(Math.abs(sum / 100 - 0.5) < 0.1, 'values average out near one half')
})

test('valueNoise is bounded, equals the lattice value at whole coordinates, and is smooth in between', () => {
  assert.equal(valueNoise(3, -2, 5, 9), hash3(3, -2, 5, 9) * 2 - 1)
  let previous = valueNoise(0, 0.3, 0.7, 1)
  let range = 0
  for (let i = 1; i <= 2000; i++) {
    const v = valueNoise(i * 0.005, 0.3, 0.7, 1)
    assert.ok(v >= -1 && v <= 1)
    assert.ok(Math.abs(v - previous) < 0.03, `a 0.005 step changed the value by ${Math.abs(v - previous)}`)
    range = Math.max(range, Math.abs(v))
    previous = v
  }
  assert.ok(range > 0.5, 'and it is not flat')
  assert.notEqual(valueNoise(0.5, 0.5, 0.5, 1), valueNoise(0.5, 0.5, 0.5, 2), 'the seed matters')
})
