// The world shader, as far as it can be checked without a GPU
// (client/world-material.js). What the GLSL draws is judged by eye in a
// browser (scripts/shot.mjs). Two things about it are plain arithmetic or
// plain text, and both went wrong or could go wrong without anyone seeing it
// on the development machine:
//
// - where the surface noise is sampled: a face that lies exactly between two
//   noise cells is drawn correctly by a GPU that interpolates a constant
//   exactly, and torn into streaks by one that does not;
// - the performance model of design.md section 2: nothing per pixel but a
//   hash, a dither threshold and fog. A texture read in the fragment stage
//   would still look right and cost the frame rate on the reference machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { NOISE_CELL, NOISE_INSET, createWorldMaterials, skyFill } from '../src/client/world-material.js'
import { buildColormap } from '../src/bake/colormap.js'
import { colormapKeyframes, directionalLight } from '../src/shared/daytime.js'
import { SAMPLE_PALETTE } from './helpers/sample-palette.js'

const { world, sky } = createWorldMaterials(new THREE.PerspectiveCamera())

test('a face at a round coordinate is never on the boundary between two noise cells', () => {
  // Every multiple of 5 mm out to 40 m, for a face looking either way along
  // the axis, in the 32-bit arithmetic of the shader: the position in cells,
  // moved behind the face by NOISE_INSET.
  const f = Math.fround
  let closest = { distance: Infinity }
  for (let step = -8000; step <= 8000; step++) {
    const coordinate = step * 0.005
    for (const facing of [1, -1]) {
      const cell = f(f(f(coordinate) / f(NOISE_CELL)) - f(facing * NOISE_INSET))
      const distance = Math.abs(cell - Math.round(cell))
      if (distance < closest.distance) closest = { distance, coordinate, facing }
    }
  }
  assert.ok(
    closest.distance > 0.02,
    `a face at ${closest.coordinate} m looking toward ${closest.facing > 0 ? '+' : '-'} is ${closest.distance.toFixed(4)} of a cell from a boundary`,
  )
  // Still inside the first cell behind the surface, or it would show the
  // noise of whatever lies deeper.
  assert.ok(NOISE_INSET > 0.25 && NOISE_INSET < 0.75)
})

test('a pixel reads no texture: the colormap is looked up per vertex and arrives flat', () => {
  assert.match(world.vertexShader, /texelFetch\(colormap/)
  for (const material of [world, sky]) {
    assert.doesNotMatch(material.fragmentShader, /sampler|texelFetch|texture\w*\s*\(/, 'no texture in a fragment stage')
  }
  // What a face hands to its pixels is not interpolated, in both stages.
  for (const varying of ['vec3 vLow', 'vec3 vHigh', 'float vFrac']) {
    for (const source of [world.vertexShader, world.fragmentShader]) {
      assert.ok(source.includes(`flat varying ${varying};`), `flat varying ${varying}`)
    }
  }
})

test('the modes are compile-time: a pixel runs no branch on a uniform for a mode that is off', () => {
  // LIGHTING, GRAIN, NOISE and FOG select code with #if; the only uniforms a fragment
  // stage has are numbers it computes with.
  assert.match(world.vertexShader, /#if LIGHTING == 1/)
  assert.match(world.fragmentShader, /#if GRAIN == 1/)
  assert.match(world.fragmentShader, /#if NOISE == 1/)
  assert.match(world.fragmentShader, /#if FOG == 1/)
  for (const material of [world, sky]) {
    const uniforms = [...material.fragmentShader.matchAll(/uniform (\w+) (\w+);/g)].map((match) => `${match[1]} ${match[2]}`)
    for (const uniform of uniforms) assert.match(uniform, /^(float|vec2|vec3) /, `${uniform} looks like a mode switch`)
    assert.doesNotMatch(material.fragmentShader, /\bif\s*\(/, 'no if statement per pixel')
  }
})

test('the hand-over is lit by the sky: the ground at dawn and dusk is dim, not darker than at midnight', () => {
  // A concrete floor (normal straight up) as the shader colours it: the
  // light is the directional part mixed with the sky by skyFill, and picks a
  // row of the real colormap for the time of day.
  const colormap = buildColormap(SAMPLE_PALETTE)
  const entry = SAMPLE_PALETTE.findIndex((colour) => colour.name === 'concrete')
  const brightness = (fraction) => {
    const light = directionalLight(fraction)
    const amount = light.intensity * light.y * (1 - skyFill(light.intensity)) + skyFill(light.intensity)
    const row = Math.round(amount * (colormap.lightLevels - 1))
    const at = ((colormapKeyframes(fraction).from * colormap.lightLevels + row) * colormap.entries + entry) * 4
    return colormap.data[at] + colormap.data[at + 1] + colormap.data[at + 2]
  }
  assert.equal(skyFill(1), 0.3, 'in full sun or moon the fill is the plain 30%')
  for (const fraction of [0, 0.5]) {
    assert.ok(brightness(fraction) > brightness(0.75), `the ground at ${fraction}: ${brightness(fraction)}, at midnight ${brightness(0.75)}`)
    assert.ok(brightness(fraction) < brightness(0.25), `and darker than at noon (${brightness(0.25)})`)
  }
})

test('a surface fades into the sky behind it, not into one flat fog colour', () => {
  // Looking down from a height, distant geometry is in front of the dark
  // depth below the horizon; a single fog colour made it glow pale there.
  assert.match(world.vertexShader, /fogBehind\(world\.xyz\)/)
  assert.match(world.fragmentShader, /mix\(vFogColour, colour/)
  assert.doesNotMatch(world.fragmentShader, /mix\(fogColor, colour/)
})
