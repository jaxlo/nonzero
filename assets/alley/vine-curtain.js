// A curtain of vines hanging down a wall (scenes/sump.blockout.js, zone
// A1, 'vine-curtain'): the green that pushes into the alley from above.
//
//   { asset: 'alley/vine-curtain', at: [2, 4.5, 33], yaw: -90 * DEG, params: { width: 6, height: 12 } }
//
// The wall is the plane z = 0 and the vines hang in front of it, toward +Z.
// The origin is on the wall at the middle of the curtain's LOWEST reach:
// nothing goes below y = 0 and the curtain grows `height` metres up from
// there. So a placement's y is where the longest strand stops, which is
// what the level rules care about: over the alley's lane that is 4.5 m,
// and only in the 0.5 m strip beside the lane may vines come lower.
//
// Built from thin geometry (src/bake/thin.js), seeded:
//
// - a dense mat along the top, where the plant comes over the wall, in the
//   sunlit greens;
// - strands of seeded length hanging from it, each a thin wavering tube,
//   in the darker vine greens;
// - leaves along every strand: flat diamonds facing out from the wall at a
//   seeded size and tilt, thinning out toward the tips.
//
// Leaves are single-sided (they face +Z, away from the wall) to keep the
// triangle count down; seen from the wall's side they are not drawn, and
// nobody stands there. Nothing collides.

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const LEAF_GREENS = ['vine', 'vine', 'vine.dark', 'leaf', 'fern', 'leaf.dark', 'leaf.lime']
const MAT_GREENS = ['leaf.sun', 'moss.bright', 'leaf.light', 'vine', 'leaf.lime']

export default {
  collision: false,

  build({ width = 6, height = 12, density = 2.5 } = {}, rng) {
    if (!(width >= 1 && height >= 1 && density > 0)) throw new Error('alley/vine-curtain: width and height must be at least 1 m and density above 0')
    const parts = []
    const leaf = (x, y, z, size, material) => {
      const w = size * rng.range(0.6, 1)
      const h = size * rng.range(0.7, 1.1)
      const lean = rng.range(-0.15, 0.15) // the leaf's top tips sideways
      const out = rng.range(0, 0.12) // and away from the wall
      y = Math.max(y, h / 2) // nothing below the curtain's reach
      parts.push(panel([[x, y - h / 2, z], [x + w / 2, y, z + out / 2], [x + lean, y + h / 2, z + out], [x - w / 2, y, z + out / 2]], { material, doubleSided: false }))
    }

    // The mat along the top: a band 1.5 m deep of big overlapping leaves.
    for (let i = 0; i < width * 6; i++) {
      leaf(rng.range(-width / 2, width / 2), height - rng.range(0, 1.5), rng.range(0.05, 0.25), rng.range(0.5, 0.8), rng.pick(MAT_GREENS))
    }

    // The strands.
    const strands = Math.max(2, Math.round(width * density))
    for (let s = 0; s < strands; s++) {
      const x0 = -width / 2 + ((s + rng.range(0.1, 0.9)) * width) / strands
      // At least one strand reaches the bottom, so the curtain's reach is exact.
      const length = s === 0 ? height : height * rng.range(0.35, 1)
      const path = []
      let x = x0
      for (let y = height; y > height - length - 1e-9; y -= 0.75) {
        path.push([x, Math.max(0.05, y), rng.range(0.06, 0.2)])
        x += rng.range(-0.12, 0.12)
      }
      if (path.length < 2) continue
      parts.push(tube(path, 0.04, { material: rng.pick(['vine.dark', 'vine', 'bark.dark']), sides: 4 }))
      // Leaves along it, smaller and fewer toward the tip.
      for (let k = 1; k < path.length; k++) {
        const t = k / path.length
        if (rng.next() < t * 0.5) continue
        const [px, py, pz] = path[k]
        for (const side of [-1, 1]) leaf(px + side * rng.range(0.05, 0.2), py - rng.range(0, 0.35), pz + 0.02, 0.6 * (1 - 0.5 * t), rng.pick(LEAF_GREENS))
      }
    }
    return { thin: mergeMeshes(parts) }
  },
}
