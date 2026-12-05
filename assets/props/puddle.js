// A puddle: a dark, flat, irregular patch 2 cm above the ground, for the
// trench floor, the lanes and the low corners of the plaza. Not a blockout
// prop kind; `width` [2] by `depth` [1.5] metres, the origin in its middle
// on the ground. `material` ['paving.dark'] is the water: on the plaza's
// paving a darker paving reads as wet, while 'asphalt.wet' (the palette's
// puddle colour) reads as a hole there at noon and suits the trench floor.
//
// It is thin geometry only, one flat polygon: a seeded ring of points round
// the middle, written directly as a fan of triangles (thin.js's panel wants
// convex quads, and a ring with a dent in it is not one). Each triangle is
// wound counter-clockwise seen from above, so it faces up; single-sided. A
// smaller, paler patch sits on it now and then: the sky caught in the water.
//
// Nothing collides: a puddle is walked through.

import { materialIndex } from '../../src/bake/palette.js'
import { mergeMeshes } from '../../src/bake/thin.js'

const POINTS = 12

// A flat ring polygon at height y as a triangle fan, in the thin mesh
// contract ({ positions: 9 floats per triangle, materials: one per triangle }).
function patch(cx, cz, rx, rz, y, rng, material) {
  const ring = []
  for (let i = 0; i < POINTS; i++) {
    const a = (i / POINTS) * Math.PI * 2
    const k = rng.range(0.7, 1)
    ring.push([cx + Math.sin(a) * rx * k, y, cz + Math.cos(a) * rz * k])
  }
  const positions = new Float32Array(POINTS * 9)
  for (let i = 0; i < POINTS; i++) {
    // Angle a runs from +Z toward +X, which is counter-clockwise seen from
    // above (+X is west, on the left of a north-up plan): middle, this
    // point, the next one is a triangle facing up.
    positions.set([cx, y, cz, ...ring[i], ...ring[(i + 1) % POINTS]], i * 9)
  }
  return { positions, materials: new Uint8Array(POINTS).fill(materialIndex(material)) }
}

export default {
  collision: false,

  build({ width = 2, depth = 1.5, material = 'paving.dark' } = {}, rng) {
    if (!(width > 0.2 && depth > 0.2 && width <= 12 && depth <= 12)) throw new Error(`props/puddle: width and depth must be between 0.2 and 12 m, got ${width} x ${depth}`)
    const meshes = [patch(0, 0, width / 2, depth / 2, 0.02, rng, material)]
    if (rng.next() < 0.5) {
      meshes.push(patch(rng.range(-0.15, 0.15) * width, rng.range(-0.15, 0.15) * depth, width * 0.18, depth * 0.12, 0.025, rng, 'glass'))
    }
    return { thin: mergeMeshes(meshes) }
  },
}
