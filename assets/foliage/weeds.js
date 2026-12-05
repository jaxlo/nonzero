// Grass and weeds: a tuft in a crack, or with `length` a strip of them along
// the foot of a wall or the edge of a step.
//
// Each blade is a tapering double-sided quad (4 triangles), leaning outward
// from the middle of its clump; a few clumps carry a flower head (a small
// quad on top of a blade). The clumps are scattered along X over `length`
// (0 for a single tuft) and up to `depth` / 2 either side of it in Z. The
// origin is the middle of the strip on the ground. Blades are thin and
// nothing collides: a strip can line a lane's edge without narrowing it.
//
// Height defaults to 0.5 m: knee-high, which is what reads from a camera
// 3 m up and 8 m back. Lower than about 0.3 m disappears at that distance.

import { mergeMeshes } from '../../src/bake/thin.js'
import { blade, check, leaf, weighted } from './_plant.js'

const GRASSES = [['grass', 4], ['leaf.lime', 2], ['grass.dry', 1], ['fern', 1], ['moss.bright', 1]]
const FLOWERS = ['flower.yellow', 'flower.white', 'flower.pink', 'flower.purple', 'flower.orange', 'flower.blue']

export default {
  collision: false,

  build({ length = 0, depth = 0.4, height = 0.5, clumps = 0, flowers = 0.3 } = {}, rng) {
    check('weeds', 'length', length, 0, 30)
    check('weeds', 'depth', depth, 0, 4)
    check('weeds', 'height', height, 0.1, 2)
    check('weeds', 'flowers', flowers, 0, 1)
    // About one clump every 0.8 m of strip, unless told.
    const count = clumps || Math.max(1, Math.round(length / 0.8) + 1)
    const parts = []
    for (let c = 0; c < count; c++) {
      const cx = count === 1 ? 0 : -length / 2 + (c + rng.range(0.2, 0.8)) * (length / count)
      const cz = rng.range(-depth / 2, depth / 2)
      const tall = height * rng.range(0.6, 1.15)
      const blades = 5 + Math.floor(rng.next() * 4)
      for (let b = 0; b < blades; b++) {
        const a = rng.range(0, 2 * Math.PI)
        const out = rng.range(0.05, 0.4) * tall
        parts.push(blade([cx + Math.cos(a) * 0.05, -0.05, cz + Math.sin(a) * 0.05], {
          height: tall * rng.range(0.6, 1) + 0.05,
          width: rng.range(0.08, 0.14),
          lean: [Math.cos(a) * out, Math.sin(a) * out],
          yaw: a + Math.PI / 2 + rng.range(-0.4, 0.4),
          material: weighted(rng, GRASSES),
        }))
      }
      if (rng.next() < flowers) {
        parts.push(leaf([cx + rng.range(-0.1, 0.1), tall * 1.05, cz + rng.range(-0.1, 0.1)], {
          facing: [rng.range(-0.3, 0.3), 1, rng.range(-0.3, 0.3)],
          up: [1, 0, 0],
          length: 0.16,
          width: 0.16,
          material: rng.pick(FLOWERS),
          doubleSided: true,
        }))
      }
    }
    return { thin: mergeMeshes(parts) }
  },
}
