// A curtain of vines hanging from the top of a wall or ledge: the alley's
// 'vine-curtain' (scenes/sump.blockout.js, zone A1) and the green spilling
// over every edge of the plaza.
//
// The origin is the TOP of the curtain, on the wall's face: the wall is the
// plane z = 0, the curtain hangs down from y = 0 to y = -drop and stands off
// the wall toward +Z by at most 0.4 m. (Unlike a grounded asset, which is
// placed at its foot, a curtain is placed at the edge it hangs from: the
// parapet, the ledge, the trench's rim.) On top a cushion of leaves lies
// over the edge, half on the wall's top (z < 0) and half overhanging, so the
// green reads as coming from above rather than being stuck on.
//
// Each strand carries a leaf every 0.3 m; a leaf is a single quad facing
// away from the wall (2 triangles), since a curtain is only seen from in
// front. Every third strand also shows its stem (a 3-sided tube). Strands are seeded in length (45 to 100 % of the drop), so
// the bottom edge is ragged rather than ruled. Nothing collides.
//
// About 25 triangles per square metre of curtain at density 1.

import { mergeMeshes } from '../../src/bake/thin.js'
import { along, check, leaf, stem, stemPath, weighted } from './_plant.js'

const GREENS = [['vine', 5], ['vine.dark', 3], ['leaf', 2], ['leaf.lime', 1], ['leaf.deep', 1]]
const FLOWERS = ['flower.pink', 'flower.purple', 'flower.white', 'flower.orange']

export default {
  collision: false,

  build({ width = 4, drop = 6, density = 1, flowers = 0.04, cushion = true } = {}, rng) {
    check('vine-curtain', 'width', width, 0.5, 20)
    check('vine-curtain', 'drop', drop, 0.5, 30)
    check('vine-curtain', 'density', density, 0.2, 3)
    check('vine-curtain', 'flowers', flowers, 0, 1)
    const parts = []
    const count = Math.max(1, Math.round((width / 0.42) * density))
    for (let i = 0; i < count; i++) {
      const x = -width / 2 + (i + 0.5) * (width / count) + rng.range(-0.12, 0.12)
      // A few strands always reach the full drop, so the curtain keeps its size.
      const length = drop * (i % 4 === 0 ? 1 : rng.range(0.45, 1))
      const points = stemPath(rng, [x, 0.05, rng.range(0.08, 0.2)], [0, -1, 0], length, { step: 0.75, wander: 0.12, zMin: 0.05, zMax: 0.3 })
      // Only every third strand shows its stem: the leaves carry the shape,
      // and a stem costs as much as the leaves on it.
      if (i % 3 === 0) parts.push(stem(points, 0.025, 'vine.dark'))
      along(points, 0.3).forEach((p, k) => {
        const side = k % 2 ? 1 : -1
        const flower = rng.next() < flowers
        // Leaves are largest near the top, where the growth is oldest, and
        // shrink toward the tips: the curtain thins out as it falls.
        const grow = 1.35 - 0.7 * Math.min(1, -p[1] / drop)
        parts.push(leaf([p[0] + side * 0.12, p[1], p[2] + 0.06], {
          facing: [rng.range(-0.5, 0.5), rng.range(-0.2, 0.5), 1],
          up: [side * rng.range(0.2, 0.8), -1, 0],
          length: flower ? 0.22 : grow * rng.range(0.42, 0.6),
          width: flower ? 0.22 : grow * rng.range(0.3, 0.42),
          material: flower ? rng.pick(FLOWERS) : weighted(rng, GREENS),
        }))
      })
    }
    if (cushion) {
      // Leaves lying over the edge, facing up: the source of the curtain.
      const n = Math.round(width / 0.2)
      for (let i = 0; i < n; i++) {
        parts.push(leaf([rng.range(-width / 2, width / 2), rng.range(0.04, 0.16), rng.range(-0.5, 0.25)], {
          facing: [rng.range(-0.4, 0.4), 1, rng.range(0, 0.6)],
          up: [rng.range(-1, 1), 0, rng.range(-1, 1)],
          length: rng.range(0.35, 0.55),
          width: rng.range(0.25, 0.35),
          material: weighted(rng, [['leaf', 2], ['vine', 2], ['moss.bright', 1], ['leaf.lime', 1]]),
        }))
      }
    }
    return { thin: mergeMeshes(parts) }
  },
}
