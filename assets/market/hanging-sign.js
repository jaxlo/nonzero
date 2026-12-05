// A neon sign hung on two rods from above: from the underside of the catwalk
// over the market's east stalls, or from a bracket (scenes/sump.blockout.js,
// zone M, 'hanging-sign': "neon signs on stall fronts and under the edge of
// the catwalk, above the 4.5 m the lane keeps clear").
//
//   { asset: 'market/hanging-sign', at: [31, 5.75, z], params: { height: 1 } }
//
// Unlike a thing standing on the ground, its origin is the HANG POINT: the
// middle of the line where the rods meet the ceiling. The sign hangs below
// it, `drop` metres of rod and then a `width` by `height` board, flat in the
// plane z = 0 and lit on both faces (+Z and -Z), so it reads from both ends
// of the lane when placed with yaw 0. Its lowest point is drop + height
// below the origin: place it so that stays above 4.5 m over the lane.
//
// The board is a dark frame with a glowing face and made-up lettering
// (./_parts.js) on each side; `vertical` stacks the lettering in a column
// for a tall narrow sign. Thin geometry, nothing collides.

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'
import { cuboid, glyphs } from './_parts.js'

export default {
  collision: false,

  build({ width = 1, height = 0.75, drop = 0.25, glow = 'neon.pink', accent = 'neon.white', frame = 'metal.black' } = {}, rng) {
    if (!(width >= 0.3 && height >= 0.3)) throw new Error('market/hanging-sign: width and height must be at least 0.3 m')
    if (!(drop >= 0)) throw new Error('market/hanging-sign: drop must be zero or more')
    const w = width / 2
    const top = -drop
    const bottom = top - height
    const parts = [cuboid([0, (top + bottom) / 2, 0], [width, height, 0.1], frame)]
    for (const facing of [-1, 1]) {
      const z = facing * 0.051
      const face = [[-w + 0.06, bottom + 0.06, z], [w - 0.06, bottom + 0.06, z], [w - 0.06, top - 0.06, z], [-w + 0.06, top - 0.06, z]]
      parts.push(panel(facing > 0 ? face : [...face].reverse(), { material: glow, doubleSided: false }))
      parts.push(...glyphs({ u: [-w + 0.12, w - 0.12], v: [bottom + 0.12, top - 0.12], at: z }, rng, { facing, material: accent }))
    }
    if (drop > 0) {
      for (const x of [-w + 0.1, w - 0.1]) parts.push(tube([[x, 0, 0], [x, top, 0]], 0.015, { material: 'metal.dark', sides: 4 }))
    }
    return { thin: mergeMeshes(parts) }
  },
}
