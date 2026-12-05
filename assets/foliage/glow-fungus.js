// A cluster of glowing mushrooms: the plaza's only plant light. At noon the
// caps are small saturated dots in the moss; at night, when every other
// plant is a dark silhouette, they are the "small sharp neon" of the brief
// (design.md section 6) in the damp places: the trench's wall feet, the
// Root's foot, the corners of the alley and the pocket yard.
//
// Each mushroom is a pale stalk (a 3-sided tube, 6 triangles) and a cap: a
// low cone of `sides` triangles facing up in the glow colour, over a flat
// underside of the same count facing down in a dark gill colour, so the cap
// reads as a disc from the camera 3 m up and as a lit edge from the side.
// About 20 triangles a mushroom; the default cluster of 9 is under 200.
//
// The caps are emissive palette entries (neon.*), which ignore the light
// and glow at every hour: keep clusters few and small, accents, not a lawn.
// The origin is the middle of the cluster on the ground; caps stand 0.1 to
// 0.35 m tall, under any step a player notices, and nothing collides.

import { materialIndex } from '../../src/bake/palette.js'
import { mergeMeshes } from '../../src/bake/thin.js'
import { check, stem } from './_plant.js'

const GLOWS = ['neon.teal', 'neon.cyan', 'neon.lime', 'neon.violet', 'neon.magenta']

// A cap: an up-facing cone (rim at y, peak at y + rise) and a flat underside.
function cap(x, y, z, radius, rise, glow, sides = 6) {
  const out = []
  const ring = []
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * 2 * Math.PI
    ring.push([x + Math.cos(a) * radius, y, z + Math.sin(a) * radius])
  }
  const peak = [x, y + rise, z]
  const under = [x, y - rise * 0.3, z]
  // Angle increasing from +X toward +Z turns clockwise seen from above:
  // peak, next, this faces up; under, this, next faces down.
  for (let i = 0; i < sides; i++) out.push(...peak, ...ring[(i + 1) % sides], ...ring[i])
  for (let i = 0; i < sides; i++) out.push(...under, ...ring[i], ...ring[(i + 1) % sides])
  const materials = new Uint8Array(sides * 2)
  materials.fill(materialIndex(glow), 0, sides)
  materials.fill(materialIndex('void'), sides)
  return { positions: Float32Array.from(out), materials }
}

export default {
  collision: false,

  build({ radius = 0.5, count = 9, glow = 'neon.teal', size = 1 } = {}, rng) {
    check('glow-fungus', 'radius', radius, 0.1, 3)
    check('glow-fungus', 'count', count, 1, 40)
    check('glow-fungus', 'size', size, 0.3, 3)
    if (!GLOWS.includes(glow)) throw new Error(`foliage/glow-fungus: glow must be one of ${GLOWS.join(', ')}, got ${glow}`)
    const parts = []
    for (let i = 0; i < count; i++) {
      // Bunched toward the middle (r squared), the tallest in the middle.
      const a = rng.range(0, 2 * Math.PI)
      const r = radius * rng.next() ** 1.5
      const x = Math.cos(a) * r
      const z = Math.sin(a) * r
      const tall = size * (0.1 + 0.25 * (1 - r / radius) * rng.range(0.5, 1))
      const lean = [rng.range(-0.04, 0.04) * size, rng.range(-0.04, 0.04) * size]
      parts.push(stem([[x, -0.02, z], [x + lean[0], tall, z + lean[1]]], 0.015 * size, 'lichen'))
      parts.push(cap(x + lean[0], tall, z + lean[1], size * rng.range(0.05, 0.11), size * 0.04, glow))
    }
    return { thin: mergeMeshes(parts) }
  },
}
