// A planter trough hung on the outside of the catwalk's railing (zone K),
// spilling vines down past the deck: the green that grows on the loop.
//
//   { asset: 'catwalk/planter', at: [31.5, 6, -12], yaw: -Math.PI / 2, seed: 3 }
//
// Placed like catwalk/mast: the origin is on the deck's open edge at the
// walking surface (place it at y = 6) and +Z points in over the deck, so the
// trough hangs on the outside (-Z), clear of the walkway and of the edge's
// collision wall. The trough runs `length` metres along X, its top 0.3 m
// above the deck, where the eye of a walker and of the camera both find it.
//
// Out of it: a mound of leaves with a few flowers in it, and `strands`
// vines hanging down the outside of the deck, each `hang` metres long give
// or take a fifth. Over a lane keep `hang` at 1.4 or less: the lowest leaf
// then stays above 4.5 m. All seeded by the placement's seed.
//
// Everything is thin geometry (src/bake/thin.js): leaves are panels 2 cm
// thick (a closed sliver, so neither side is a back face), vines are
// three-sided tubes. About 450 triangles with the defaults. Nothing collides: it hangs
// outside the railing, out of reach.

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const LEAVES = ['leaf.lime', 'leaf.sun', 'fern', 'leaf']
const FLOWERS = ['flower.pink', 'flower.orange', 'flower.yellow', 'flower.red']

export default {
  collision: false,

  build({ length = 2, hang = 1.4, strands = 5, trough = 'concrete.light' } = {}, rng) {
    if (!(length >= 0.5 && length <= 4)) throw new Error(`catwalk/planter: length must be 0.5 to 4 m, got ${length}`)
    if (!(hang >= 0.3 && hang <= 3)) throw new Error(`catwalk/planter: hang must be 0.3 to 3 m, got ${hang}`)
    if (!(Number.isInteger(strands) && strands >= 0 && strands <= 16)) throw new Error(`catwalk/planter: strands must be a whole number 0 to 16, got ${strands}`)
    const half = length / 2
    const z0 = -0.15 // the trough's inner face, just outside the railing
    const z1 = -0.6 // its outer face
    const zm = (z0 + z1) / 2
    const parts = [
      // The trough: a box hung from two hooks over the kick plate.
      panel([[-half, -0.35, zm], [half, -0.35, zm], [half, 0.3, zm], [-half, 0.3, zm]], { material: trough, thickness: z0 - z1 }),
      ...[-half + 0.2, half - 0.2].map((x) => tube([[x, 0.3, zm], [x, 0.4, z0 + 0.1], [x, 0.15, z0 + 0.12]], 0.02, { material: 'metal.dark', sides: 4 })),
    ]
    // A leaf: a diamond about a centre, tilted by `lean` out of the vertical,
    // turned by `turn` about Y.
    const leaf = ([x, y, z], size, turn, lean, material) => {
      const c = Math.cos(turn) * size
      const s = Math.sin(turn) * size
      const up = size * (1 - lean)
      const out = size * lean
      return panel([
        [x - c * 0.5, y, z - s * 0.5],
        [x + s * out, y - up * 0.6, z + c * out],
        [x + c * 0.5, y, z + s * 0.5],
        [x - s * out, y + up, z - c * out],
      ], { material, thickness: 0.02 })
    }
    // The mound: leaves standing up out of the soil, flowers among them.
    const mound = Math.round(length * 4)
    for (let i = 0; i < mound; i++) {
      const at = [rng.range(-half + 0.1, half - 0.1), 0.35 + rng.range(0, 0.15), rng.range(z1 + 0.08, z0 - 0.08)]
      parts.push(leaf(at, rng.range(0.35, 0.55), rng.range(0, Math.PI), rng.range(0.2, 0.6), rng.pick(LEAVES)))
    }
    for (let i = 0; i < Math.max(1, Math.round(length * 1.5)); i++) {
      const at = [rng.range(-half + 0.15, half - 0.15), 0.5 + rng.range(0, 0.15), rng.range(z1 + 0.1, z0 - 0.1)]
      parts.push(leaf(at, 0.2, rng.range(0, Math.PI), 0.7, rng.pick(FLOWERS)))
    }
    // The vines: from the trough's outer lip down the outside, drifting a
    // little, with a leaf every 0.35 m turned this way and that.
    for (let i = 0; i < strands; i++) {
      const x = -half + 0.15 + ((length - 0.3) * (i + rng.range(0.2, 0.8))) / strands
      const drop = hang * rng.range(0.8, 1)
      const drift = rng.range(-0.15, 0.15)
      const path = [0, 0.25, 0.5, 0.75, 1].map((t) => [x + drift * t, 0.2 - drop * t, z1 - 0.05 - 0.1 * Math.sin(t * Math.PI)])
      parts.push(tube(path, 0.025, { material: 'vine', sides: 3, closedEnds: false }))
      for (let d = 0.35; d < drop; d += 0.35) {
        const t = d / drop
        parts.push(leaf([x + drift * t, 0.2 - d, z1 - 0.08 - 0.1 * Math.sin(t * Math.PI)], 0.22, rng.range(0, Math.PI), 0.5, rng.pick(LEAVES)))
      }
    }
    return { thin: mergeMeshes(parts) }
  },
}
