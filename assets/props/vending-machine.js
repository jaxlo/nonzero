// A drinks vending machine: the blockout's prop kind 'vending-machine',
// nominal box 1 x 1.9 x 0.8 m (propKinds in scenes/sump.blockout.js), front
// +Z. Three stand in the pocket yard's shrine and one at the north end of
// the market.
//
// The body is one box with two recesses cut into its front: the lit window
// of drinks and the pickup slot at the bottom. The window is the machine's
// light source, so its back is a glowing 'screen.white' and the drinks
// stand in front of it as rows of small thin boxes, which reads as a lit
// shelf from any distance and costs a few hundred triangles. A header strip
// glows in the brand colour; the button column is on the right (-X).
//
// The grid is 5 cm so the 10 cm recesses come out as two cells. Seeded: the
// body and header colours and which drink stands on which shelf.
//
// It collides as its nominal box.

import { box, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel } from '../../src/bake/thin.js'

const W = 1
const H = 1.9
const D = 0.8
const FRONT = D / 2

// The brand: body colour with a matching glowing header.
const BRANDS = [
  { body: 'paint.red', header: 'neon.white' },
  { body: 'paint.blue', header: 'neon.cyan' },
  { body: 'plastic.white', header: 'neon.red' },
  { body: 'paint.teal', header: 'neon.amber' },
  { body: 'paint.lime', header: 'neon.white' },
  { body: 'paint.pink', header: 'neon.violet' },
]
const DRINKS = ['plastic.red', 'plastic.yellow', 'plastic.blue', 'plastic.green', 'plastic.white', 'paint.orange', 'paint.purple', 'copper']

export default {
  cellSize: 0.05,
  collisionCellSize: 0.1,

  build(params, rng) {
    const brand = rng.pick(BRANDS)

    // The body stands on a dark plinth, set in 5 cm, that reaches down
    // into the foundation.
    const body = translate([0, (H + 0.1) / 2, 0], box([W, H - 0.1, D], brand.body))
    const plinth = translate([0, -0.2, 0], box([W - 0.1, 0.6, D - 0.1], 'metal.black'))
    // The window: x -0.15..0.4 is left for it, the button column is -0.45..-0.2.
    const windowBox = translate([0.1, 1.15, FRONT], box([0.7, 1.1, 0.2]))
    const slot = translate([0.1, 0.3, FRONT], box([0.6, 0.2, 0.2]))
    const coin = translate([-0.33, 1.2, FRONT], box([0.1, 0.2, 0.1], 'metal.light'))
    const tree = union(subtract(body, windowBox, slot), plinth, coin)

    const z = FRONT - 0.1 // the back of the recesses
    const thin = [
      // The glowing back of the window and the dark back of the slot.
      panel([[-0.25, 0.6, z + 0.002], [0.45, 0.6, z + 0.002], [0.45, 1.7, z + 0.002], [-0.25, 1.7, z + 0.002]], { material: 'screen.white', doubleSided: false }),
      panel([[-0.2, 0.2, z + 0.002], [0.4, 0.2, z + 0.002], [0.4, 0.4, z + 0.002], [-0.2, 0.4, z + 0.002]], { material: 'void', doubleSided: false }),
      // The header strip across the top of the front.
      panel([[-0.45, 1.75, FRONT + 0.005], [0.45, 1.75, FRONT + 0.005], [0.45, 1.85, FRONT + 0.005], [-0.45, 1.85, FRONT + 0.005]], { material: brand.header, doubleSided: false }),
      // Buttons: a column of small lit squares and one red indicator.
      ...[0, 1, 2, 3].map((i) => {
        const y = 0.85 + i * 0.07
        return panel([[-0.36, y, FRONT + 0.005], [-0.3, y, FRONT + 0.005], [-0.3, y + 0.04, FRONT + 0.005], [-0.36, y + 0.04, FRONT + 0.005]], { material: i === 3 ? 'led.red' : 'led.green', doubleSided: false })
      }),
    ]
    // A pale stripe down each side, so the machine reads side-on too.
    for (const side of [-1, 1]) {
      const x = side * (W / 2 + 0.005)
      const corners = [[x, 0.2, 0.1], [x, 0.2, 0.3], [x, 1.85, 0.3], [x, 1.85, 0.1]]
      thin.push(panel(side < 0 ? corners : corners.reverse(), { material: brand.body === 'plastic.white' ? 'paint.red' : 'plastic.white', doubleSided: false }))
    }
    // Four shelves of drinks, six to a shelf, each a small upright box.
    for (let shelf = 0; shelf < 4; shelf++) {
      const y = 0.65 + shelf * 0.27
      thin.push(panel([[-0.25, y, z + 0.004], [0.45, y, z + 0.004], [0.45, y, z + 0.08], [-0.25, y, z + 0.08]], { material: 'metal.light', doubleSided: false }))
      const colour = rng.pick(DRINKS)
      for (let i = 0; i < 6; i++) {
        const x = -0.2 + i * 0.11
        const c = rng.next() < 0.75 ? colour : rng.pick(DRINKS)
        thin.push(panel([[x, y + 0.001, z + 0.05], [x + 0.06, y + 0.001, z + 0.05], [x + 0.06, y + 0.18, z + 0.05], [x, y + 0.18, z + 0.05]], { material: c, thickness: 0.05 }))
      }
    }

    return {
      tree,
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (H - 0.5) / 2, 0], box([W, H + 0.5, D])),
    }
  },
}
