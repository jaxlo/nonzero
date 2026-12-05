// A free-standing wall with a doorway: the demo of an OPENING to walk through.
//
// The wall runs along X, centred on the origin, with the doorway in its
// middle. It is cut the way the kiosk's door is (kiosk.js): the cutter is
// deeper than the wall and starts below the ground, so no skin survives.
//
// Sizes follow the project's references: a door is 2.4 m high and the
// player is 1 m wide, so a 2 m opening leaves room to miss the middle.
// The wall is 0.5 m thick, two grid cells; a thinner one needs a smaller
// `cellSize` or it breaks up (design.md D7). Like the ramp it reaches 0.5 m
// below the ground, so it meets the ground in a clean line.

import { box, subtract, translate } from '../src/bake/sdf.js'

const FOUNDATION = 0.5 // metres below the ground
const THICKNESS = 0.5

export default {
  build({ length = 10, height = 3.5, doorWidth = 2, doorHeight = 2.4 } = {}) {
    const wall = translate([0, (height - FOUNDATION) / 2, 0], box([length, height + FOUNDATION, THICKNESS], 'brick'))
    // From 1 m below the ground to the top of the door.
    const door = translate([0, (doorHeight - 1) / 2, 0], box([doorWidth, doorHeight + 1, THICKNESS * 3]))
    return subtract(wall, door)
  },
}
