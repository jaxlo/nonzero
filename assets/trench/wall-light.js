// A caged wall lamp for the trench: about every 8 m, 2 m above the floor
// (scenes/sump.blockout.js, zone T, 'wall-light'). docs/authoring.md uses it
// as its first worked example.
//
// The lamp hangs on the plane z = 0 (the wall) and faces +Z; the origin is
// the middle of its back plate. It is small, so it asks for a 5 cm grid and
// keeps every solid part at least two cells (10 cm) thick. Nobody can reach
// it, so nothing collides.

import { box, sphere, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, tube } from '../../src/bake/thin.js'

export default {
  cellSize: 0.05,
  collision: false,

  build({ glow = 'lamp.sodium' } = {}) {
    const plate = translate([0, 0, 0.05], box([0.3, 0.3, 0.1], 'metal.dark'))
    const hood = translate([0, 0.125, 0.15], box([0.25, 0.1, 0.2], 'metal.dark'))
    const bulb = translate([0, -0.01, 0.17], sphere(0.07, glow))
    // The cage: four bent wires from the plate round the bulb, far too thin
    // for any grid, so they are tubes (thin geometry, drawn as written).
    const wires = [-0.08, 0.08].flatMap((x) => [-0.08, 0.06].map((y) =>
      tube([[x, y, 0.1], [x, y, 0.24], [x * 0.4, y * 0.4, 0.26]], 0.008, { material: 'metal', sides: 4 })))
    return { tree: union(plate, hood, bulb), thin: mergeMeshes(wires) }
  },
}
