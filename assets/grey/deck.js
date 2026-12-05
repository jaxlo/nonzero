// Greybox: a catwalk deck of the blockout, 0.25 m thick, as a plain slab (or
// a ring, for the balcony round the Root). See assets/grey/_volume.js for
// the params.
//
// `cellSize: 0.125`: a deck is 0.25 m thick, and the grid needs two cells
// across anything it is to hold (design.md D7).

import { volume } from './_volume.js'

export default {
  cellSize: 0.125,
  build: (params) => volume({ material: 'metal.galvanised', ...params }),
}
