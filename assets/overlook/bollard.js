// A bollard for the outer edge of the service lane
// (scenes/sump.blockout.js, zone S, 'bollard': 0.3 by 0.9 by 0.3 m).
//
//   { asset: 'overlook/bollard', at: [18.25, 0, -7.5], seed: 4 }
//
// A square steel post 0.25 m across and 0.9 m tall, black with an amber
// light band under a pale cap, standing in a cast footing. The band emits:
// by day it reads as the usual yellow-orange marker, and at night the
// bollards draw the loop of the lane as a dotted line of small sharp lights,
// which plain hazard paint could not (paint is lit like everything else and
// goes dark with the sun). 0.9 m is tall
// enough to read as a barrier rather than a step (docs/authoring.md,
// section 9). About one in five, chosen by the seed, has been clipped by a
// cart and leans a few degrees: the one rotated part, small enough on the
// 1/16 m grid that the mesher's bevels do not show. Every bollard collides
// as a straight post, so a leaning one does not catch the player oddly.

import { box, rotateX, rotateZ, translate, union } from '../../src/bake/sdf.js'

const FOUNDATION = 0.5
const HEIGHT = 0.9
const SIZE = 0.25

export default {
  cellSize: 0.0625,

  build({ body = 'metal.black', band = 'neon.amber', cap = 'concrete.pale' } = {}, rng) {
    let post = union(
      translate([0, (HEIGHT - 0.125 - FOUNDATION) / 2, 0], box([SIZE, HEIGHT - 0.125 + FOUNDATION, SIZE], body)),
      translate([0, HEIGHT - 0.25, 0], box([SIZE + 0.0625, 0.125, SIZE + 0.0625], band)),
      translate([0, HEIGHT - 0.0625, 0], box([SIZE + 0.0625, 0.125, SIZE + 0.0625], cap)),
    )
    if (rng.next() < 0.2) {
      // Knocked: lean it about its foot, toward a seeded side.
      const angle = (5 + rng.next() * 6) * Math.PI / 180 * (rng.next() < 0.5 ? -1 : 1)
      post = rng.next() < 0.5 ? rotateX(angle, post) : rotateZ(angle, post)
    }
    const footing = translate([0, -0.1875, 0], box([0.5, 0.5, 0.5], 'concrete.stained')) // its top 1/16 m above the floor
    const tree = union(footing, post)
    const collisionTree = translate([0, (HEIGHT - FOUNDATION) / 2, 0], box([0.3125, HEIGHT + FOUNDATION, 0.3125]))
    return { tree, collisionTree }
  },
}
