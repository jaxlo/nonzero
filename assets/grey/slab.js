// Greybox: a walkable floor of the blockout (the ground slabs, the trench
// floor, the sunken court and its ring steps, the landings) as a plain box
// or cylinder with holes cut through it. See assets/grey/_volume.js for the
// params.
//
// The default 0.25 m grid, finer than the blocks': the court's ring steps
// are 1 m treads and 0.25 m risers, and their round outlines would come out
// in coarse facets on half-metre cells.

import { volume } from './_volume.js'

export default {
  build: (params) => volume({ material: 'paving', ...params }),
}
