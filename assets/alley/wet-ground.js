// Puddle-dark ground for the alley and the pocket yard: wet patches,
// moss along the edges, dead leaves and a drain, laid over whatever floor
// is already there (scenes/sump.blockout.js, zones A1 and P).
//
//   { asset: 'alley/wet-ground', at: [-0.25, 0, 33.5], params: { width: 3.5, depth: 11 }, seed: 2 }
//
// The patch is `width` (X) by `depth` (Z), centred on the origin, lying
// on y = 0. It adds no solid: the floor belongs to the zone that owns it
// (the greybox, or the service lane's author), so everything here is a
// flat sheet of thin geometry a few millimetres above y = 0, drawn and
// never collided with. Overlapping sheets are stacked 2 mm apart so they
// never fight for the same depth.
//
// Puddles are jittered quads with a diamond over each (an eight-cornered
// blot): a damp patch of `concrete.wet` with small pools of sky-coloured
// water (`glass`) in it; then dead
// leaves, a strip of wet moss at each long edge, and one drain grating in
// the middle of the run.

import { grating, mergeMeshes, panel, transformMesh } from '../../src/bake/thin.js'
import { groundPatch } from './_parts.js'

export default {
  collision: false,

  build({ width = 3.5, depth = 8, puddles = 5, drain = true } = {}, rng) {
    if (!(width >= 1 && depth >= 1 && puddles >= 0)) throw new Error('alley/wet-ground: width and depth must be at least 1 m, puddles 0 or more')
    const parts = []
    const hw = width / 2
    const hd = depth / 2
    let y = 0.01
    const lift = () => (y += 0.002)
    // A quad roughly w by d round (x, z), each corner nudged so no two
    // puddles look alike; the nudge is under a quarter of the size, which
    // keeps the quad convex. Counter-clockwise seen from above.
    const blob = (x, z, w, d, material) => {
      // Kept inside the patch: a corner lies at most 0.7 of the size from
      // the centre, so the centre stays that far from every edge.
      w = Math.min(w, width / 1.4)
      d = Math.min(d, depth / 1.4)
      x = Math.min(hw - 0.7 * w, Math.max(-hw + 0.7 * w, x))
      z = Math.min(hd - 0.7 * d, Math.max(-hd + 0.7 * d, z))
      const j = () => rng.range(-0.2, 0.2)
      const h = lift()
      parts.push(panel([
        [x - w / 2 + j() * w, h, z + d / 2 + j() * d],
        [x + w / 2 + j() * w, h, z + d / 2 + j() * d],
        [x + w / 2 + j() * w, h, z - d / 2 + j() * d],
        [x - w / 2 + j() * w, h, z - d / 2 + j() * d],
      ], { material, doubleSided: false }))
      // Big blobs get a diamond on top at the same height, so the outline
      // is an eight-cornered blot rather than a tile. Same material, same
      // plane: the two cannot fight.
      if (w > 0.3) {
        parts.push(panel([
          [x, h, z + 0.55 * d], [x + 0.55 * w, h, z], [x, h, z - 0.55 * d], [x - 0.55 * w, h, z],
        ], { material, doubleSided: false }))
      }
    }

    // Wet moss along both long edges (where the walls are).
    parts.push(groundPatch(-hw, -hd, -hw + 0.3, hd, lift(), 'moss.wet'))
    parts.push(groundPatch(hw - 0.3, -hd, hw, hd, lift(), 'moss.wet'))

    // Puddles: a damp patch of wet concrete a metre or two across, with two
    // or three small pools of standing water in it. Sizes are absolute, not
    // a share of the patch: a puddle is a puddle in a yard or an alley. The
    // pools are `glass` (the colour of glass catching the sky): standing
    // water is the sky seen in the ground, and the darkest ground colour
    // there read as a hole, not as water (it was tried; in the game every
    // pool was a black pit).
    for (let p = 0; p < puddles; p++) {
      const cx = rng.range(-hw * 0.5, hw * 0.5)
      const cz = rng.range(-hd * 0.8, hd * 0.8)
      blob(cx, cz, rng.range(1, 1.75), rng.range(1.25, 2.25), 'concrete.wet')
      const n = 2 + Math.floor(rng.next() * 2)
      for (let k = 0; k < n; k++) {
        blob(cx + rng.range(-0.3, 0.3), cz + rng.range(-0.5, 0.5), rng.range(0.35, 0.7), rng.range(0.45, 0.9), 'glass')
      }
    }

    // Dead leaves and litter, small and scattered.
    for (let i = 0; i < Math.round(width * depth * 0.6); i++) {
      const s = rng.range(0.08, 0.2)
      blob(rng.range(-hw, hw - s), rng.range(-hd, hd - s), s, s, rng.pick(['leaf.dead', 'leaf.dead', 'leaf.autumn', 'leaf.yellow', 'canvas']))
    }

    // A drain in the middle: a dark hole under a grating.
    if (drain) {
      const h = lift()
      parts.push(groundPatch(-0.3, -0.3, 0.3, 0.3, h, 'void'))
      parts.push(transformMesh(grating(0.6, 0.6, { material: 'metal.dark', spacing: 0.12, bar: 0.03 }), { translate: [0, h + 0.03, 0] }))
    }
    return { thin: mergeMeshes(parts) }
  },
}
