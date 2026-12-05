// A bench on the overlook promenade, for looking at the fog
// (scenes/sump.blockout.js, zone O: "a few benches").
//
//   { asset: 'overlook/bench', at: [-25, 0, -20.25], yaw: Math.PI }
//
// Two pale concrete end blocks carry a seat and a back of weathered timber
// slats. The origin is the middle of its footprint on the ground and the
// sitter faces +Z, so a bench that looks south over the railing is placed
// with yaw pi. 2 m wide, 0.75 m deep, the seat at 0.45 m and the back to
// about 0.95 m.
//
// The slats and their gaps are 0.125 m, two cells of the 1/16 m grid this
// small asset asks for, so the gaps survive the bake (docs/authoring.md,
// section 8). The seat is 0.45 m high, inside the 0.35 to 0.7 m band that
// stops a player: that is meant here (nobody walks over a bench), and it
// collides as one plain box to the top of the back.

import { box, repeat, translate, union } from '../../src/bake/sdf.js'

const FOUNDATION = 0.5
const WIDTH = 2
const DEPTH = 0.75
const SEAT = 0.45 // top of the seat slats
const BACK = 0.95 // top of the back

export default {
  cellSize: 0.0625,

  build({ wood = 'wood.weathered', stone = 'concrete.pale' } = {}) {
    // An end block: a pier under the seat, and a post at the back that
    // rises to carry the back slats.
    const end = (x) => union(
      translate([x, (SEAT - 0.125 - FOUNDATION) / 2, 0], box([0.25, SEAT - 0.125 + FOUNDATION, DEPTH - 0.25], stone)),
      translate([x, (BACK - FOUNDATION) / 2, -DEPTH / 2 + 0.125], box([0.25, BACK + FOUNDATION, 0.25], stone)),
    )
    // Seat: three slats along X, 0.25 m apart (a 0.125 m gap between).
    const seat = translate([0, SEAT - 0.0625, -0.1875], repeat('z', 0.25, 3, box([WIDTH, 0.125, 0.125], wood)))
    // Back: two slats in front of the back posts.
    const back = translate([0, 0.6875, -0.0625], repeat('y', 0.25, 2, box([WIDTH, 0.125, 0.125], wood)))
    const tree = union(end(-WIDTH / 2 + 0.25), end(WIDTH / 2 - 0.25), seat, back)
    const collisionTree = translate([0, (BACK - FOUNDATION) / 2, 0], box([WIDTH, BACK + FOUNDATION, DEPTH]))
    return { tree, collisionTree }
  },
}
