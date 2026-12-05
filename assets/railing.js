// A straight run of railing: the demo of THIN geometry with its own collision.
//
// A railing's bars are 6 cm thick. No sampling grid that a building could
// afford holds that (design.md D7), so this asset has no SDF tree to draw at
// all: build() returns `thin`, triangles written directly by
// src/bake/thin.js (design.md A3). The lamp post's stay wire shows what
// happens to the same shape when it is left to the grid.
//
// Thin geometry is drawn and never collided with. A railing that does not
// stop anyone is no railing, so the asset also returns a `collisionTree`: a
// plain low wall where the bars are, which is what the player bumps into.
// It is 0.25 m thick and meshed on its own grid of 0.125 m cells
// (`collisionCellSize`), two cells again.
//
// The run lies along X, centred on the origin, standing on y = 0. Place it
// with `at` on the floor it stands on, and turn it with `yaw`.

import { box, translate } from '../src/bake/sdf.js'
import { railing } from '../src/bake/thin.js'

export default {
  collisionCellSize: 0.125,

  build({ length = 6, height = 1.1 } = {}) {
    const run = [[-length / 2, 0, 0], [length / 2, 0, 0]]
    return {
      thin: railing(run, { material: 'paint.yellow', height }),
      collisionTree: translate([0, height / 2, 0], box([length, height, 0.25])),
    }
  },
}
