// The broken telescope: a coin-operated viewer on a post at the railing,
// its head drooped forward on a seized pivot so it stares at the floor
// instead of the skyline (scenes/sump.blockout.js, zone O).
//
//   { asset: 'overlook/telescope', at: [-5, 0, -20.75], yaw: Math.PI }
//
// The origin is the middle of the base on the ground, and the viewer looks
// along +Z (place it with yaw pi to face south over the railing). It is a
// small thing that has to read from 8 m behind a 2 m figure, so the head is
// oversized as these always are: a 0.8 m body on a 1.25 m post, painted teal
// with rust coming through, one eyepiece left of two, and a coin box whose
// amber display still glows (the one emitter, so it is a spark at night).
//
// It asks for a 1/16 m grid and keeps every part two cells thick. The head is
// turned with rotateX, the one rotated part, and small enough that the
// mesher's bevel on its edges does not show. It collides as its post.

import { box, cylinder, rotateX, translate, union } from '../../src/bake/sdf.js'

const FOUNDATION = 0.5
const PIVOT = 1.375 // height of the head's pivot
const DROOP = 35 * Math.PI / 180 // how far the head has fallen forward

export default {
  cellSize: 0.0625,

  build({ paint = 'paint.teal' } = {}) {
    const base = translate([0, (0.125 - FOUNDATION) / 2, 0], box([0.625, 0.125 + FOUNDATION, 0.625], 'concrete.light'))
    const post = translate([0, 0.125 + (PIVOT - 0.25) / 2, 0], cylinder(0.09, PIVOT - 0.25, 'metal.dark'))
    // The yoke: a fork whose two cheeks hold the head's pivot.
    const yoke = union(
      translate([0, PIVOT - 0.1875, 0], box([0.625, 0.125, 0.25], paint)),
      translate([-0.25, PIVOT, 0], box([0.125, 0.375, 0.25], paint)),
      translate([0.25, PIVOT, 0], box([0.125, 0.375, 0.25], paint)),
    )
    // The head, built level about its pivot and then turned nose-down:
    // body, hood over the front lenses, a rust patch, one eyepiece.
    const head = rotateX(DROOP, union(
      translate([0, 0, 0.0625], box([0.375, 0.375, 0.75], paint)),
      translate([0, 0.0625, 0.4375], box([0.375, 0.25, 0.125], 'metal.black')),
      translate([0, 0.1875, 0.125], box([0.25, 0.0625 * 2, 0.375], 'rust.light')),
      translate([0.09, 0.0625, -0.375], box([0.125, 0.125, 0.125], 'rubber')),
    ))
    // The coin box on the post, facing the viewer's side (-Z), with its
    // little amber display.
    const coin = union(
      translate([0, 0.95, -0.125], box([0.25, 0.3125, 0.125], 'metal.blue')),
      translate([0, 1.0, -0.1875], box([0.125, 0.0625 * 2, 0.0625 * 2], 'screen.amber')),
    )
    const tree = union(base, post, yoke, translate([0, PIVOT, 0], head), coin)
    const collisionTree = translate([0, (PIVOT - FOUNDATION) / 2, 0], box([0.375, PIVOT + FOUNDATION, 0.375]))
    return { tree, collisionTree }
  },
}
