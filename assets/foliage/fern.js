// A fern: a rosette of arching fronds, for shady wall feet, the court
// around the Root, the trench floor's edges and the beds.
//
// Each frond is a strip of three quads along an arc that rises and then
// droops, narrowing to its tip; it faces up, since a fern is seen from
// above. The quads are double-sided (a frond that droops shows its
// underside), so a frond is 12 triangles and a fern of nine about 110.
// The origin is the middle of its foot on the ground; `size` is the length
// of a frond, so a fern is about 2 x size across and 0.6 x size tall.
// Nothing collides.

import { panel, mergeMeshes } from '../../src/bake/thin.js'
import { check, weighted } from './_plant.js'

export default {
  collision: false,

  build({ size = 1, fronds = 9, shade = false } = {}, rng) {
    check('fern', 'size', size, 0.2, 3)
    check('fern', 'fronds', fronds, 3, 20)
    const greens = shade
      ? [['fern.dark', 3], ['fern', 2], ['leaf.deep', 1]]
      : [['fern', 3], ['leaf.lime', 1], ['fern.dark', 1], ['leaf.light', 1]]
    const parts = []
    for (let f = 0; f < fronds; f++) {
      const a = (f / fronds) * 2 * Math.PI + rng.range(-0.25, 0.25)
      const dir = [Math.cos(a), Math.sin(a)]
      const side = [-dir[1], dir[0]]
      const len = size * rng.range(0.7, 1.1)
      const lift = rng.range(0.45, 0.75) * len
      const material = weighted(rng, greens)
      // Spine: out and up, then out and down. Width tapers to the tip.
      const spine = [0, 0.3, 0.65, 1].map((t) => ({
        r: 0.05 * size + t * len,
        y: t === 0 ? 0.02 : lift * Math.sin(Math.PI * (0.15 + 0.6 * t)),
        w: size * 0.16 * (t === 1 ? 0.02 : 1 - 0.55 * t),
      }))
      const at = ({ r, y }, s) => [dir[0] * r + side[0] * s, y, dir[1] * r + side[1] * s]
      for (let i = 0; i + 1 < spine.length; i++) {
        const p = spine[i]
        const q = spine[i + 1]
        parts.push(panel([at(p, -p.w), at(p, p.w), at(q, q.w), at(q, -q.w)], { material }))
      }
    }
    return { thin: mergeMeshes(parts) }
  },
}
