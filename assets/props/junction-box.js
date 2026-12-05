// A street utility cabinet (power, telecoms, the plaza's pumps): dressing
// the props fragment stands against walls at ground level. Not a blockout
// prop kind; its box is 0.75 x 1.5 x 0.5 m, front +Z, back against a wall
// in the plane z = -0.25.
//
// A steel box on a concrete plinth, with a sloping rain hood (a thin panel)
// and two doors drawn as seams. Thin geometry for the small things: vents,
// a hazard sticker, a status light, a sprayed tag, and conduits that leave
// the top and climb the wall behind it, since a box like this feeds
// something. Seeded: the steel colour, the tag and the conduits' height.
//
// It collides as its box.

import { box, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const W = 0.75
const H = 1.5
const D = 0.5
const PLINTH = 0.2

// An upright quad facing +Z at depth z.
const front = (x0, y0, x1, y1, z, material) =>
  panel([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], { material, doubleSided: false })

export default {
  cellSize: 0.1,
  collisionCellSize: 0.25,

  build(params, rng) {
    const steel = rng.pick(['metal.blue', 'paint.grey', 'steel.painted', 'metal.galvanised', 'paint.cream'])

    const plinth = translate([0, (PLINTH - 0.5) / 2, 0], box([W, PLINTH + 0.5, D], 'concrete.dark'))
    const cabinet = translate([0, (PLINTH + H) / 2, -0.05], box([W - 0.1, H - PLINTH, D - 0.1], steel))
    const thin = []

    const z = D / 2 - 0.1 + 0.004
    // Door seams: down the middle and round the edge.
    thin.push(front(-0.01, PLINTH + 0.05, 0.01, H - 0.05, z, 'metal.black'))
    thin.push(front(-0.3, PLINTH + 0.05, 0.3, PLINTH + 0.07, z, 'metal.black'))
    // Vents at the foot of each door, a sticker and a status light.
    for (const x of [-0.17, 0.17]) for (let i = 0; i < 4; i++) thin.push(front(x - 0.1, PLINTH + 0.15 + i * 0.05, x + 0.1, PLINTH + 0.17 + i * 0.05, z, 'metal.black'))
    thin.push(front(0.1, 1.05, 0.26, 1.19, z, 'hazard.yellow'))
    thin.push(front(-0.2, 1.2, -0.16, 1.24, z, rng.pick(['led.green', 'led.red'])))
    if (rng.next() < 0.6) {
      const tx = rng.range(-0.32, -0.05)
      thin.push(front(tx, 0.6, tx + 0.25, rng.range(0.85, 1.0), z + 0.002, rng.pick(['paint.pink', 'paint.lime', 'paint.white', 'paint.orange'])))
    }
    // A rain hood sloping down to the front.
    thin.push(panel([[-W / 2, H + 0.08, -D / 2], [-W / 2, H, D / 2 - 0.05], [W / 2, H, D / 2 - 0.05], [W / 2, H + 0.08, -D / 2]], { material: 'metal.dark', thickness: 0.03 }))
    // Conduits out of the back of the top, up the wall.
    const rise = rng.range(1.2, 3.0)
    for (const x of [-0.2, 0, 0.2]) {
      thin.push(tube([[x, H - 0.1, -D / 2 + 0.15], [x, H + 0.15, -D / 2 + 0.15], [x, H + 0.25, -D / 2 + 0.05], [x, H + rise, -D / 2 + 0.05]], 0.03, { material: rng.pick(['metal', 'plastic.black', 'metal.galvanised']), sides: 5 }))
    }

    return {
      tree: union(plinth, cabinet),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (H - 0.5) / 2, 0], box([W, H + 0.5, D])),
    }
  },
}
