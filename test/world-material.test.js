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
import { NOISE_CELL, NOISE_INSET, createWorldMaterials } from '../src/client/world-material.js'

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
