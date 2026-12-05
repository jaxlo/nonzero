// A mat of moss: the trench's 'moss-patch' (scenes/sump.blockout.js, zone
// T), moss at the foot of walls, on the court's treads and in the cracks of
// the plaza (zone 'site': "moss in the cracks").
//
// Three to twelve blotches (about one per square metre) scattered over
// width x depth, each a very low fan of 7 triangles over a seeded ragged
// outline: the first ones big and dark, the last small and light, lying on
// top. A 3 x 2 m mat is about 50 triangles. It lies at most 0.06 m above
// the ground, under any step a player notices, and nothing collides.
//
// The origin is the middle of the mat on the ground. With `wall: true` the
// mat is turned up onto the wall plane z = 0, facing +Z, and the origin is
// the middle of its bottom edge: damp moss and algae climbing a wall.

import { mergeMeshes } from '../../src/bake/thin.js'
import { check, dome } from './_plant.js'

const TONES = {
  moss: ['moss.wet', 'moss', 'moss.bright'],
  damp: ['algae', 'moss.wet', 'moss'],
  dark: ['moss.dark', 'moss.wet', 'moss'],
  lichen: ['lichen', 'moss.dark', 'lichen'],
}

export default {
  collision: false,

  build({ width = 3, depth = 2, tone = 'moss', wall = false } = {}, rng) {
    check('moss-mat', 'width', width, 0.3, 12)
    check('moss-mat', 'depth', depth, 0.3, 12)
    const tones = TONES[tone]
    if (!tones) throw new Error(`foliage/moss-mat: tone must be one of ${Object.keys(TONES).join(', ')}, got ${tone}`)
    // Scattered blotches, not one patch: one big ragged patch in flat
    // colour reads as a leaf lying on the ground. Each blotch is a very low
    // fan of 7 triangles; bigger ones lie under smaller, lighter ones.
    const count = Math.min(12, Math.max(3, Math.round(width * depth * 1.2)))
    const layers = []
    for (let i = 0; i < count; i++) {
      const t = i / count // 0 first (big, dark, low) to 1 last (small, light, high)
      const size = (0.8 - 0.45 * t) * Math.min(width, depth) * rng.range(0.6, 1)
      const blotch = dome(rng, { width: size * rng.range(0.8, 1.6), depth: size, base: 0.015 + 0.03 * t, rise: 0.01, sides: 7, ragged: 0.5, material: tones[Math.min(2, Math.floor(t * 3))] })
      const dx = rng.range(-0.5, 0.5) * (width - size)
      const dz = rng.range(-0.5, 0.5) * (depth - size)
      for (let k = 0; k < blotch.positions.length; k += 3) {
        blotch.positions[k] += dx
        blotch.positions[k + 2] += dz
      }
      layers.push(blotch)
    }
    const mesh = mergeMeshes(layers)
    if (wall) {
      // A quarter turn about +X takes up (+Y) to out of the wall (+Z), and
      // keeps the winding: (x, y, z) -> (x, -z, y), lifted so it starts at y = 0.
      const p = mesh.positions
      for (let i = 0; i < p.length; i += 3) {
        const y = p[i + 1]
        p[i + 1] = depth / 2 - p[i + 2]
        p[i + 2] = y
      }
    }
    return { thin: mesh }
  },
}
