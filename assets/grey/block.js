// Greybox: a solid volume of the blockout (a building, a wall, a structure)
// as a plain box or cylinder. src/bake/greybox.js places one per volume with
// the volume's size as params; see assets/grey/_volume.js for the params.
//
// `cellSize: 0.5`: these are the largest volumes of the plaza (B1 is 38 m by
// 40 m by 20 m) and have no detail to lose. A box's faces come out exact on
// any grid; only a cylinder's outline turns into half-metre facets.

import { volume } from './_volume.js'

export default {
  cellSize: 0.5,
  build: (params) => volume(params),
}
