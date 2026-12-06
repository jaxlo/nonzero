// The neon halos (client/halos.js): where they go, how big and what colour,
// worked out from a mesh without a GPU; and the strength by time of day.
// What the shader draws is judged with screenshots (docs/looking.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { CLUSTER_SIZE, HALO_RANGE, createHalos, findHaloSources, haloStrength } from '../src/client/halos.js'
import { createLightUniforms } from '../src/client/world-material.js'
import { FACE, boxMesh } from './helpers/box-mesh.js'

/** Several meshes as one. */
function merge(...meshes) {
  return {
    positions: Float32Array.from(meshes.flatMap((mesh) => [...mesh.positions])),
    materials: Uint8Array.from(meshes.flatMap((mesh) => [...mesh.materials])),
  }
}

// In a box from boxMesh every face has its FACE index as material: let the
// +Z face (a sign facing +Z) be the only light, in red.
const RED = [1, 0.2, 0.1]
const signOnly = (entry) => (entry === FACE.PLUS_Z ? RED : null)

test('a lit face becomes one halo, in front of it, in its colour, sized by its area', () => {
  const [halo, ...rest] = findHaloSources(boxMesh([0, 2, 0], [1, 3, 0.2]), signOnly)
  assert.equal(rest.length, 0)
  // The +Z face is the square x 0..1, y 2..3 at z = 0.2: the halo is at its
  // middle, lifted out along +Z.
  assert.ok(Math.abs(halo.x - 0.5) < 1e-6 && Math.abs(halo.y - 2.5) < 1e-6, `${halo.x}, ${halo.y}`)
  assert.ok(halo.z > 0.2 && halo.z < 0.6, `in front of the face: z = ${halo.z}`)
  assert.deepEqual(halo.colour, RED)
  assert.deepEqual(halo.facing, [0, 0, 1], 'a sign faces one way, and is dark from behind')
  const small = findHaloSources(boxMesh([0, 2, 0], [0.3, 2.3, 0.2]), signOnly)[0]
  assert.ok(halo.radius > small.radius, 'a larger light glows further')
})

test('lights close together share a halo; lights far apart get one each, largest first', () => {
  const sign = boxMesh([0, 2, 0], [1, 3, 0.2])
  const letter = boxMesh([0.2, 3.1, 0], [0.5, 3.4, 0.2]) // in the same cluster as the sign
  const far = boxMesh([10, 2, 0], [10.5, 2.5, 0.2])
  const halos = findHaloSources(merge(far, sign, letter), signOnly)
  assert.equal(halos.length, 2)
  assert.ok(halos[0].x < 1 && halos[1].x > 9, 'the larger (sign and letter) first')
  assert.ok(CLUSTER_SIZE >= 1)
})

test('a light beyond HALO_RANGE from the origin gets no halo (the skyline), one inside does', () => {
  const near = boxMesh([5, 2, 0], [6, 3, 0.2])
  const far = boxMesh([HALO_RANGE + 10, 2, 0], [HALO_RANGE + 12, 3, 0.2])
  const halos = findHaloSources(merge(far, near), signOnly)
  assert.equal(halos.length, 1)
  assert.ok(halos[0].x < 10, `only the near light glows (x = ${halos[0].x})`)
})

test('nothing emissive, no halos; and the count is capped', () => {
  assert.deepEqual(findHaloSources(boxMesh([0, 0, 0], [1, 1, 1]), () => null), [])
  const row = merge(...Array.from({ length: 20 }, (_, i) => boxMesh([i * 5, 2, 0], [i * 5 + 1, 3, 0.2])))
  assert.equal(findHaloSources(row, signOnly, { cap: 8 }).length, 8)
})

test('halos are faint in the sun and full at night', () => {
  assert.ok(haloStrength(0.25) < 0.5, `noon: ${haloStrength(0.25)}`)
  assert.equal(haloStrength(0.75), 1)
  assert.ok(haloStrength(0.5) > 0.9, 'dusk: the sun is down')
})

test('all halos are one instanced draw: a square per halo, added to the picture, never hiding anything', () => {
  const sources = findHaloSources(merge(boxMesh([0, 2, 0], [1, 3, 0.2]), boxMesh([10, 2, 0], [11, 3, 0.2])), signOnly)
  const light = createLightUniforms()
  const mesh = createHalos(sources, light)
  assert.equal(mesh.geometry.instanceCount, 2)
  assert.equal(mesh.geometry.attributes.centre.count, 2)
  assert.equal(mesh.geometry.attributes.facing.count, 2)
  assert.equal(mesh.material.blending, THREE.AdditiveBlending)
  assert.equal(mesh.material.depthWrite, false)
  assert.equal(mesh.material.uniforms.grainShift, light.grainShift, 'the world\'s dither')
  assert.doesNotMatch(mesh.material.fragmentShader, /sampler|texelFetch|texture\w*\s*\(/, 'no texture per pixel')
})

test('a light that shines all ways (every face of a box lit) glows from every side', () => {
  const [globe] = findHaloSources(boxMesh([0, 2, 0], [0.4, 2.4, 0.4]), () => RED)
  assert.deepEqual(globe.facing, [0, 0, 0])
})
