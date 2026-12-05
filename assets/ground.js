// A flat slab of ground: the floor a scene stands on.
//
// Its TOP is at y = 0, where every other asset expects the ground to be, and
// it is centred on the origin.
//
// Things worth copying:
//
// - `cellSize: 1`. A slab has no detail, and until flat areas are merged by
//   the mesher every cell of its top and bottom costs two triangles: 51 000
//   at the default 0.25 m for a 40 m square, 6 700 at 1 m. The price of a
//   coarse grid is rounding: the rim of the slab is rounded off by about
//   half a metre. Nobody stands there.
// - It is 2 m thick, two cells. A thinner slab would break up (design.md D7).
//
// Other assets that stand on the ground are built to reach 0.5 m BELOW y = 0
// (see ramp.js), which is inside this slab: keep it at least that thick.

import { box, translate } from '../src/bake/sdf.js'

export default {
  cellSize: 1,

  build({ size = 40, thickness = 2 } = {}) {
    return translate([0, -thickness / 2, 0], box([size, thickness, size], 'asphalt.worn'))
  },
}
