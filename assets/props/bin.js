// A wheelie bin, with now and then a bag or two dumped beside it: plaza
// dressing the props fragment places near benches, stalls and doors. Not a
// blockout prop kind; its box is 0.75 x 1.05 x 0.75 m, front +Z (the side
// with the handle is the back, -Z, against a wall).
//
// A body of boxes on a 6.25 cm grid: the bin, a lid a cell proud of it all
// round, two wheels at the back (cylinders turned about Z) and the handle
// bar as a thin tube. The seed picks the colour, whether the lid is propped
// open on the rubbish (a thin tilted panel instead of the solid lid), and
// the bags: black plastic sacks (hexagonal prisms with a tied neck) beside
// the bin.
//
// It collides as the bin's own box, 1 m tall: too high to step on. The bags
// do not collide.

import { box, cylinder, rotateZ, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const W = 0.625
const H = 0.9375 // the body; the lid adds 0.125
const D = 0.625

export default {
  cellSize: 0.0625,
  collisionCellSize: 0.25,

  build(params, rng) {
    const colour = rng.pick(['plastic.green', 'plastic.black', 'plastic.blue', 'paint.grey', 'plastic.green', 'plastic.yellow'])
    const open = rng.next() < 0.3

    const body = translate([0, (H - 0.5) / 2 + 0.0625, 0], box([W, H + 0.5 - 0.125, D], colour))
    const wheel = (x) => translate([x, 0.125, -D / 2], rotateZ(Math.PI / 2, cylinder(0.125, 0.125, 'rubber')))
    const parts = [body, wheel(-0.25), wheel(0.25)]
    const thin = [tube([[-0.3, H + 0.05, -D / 2 - 0.06], [0.3, H + 0.05, -D / 2 - 0.06]], 0.02, { material: 'metal.dark', sides: 4 })]

    if (open) {
      // Rubbish heaped in the top, the lid propped up behind it.
      thin.push(tube([[0, H - 0.1, 0.05], [0, H + 0.2, 0.05]], 0.24, { material: 'plastic.black', sides: 6 }))
      thin.push(panel([[-W / 2 - 0.03, H + 0.06, -D / 2 - 0.03], [W / 2 + 0.03, H + 0.06, -D / 2 - 0.03], [W / 2 + 0.03, H + 0.5, -D / 2 + 0.25], [-W / 2 - 0.03, H + 0.5, -D / 2 + 0.25]].reverse(), { material: colour, thickness: 0.04 }))
    } else {
      parts.push(translate([0, H + 0.0625, 0], box([W + 0.125, 0.125, D + 0.125], colour)))
    }

    // Bags dumped on the ground beside it.
    const bags = Math.floor(rng.range(0, 3))
    for (let i = 0; i < bags; i++) {
      const r = rng.range(0.18, 0.26)
      const x = (i === 0 ? 1 : -1) * (W / 2 + r + 0.02)
      const z = rng.range(-0.1, 0.15)
      const bag = rng.pick(['plastic.black', 'plastic.black', 'plastic.blue', 'plastic.white'])
      thin.push(tube([[x, 0, z], [x, r * 1.6, z]], r, { material: bag, sides: 6 }))
      thin.push(tube([[x, r * 1.6, z], [x, r * 1.6 + 0.1, z]], 0.04, { material: bag, sides: 4 }))
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (H - 0.5 + 0.125) / 2, 0], box([W + 0.125, H + 0.5 + 0.125, D + 0.125])),
    }
  },
}
