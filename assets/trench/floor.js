// The trench floor: the channel's concrete bed with a shallow drain down the
// middle (scenes/sump.blockout.js, zone T, 'trench-channel', which stands in
// for the greybox volume 'trench-floor').
//
//   { asset: 'trench/floor', at: [-5, -3, 21], params: { length: 64, width: 6 } }
//
// The origin is the middle of the floor's top face; the floor runs along X
// and is 1 m thick, as the greybox volume is, so it fills the gap between
// the ground slabs down to their underside.
//
// What it is made of:
//   - the bed, cast in bays `bay` metres long that alternate between wet and
//     stained concrete: the joints between pours are the only marks a floor
//     like this has, and flat colour per face shows them for free;
//   - a drain 0.75 m wide and 0.25 m deep down the middle, its bottom in wet
//     mud, cut out of the bed (three cells of the 0.25 m grid, so it keeps
//     square edges);
//   - a grating over the drain every few bays (thin geometry), so the drain
//     reads as a drain and not as a crack;
//   - seeded puddles: flat dark quads 2 cm above the bed.
//
// The player collides with a plain flat box (`collisionTree`), not with the
// drain: a 0.25 m slot down the middle of a through-route is something to
// look at, not something to trip in.

import { box, subtract, translate, union } from '../../src/bake/sdf.js'
import { grating, mergeMeshes, transformMesh } from '../../src/bake/thin.js'
import { decal } from './_decal.js'

const THICK = 1 // the greybox floor's thickness
const DRAIN_WIDTH = 0.75
const DRAIN_DEPTH = 0.25

export default {
  cellSize: 0.25,
  collisionCellSize: 0.5,

  build({ length = 64, width = 6, bay = 4, grateEvery = 3, puddles = 8 } = {}, rng) {
    if (!(length >= 2 * bay && width >= 2 && bay >= 1)) throw new Error('trench/floor: needs length of two bays or more, width of 2 m or more and bay of 1 m or more')
    const bays = Math.round(length / bay)
    const step = length / bays
    const slabs = []
    for (let i = 0; i < bays; i++) {
      const x = -length / 2 + step * (i + 0.5)
      slabs.push(translate([x, -THICK / 2, 0], box([step, THICK, width], i % 2 ? 'concrete.stained' : 'concrete.wet')))
    }
    // The cutter is deeper than the drain; the mud fills it back up to the
    // drain's bottom, so that face is unambiguously the mud's.
    const cutter = translate([0, 0, 0], box([length + 1, 2 * DRAIN_DEPTH + 0.5, DRAIN_WIDTH]))
    const mud = translate([0, -THICK / 2 - DRAIN_DEPTH / 2, 0], box([length, THICK - DRAIN_DEPTH, DRAIN_WIDTH], 'soil.wet'))
    const tree = union(subtract(union(...slabs), cutter), mud)

    const thin = []
    for (let i = 1; i < bays; i += grateEvery) {
      const x = -length / 2 + step * i
      thin.push(transformMesh(grating(2, DRAIN_WIDTH + 0.25, { material: 'rust.dark', spacing: 0.25, bar: 0.0625 }), { translate: [x, 0, 0] }))
    }
    // Puddles: a skewed quad each, kept clear of the drain and the walls.
    for (let i = 0; i < puddles; i++) {
      const x = rng.range(-length / 2 + 2, length / 2 - 2)
      const side = rng.next() < 0.5 ? -1 : 1
      const z = side * rng.range(DRAIN_WIDTH / 2 + 0.6, width / 2 - 1.2)
      const a = rng.range(0.6, 1.6)
      const b = rng.range(0.3, 0.6)
      const y = 0.02
      thin.push(decal([[x - a, y, z + rng.range(-0.1, 0.1)], [x, y, z + b], [x + a * rng.range(0.6, 1), y, z], [x, y, z - b]], [0, 1, 0], 'asphalt.wet'))
    }

    return {
      tree,
      thin: mergeMeshes(thin),
      collisionTree: translate([0, -THICK / 2, 0], box([length, THICK, width])),
    }
  },
}
