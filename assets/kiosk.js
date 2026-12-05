// A small concrete kiosk: the demo of ARCHITECTURE by cutting.
//
// Buildings are written the way they are built in reverse: start from a
// solid block and subtract the hollow, the door and the windows. Because the
// result is still one signed distance field, the walls come out with real
// thickness and the openings with real reveals, and nothing can be left
// inside-out or unsealed.
//
// Dimensions follow the project's reference sizes: the player is 2 m tall,
// a door is 2.4 m high. The front (the door) faces +Z.
//
// Things worth copying:
//
// - Walls are 0.5 m thick, two grid cells at the default 0.25 m. Thinner
//   walls start to break up (design.md D7), and sdf.js `thinFeatures` cannot
//   warn about a thin wall that is left between two cuts.
// - Cutters are made deeper than the wall they pierce and start below the
//   ground, so no paper-thin skin of wall survives at the edge of a cut.
// - mirror() cuts matching windows on both sides from one description, and
//   repeat() makes the row of vents at the back from one box.
// - A subtraction keeps the material of what is being cut, so the reveals
//   are concrete like the walls.
// - No two parallel faces are closer together than one cell. Two creases
//   inside one grid cell share a single vertex and come out as one bevel
//   between them. That is why the front windows are 1 m wide: at 1.25 m they
//   left a 12.5 cm jamb beside the corner of the room, and it baked as a
//   slant.
//
// Corners and edges come out sharp and every flat face as a few triangles
// (264 for the whole kiosk): the mesher keeps creases and merges flat areas
// (src/bake/mesher.js). A shape that should look soft instead says so, see
// assets/boulder.js.

import { box, mirror, repeat, subtract, translate, union } from '../src/bake/sdf.js'

export default {
  build({ width = 6, depth = 5 } = {}) {
    const wall = 0.5
    const height = 4 // 3 m of room, a 0.5 m roof slab and a 0.5 m parapet

    const block = translate([0, height / 2, 0], box([width, height, depth], 'concrete'))
    const plinth = translate([0, 0.25, 0], box([width + 0.5, 0.5, depth + 0.5], 'concrete.dark'))
    const awning = translate([0, 2.9, depth / 2 + 0.25], box([2.5, 0.5, 1], 'paint.teal'))

    // The room: from below the ground (so there is no floor slab, the world's
    // ground is the floor) up to the underside of the roof at 3 m.
    const room = translate([0, 1, 0], box([width - wall * 2, 4, depth - wall * 2]))
    // The roof well turns the top 0.5 m of the block into a parapet.
    const roofWell = translate([0, height, 0], box([width - wall * 2, 1, depth - wall * 2]))

    const front = depth / 2 - wall / 2 // z of the middle of the front wall
    const door = translate([0, 0.7, front], box([1.25, 3.4, 1.5])) // top edge at 2.4 m
    const frontWindows = mirror('x', translate([1.75, 1.75, front], box([1, 1.25, 1.5])))
    const sideWindows = mirror('x', translate([width / 2 - wall / 2, 1.75, 0], box([1.5, 1.25, 1.5])))
    const vents = translate([-1.5, 2.5, -front], repeat('x', 1.5, 3, box([0.75, 0.75, 1.5])))

    return subtract(union(block, plinth, awning), room, roofWell, door, frontWindows, sideWindows, vents)
  },
}
