// A bench for the roof garden (zone G): pale timber slats on two concrete
// blocks, with a back, for sitting and looking down over the plaza.
//
//   { asset: 'garden/bench', at: [x, 9, z], yaw }
//
// Origin: the middle of the footprint, on the roof. You sit facing +Z, so
// turn the bench with yaw toward the view. A bench is meant to stop a
// player (the seat is in the 0.35 to 0.7 m band on purpose: nobody steps
// onto it by accident, they walk round it); it collides as one plain box
// up to the seat, and the back as a slab.

import { box, translate, union } from '../../src/bake/sdf.js'

const SEAT = 0.5 // the seat's height
const DEPTH = 0.625

export default {
  cellSize: 0.0625,
  collisionCellSize: 0.125,

  build({ length = 1.75, wood = 'wood.pale', base = 'concrete.pale' } = {}) {
    if (!(length >= 1 && Number.isInteger(length * 8))) throw new Error(`garden/bench: length must be a multiple of 0.125 m, at least 1, got ${length}`)
    const parts = []
    // Two blocks from the foundation to just under the seat.
    for (const sx of [-1, 1]) parts.push(translate([sx * (length / 2 - 0.25), (SEAT - 0.125 - 0.5) / 2, 0], box([0.25, SEAT - 0.125 + 0.5, DEPTH - 0.125], base)))
    // Seat slats along X, with a gap between them.
    for (let i = 0; i < 4; i++) parts.push(translate([0, SEAT - 0.0625, -DEPTH / 2 + 0.0625 + i * 0.1875], box([length, 0.125, 0.125], wood)))
    // The back: two uprights behind the seat and two slats on them.
    for (const sx of [-1, 1]) parts.push(translate([sx * (length / 2 - 0.25), SEAT + 0.25, -DEPTH / 2], box([0.125, 0.75, 0.125], 'metal.dark')))
    for (const y of [SEAT + 0.3125, SEAT + 0.5625]) parts.push(translate([0, y, -DEPTH / 2 - 0.125], box([length, 0.125, 0.125], wood)))
    return {
      tree: union(...parts),
      collisionTree: union(
        translate([0, (SEAT - 0.5) / 2, 0], box([length, SEAT + 0.5, DEPTH])),
        translate([0, SEAT + 0.375, -DEPTH / 2 - 0.0625], box([length, 0.75, 0.25])),
      ),
    }
  },
}
