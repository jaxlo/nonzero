// A stack of timber pallets, sometimes with a load on top: dressing for the
// depot, the market's ends and the service lane. Not a blockout prop kind;
// its box is 1.25 x 1.0 to 1.5 x 1 m, front +Z.
//
// Each pallet is a 12.5 cm deck on three 12.5 cm bearers (two cells each on
// the 6.25 cm grid), so the gaps between bearers read as dark slots down the
// side of the stack. The pallets are shuffled a cell or two in x and z,
// which is how a real stack looks; nothing is turned, so the mesher keeps
// every face exact. The seed picks the count (4 to 6) and the load: sacks,
// a block of cement bags under a tarp, or nothing.
//
// It collides as one box from the ground to the top of the pallets: at 1 m
// and more it is a barrier, never a step.

import { box, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel } from '../../src/bake/thin.js'

const W = 1.25
const D = 1
const P = 0.25 // one pallet's height
const STEP = 0.0625

export default {
  cellSize: 0.0625,
  collisionCellSize: 0.25,

  build({ pallets } = {}, rng) {
    const n = pallets ?? 4 + Math.floor(rng.range(0, 3))
    if (!(Number.isInteger(n) && n >= 1 && n <= 8)) throw new Error(`props/pallet-stack: pallets must be a whole number from 1 to 8, got ${pallets}`)
    const wood = rng.pick(['wood.pale', 'wood', 'wood.weathered'])

    const parts = [translate([0, -0.25, 0], box([W - 0.25, 0.5, D - 0.25], 'wood.dark'))]
    for (let i = 0; i < n; i++) {
      const dx = STEP * Math.round(rng.range(-1.5, 1.5))
      const dz = STEP * Math.round(rng.range(-1.5, 1.5))
      const y = i * P
      const m = rng.next() < 0.2 ? rng.pick(['wood.weathered', 'wood.pale', 'wood']) : wood
      parts.push(translate([dx, y + P * 0.75, dz], box([W - 0.125, P / 2, D - 0.125], m)))
      for (const bx of [-0.5, 0, 0.5]) parts.push(translate([dx + bx, y + P / 4, dz], box([0.125, P / 2, D - 0.125], m)))
    }

    const top = n * P
    const load = rng.pick(['sacks', 'bags', 'none'])
    const thin = []
    if (load === 'sacks') {
      // Two rows of sacks, soft-cornered by being slightly narrower on top.
      for (const z of [-0.22, 0.22]) {
        for (const x of [-0.3, 0.3]) parts.push(translate([x, top + 0.125, z], box([0.5, 0.25, 0.375], rng.pick(['canvas', 'sand', 'canvas']))))
      }
    } else if (load === 'bags') {
      // A block of bags under a tarp, the tarp's skirt as thin panels.
      const cloth = rng.pick(['tarp.blue', 'tarp.green', 'tarp.orange'])
      parts.push(translate([0, top + 0.1875, 0], box([1, 0.375, 0.875], cloth)))
      const hx = 0.5 + 0.01
      const hz = 0.4375 + 0.01
      const y0 = top + 0.05
      const y1 = top + 0.3
      thin.push(panel([[-hx, y0, hz], [hx, y0, hz], [hx, y1, hz], [-hx, y1, hz]], { material: cloth, thickness: 0.02 }))
      thin.push(panel([[hx, y0, -hz], [-hx, y0, -hz], [-hx, y1, -hz], [hx, y1, -hz]], { material: cloth, thickness: 0.02 }))
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (top - 0.5) / 2, 0], box([W, top + 0.5, D])),
    }
  },
}
