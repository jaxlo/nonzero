// A creeper climbing a wall from its foot: the counterpart of the vine
// curtain, for walls whose green comes up from the ground (the alley's
// 0.5 m strip, the yard, the basin walls, the trench sides).
//
// The origin is on the ground at the foot of the wall: the wall is the plane
// z = 0 and the creeper stands off it toward +Z by at most 0.35 m. A few
// woody stems rise from one root and fan out as they climb, so the plant is
// narrow at the bottom (where the player walks past it) and reaches its full
// `width` at its full `height`. Stems are seeded in length, so the top edge
// is ragged. Leaves are single quads facing away from the wall, two
// triangles each; nothing collides.

import { mergeMeshes } from '../../src/bake/thin.js'
import { along, check, leaf, stem, stemPath, weighted } from './_plant.js'

const GREENS = [['vine', 4], ['leaf', 3], ['leaf.light', 1], ['vine.dark', 2], ['leaf.lime', 1]]

export default {
  collision: false,

  build({ width = 3, height = 5, density = 1 } = {}, rng) {
    check('creeper', 'width', width, 0.5, 12)
    check('creeper', 'height', height, 0.5, 20)
    check('creeper', 'density', density, 0.2, 3)
    const parts = []
    const count = Math.max(2, Math.round((width / 0.4) * density))
    for (let i = 0; i < count; i++) {
      // Spread the stems' tops evenly across the width; each climbs from
      // near the root toward its top, so the stems fan out.
      const topX = -width / 2 + (i + 0.5) * (width / count) + rng.range(-0.1, 0.1)
      const reach = height * rng.range(0.55, 1)
      const start = [rng.range(-0.25, 0.25), 0, rng.range(0.08, 0.18)]
      const dir = [topX - start[0], reach, 0]
      const len = Math.hypot(dir[0], dir[1])
      const points = stemPath(rng, start, [dir[0] / len, dir[1] / len, 0], len, { step: 0.7, wander: 0.15, zMin: 0.05, zMax: 0.25 })
      parts.push(stem(points, 0.03, 'bark.dark'))
      along(points, 0.26).forEach((p, k) => {
        const side = k % 2 ? 1 : -1
        // Fuller in the middle of the climb, sparse at the bare woody foot.
        const t = p[1] / reach
        if (t < 0.12 && rng.next() < 0.6) return
        const grow = 0.75 + 0.6 * Math.sin(Math.PI * Math.min(1, t))
        parts.push(leaf([p[0] + side * 0.1, p[1], p[2] + 0.07], {
          facing: [rng.range(-0.5, 0.5), rng.range(-0.1, 0.6), 1],
          up: [side * rng.range(0.3, 1), rng.range(-0.3, 0.6), 0],
          length: grow * rng.range(0.36, 0.5),
          width: grow * rng.range(0.26, 0.36),
          material: weighted(rng, GREENS),
        }))
      })
    }
    return { thin: mergeMeshes(parts) }
  },
}
