// Time of day is derived from the server clock by pure functions, so every
// client agrees on it. These tests pin the properties the renderer relies on:
// the day wraps without a jump, the sun is a unit vector that is under the
// ground at night, and the colormap blend never loses or gains light.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DAY_LENGTH_SECONDS } from '../src/shared/constants.js'
import { KEYFRAME_NAMES, dayFraction, sunDirection, sunIntensity, directionalLight, colormapKeyframes } from '../src/shared/daytime.js'

const DAY = DAY_LENGTH_SECONDS

/** Day fractions spread over the whole day, including both ends. */
const fractions = Array.from({ length: 2001 }, (_, i) => Math.min(i / 2000, 1 - 1e-12))

/** Distance between two day fractions going the short way round the circle. */
const circularDistance = (a, b) => Math.min(Math.abs(a - b), 1 - Math.abs(a - b))

test('the day is 20 minutes long', () => {
  assert.equal(DAY, 1200)
})

test('the day fraction runs from 0 at the start of a day to just under 1', () => {
  const start = 5000
  assert.equal(dayFraction(start, start), 0)
  assert.equal(dayFraction(start + DAY / 4, start), 0.25)
  assert.equal(dayFraction(start + DAY / 2, start), 0.5)
  assert.ok(Math.abs(dayFraction(start + DAY - 0.001, start) - (1 - 0.001 / DAY)) < 1e-9)
})

test('the day fraction wraps: later days, and times before the start, give the same answer', () => {
  const start = 123.456
  for (const offset of [0, 1, 299.5, 600, 1199.9]) {
    const expected = offset / DAY
    for (const days of [-3, -1, 0, 1, 2, 50]) {
      const f = dayFraction(start + offset + days * DAY, start)
      assert.ok(circularDistance(f, expected) < 1e-9, `offset ${offset} s, ${days} days later: ${f}`)
    }
  }
})

test('the day fraction is always in [0, 1), also a hair before the start of a day', () => {
  for (const t of [-1e-18, -1e-9, -0.5, 0, 1e-9, DAY - 1e-9, DAY, 7 * DAY, -7 * DAY, 1e7 + 0.1]) {
    const f = dayFraction(t, 0)
    assert.ok(f >= 0 && f < 1, `time ${t}: ${f}`)
  }
})

test('the day fraction is continuous, across midnight of the clock and across the wrap', () => {
  const start = 77
  const step = 1 / 30 // one tick
  let previous = dayFraction(start - 2 * DAY, start)
  for (let t = start - 2 * DAY + step; t < start + 2 * DAY; t += step) {
    const f = dayFraction(t, start)
    assert.ok(circularDistance(f, previous) < 1.01 * step / DAY, `jump at ${t}: ${previous} -> ${f}`)
    previous = f
  }
})

test('the sun direction is a unit vector at every time of day', () => {
  for (const f of fractions) {
    const { x, y, z } = sunDirection(f)
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-12, `fraction ${f}`)
  }
})

test('the sun rises in the east (-X), is highest at noon leaning south (-Z), and sets in the west (+X)', () => {
  const near = (a, b) => Math.abs(a - b) < 1e-12
  const dawn = sunDirection(0)
  assert.ok(near(dawn.x, -1) && near(dawn.y, 0) && near(dawn.z, 0), JSON.stringify(dawn))
  const dusk = sunDirection(0.5)
  assert.ok(near(dusk.x, 1) && near(dusk.y, 0) && near(dusk.z, 0), JSON.stringify(dusk))
  const noon = sunDirection(0.25)
  assert.ok(near(noon.x, 0) && noon.y > 0.7 && noon.z < -0.4, JSON.stringify(noon))
  for (const f of fractions) assert.ok(sunDirection(f).y <= noon.y + 1e-12, `higher than noon at ${f}`)
})

test('the sun is above the horizon by day and below it at night', () => {
  for (const f of fractions) {
    const { y } = sunDirection(f)
    if (f > 0.001 && f < 0.499) assert.ok(y > 0, `day fraction ${f}: y = ${y}`)
    if (f > 0.501 && f < 0.999) assert.ok(y < 0, `night fraction ${f}: y = ${y}`)
  }
})

test('the sun intensity is 0 all night, 1 around noon, and changes smoothly in between', () => {
  let previous = sunIntensity(fractions.at(-1))
  for (const f of fractions) {
    const s = sunIntensity(f)
    assert.ok(s >= 0 && s <= 1, `fraction ${f}: ${s}`)
    // Exactly at sunset sin(pi) is not exactly 0 in floating point, hence "after".
    if (f > 0.5) assert.equal(s, 0, `night fraction ${f}`)
    assert.ok(Math.abs(s - previous) < 0.03, `pop at ${f}: ${previous} -> ${s}`)
    previous = s
  }
  assert.equal(sunIntensity(0), 0)
  assert.ok(sunIntensity(0.5) < 1e-12)
  assert.equal(sunIntensity(0.25), 1)
})

test('the one light is the sun by day and a moon opposite it at night, always a unit vector above the horizon', () => {
  for (const f of fractions) {
    const light = directionalLight(f)
    const sun = sunDirection(f)
    assert.ok(Math.abs(Math.hypot(light.x, light.y, light.z) - 1) < 1e-12, `fraction ${f}`)
    assert.ok(light.y >= 0, `fraction ${f}: the light is under the ground (y = ${light.y})`)
    assert.ok(light.intensity >= 0 && light.intensity <= 1, `fraction ${f}: intensity ${light.intensity}`)
    const side = f > 0.001 && f < 0.499 ? 1 : f > 0.501 && f < 0.999 ? -1 : 0
    if (side === 0) continue // within a moment of the hand-over either one is right
    const dot = light.x * sun.x + light.y * sun.y + light.z * sun.z
    assert.ok(Math.abs(dot - side) < 1e-12, `fraction ${f}: ${side === 1 ? 'not the sun' : 'not opposite the sun'}`)
    if (side === 1) assert.equal(light.intensity, sunIntensity(f), `fraction ${f}`)
  }
})

test('the moon lights the night: full at midnight, and gaining strength more slowly than the sun does', () => {
  assert.equal(directionalLight(0.75).intensity, 1)
  assert.equal(directionalLight(0.25).intensity, 1)
  for (const f of fractions) {
    if (f > 0.55 && f < 0.95) assert.ok(directionalLight(f).intensity > 0.2, `the night is unlit at ${f}`)
  }
  // The same time after sunset as after sunrise: the moon is still weak
  // where the sun is already at full strength (see MOON_FULL_HEIGHT).
  assert.equal(directionalLight(0.05).intensity, 1)
  assert.ok(directionalLight(0.55).intensity < 0.3)
  assert.ok(Math.abs(directionalLight(0.55).intensity - directionalLight(0.95).intensity) < 1e-12, 'dusk and dawn mirror each other')
})

test('the hand-over between sun and moon passes through darkness: no face changes its light in one step', () => {
  assert.ok(directionalLight(0).intensity < 1e-12)
  assert.ok(directionalLight(0.5).intensity < 1e-12)
  // What the shader computes for a face, for normals all round the compass
  // and up; a step here is 1/2000 of a day, 0.6 s.
  const normals = [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0], [0.6, 0.8, 0], [-0.6, 0.8, 0], [0, 0.8, -0.6]]
  const amount = (f, [nx, ny, nz]) => {
    const light = directionalLight(f)
    return light.intensity * Math.max(0, nx * light.x + ny * light.y + nz * light.z)
  }
  let previous = normals.map((n) => amount(fractions.at(-1), n))
  for (const f of fractions) {
    const now = normals.map((n) => amount(f, n))
    now.forEach((a, i) => assert.ok(Math.abs(a - previous[i]) < 0.03, `normal ${normals[i]} pops at ${f}: ${previous[i]} -> ${a}`))
    previous = now
  }
})

test('each colormap keyframe is exact at its quarter of the day', () => {
  assert.deepEqual(KEYFRAME_NAMES, ['dawn', 'noon', 'dusk', 'night'])
  KEYFRAME_NAMES.forEach((name, i) => {
    const { from, blend } = colormapKeyframes(i / KEYFRAME_NAMES.length)
    assert.equal(from, i, name)
    assert.equal(blend, 0, name)
  })
  assert.deepEqual(colormapKeyframes(0.875), { from: 3, to: 0, blend: 0.5 }, 'night blends back into dawn')
})

test('a fraction outside [0, 1) wraps to the same keyframes as the sun does, also below zero', () => {
  // The sun functions are periodic, so "a quarter of a day earlier" may be
  // written as fraction - 0.25. The keyframes must follow the same sun.
  assert.deepEqual(colormapKeyframes(-0.125), colormapKeyframes(0.875))
  assert.deepEqual(colormapKeyframes(-0.75), colormapKeyframes(0.25))
  assert.deepEqual(colormapKeyframes(1), colormapKeyframes(0))
  assert.deepEqual(colormapKeyframes(2.375), colormapKeyframes(0.375))
  for (const f of [-1e-18, -1e-9, -3, -0.999, 1 + 1e-9, 41.7]) {
    const { from, to, blend } = colormapKeyframes(f)
    assert.ok([0, 1, 2, 3].includes(from) && to === (from + 1) % 4, `fraction ${f}: from ${from}, to ${to}`)
    assert.ok(blend >= 0 && blend < 1, `fraction ${f}: blend ${blend}`)
  }
})

test('the two keyframe weights sum to one and no keyframe weight ever jumps', () => {
  /** The pair as one weight per keyframe, so pairs can be compared across a change of `from`. */
  const weights = (f) => {
    const { from, to, blend } = colormapKeyframes(f)
    assert.ok(Number.isInteger(from) && from >= 0 && from < KEYFRAME_NAMES.length, `from at ${f}`)
    assert.ok(Number.isInteger(to) && to >= 0 && to < KEYFRAME_NAMES.length && to !== from, `to at ${f}`)
    assert.ok(blend >= 0 && blend < 1, `blend at ${f}: ${blend}`)
    const w = KEYFRAME_NAMES.map(() => 0)
    w[from] += 1 - blend
    w[to] += blend
    return w
  }
  let previous = weights(fractions.at(-1))
  for (const f of fractions) {
    const w = weights(f)
    assert.ok(Math.abs(w.reduce((sum, x) => sum + x, 0) - 1) < 1e-12, `sum at ${f}`)
    // One step is 1/2000 of a day, which is 4/2000 of the way between two keyframes.
    w.forEach((x, i) => assert.ok(Math.abs(x - previous[i]) < 0.0021, `${KEYFRAME_NAMES[i]} jumps at ${f}`))
    previous = w
  }
})
