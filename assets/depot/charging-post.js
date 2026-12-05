// A charging post for the depot's golf carts (scenes/sump.blockout.js, zone
// D: "one beside each golf cart, against the shed", 0.4 x 1.5 x 0.4 m).
//
// A pale plastic pillar on a concrete plinth with a dark cap, a small green
// screen and a status light: at night the depot's bays should be picked out
// by a row of these small sharp lights, so the light is the point of the
// asset. The status strip is neon (it emits), the screen is a softer
// screen.* colour, and the plinth and cap give the pale body a top and a
// bottom to read against.
//
// Frame: origin at the middle of the footprint on the ground, the screen
// facing +Z. The plinth reaches 0.5 m below the ground (the foundation). On
// a 5 cm grid everything solid is at least two cells; the screen, the light,
// the plug holster and the coiled cable are thin geometry.
//
// Params: `status` is 'charging' (green light, the default), 'free' (cyan)
// or 'fault' (red). Collides as one box the size of the footprint.

import { box, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const LIGHT = { charging: 'neon.green', free: 'neon.cyan', fault: 'neon.red' }

export default {
  cellSize: 0.05,
  collisionCellSize: 0.1, // the post is 0.4 m across: at least two cells

  build({ status = 'charging' } = {}) {
    const glow = LIGHT[status]
    if (!glow) throw new Error(`depot/charging-post: status is 'charging', 'free' or 'fault', not '${status}'`)
    const plinth = translate([0, -0.175, 0], box([0.4, 0.65, 0.4], 'concrete.light')) // -0.5 to 0.15
    const body = translate([0, 0.775, -0.025], box([0.3, 1.25, 0.25], 'plastic.white')) // 0.15 to 1.4
    const cap = translate([0, 1.45, 0], box([0.4, 0.1, 0.35], 'metal.dark'))
    // A dark recess round the screen: a box standing 5 cm proud of the face.
    const bezel = translate([0, 1.15, 0.125], box([0.24, 0.2, 0.1], 'plastic.black'))

    const front = 0.175 + 0.004
    const quad = (x0, y0, x1, y1, z) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]
    const thin = [
      panel(quad(-0.09, 1.08, 0.09, 1.22, front), { material: 'screen.green', doubleSided: false }),
      // The status light: a narrow upright strip down the face.
      panel(quad(-0.03, 0.45, 0.03, 0.95, 0.1 + 0.004), { material: glow, doubleSided: false }),
      // Two indicator dots under the screen.
      panel(quad(-0.08, 0.99, -0.04, 1.03, 0.1 + 0.004), { material: 'led.green', doubleSided: false }),
      panel(quad(0.04, 0.99, 0.08, 1.03, 0.1 + 0.004), { material: 'led.red', doubleSided: false }),
      // The plug's holster on the +X flank, and the plug in it.
      panel([[0.15, 0.85, -0.1], [0.15, 0.85, 0.05], [0.15, 1.0, 0.05], [0.15, 1.0, -0.1]], { material: 'plastic.black', thickness: 0.06 }),
    ]
    // The cable: from the holster down the flank, a loop on the ground in
    // front of the post, and back up into the body's foot.
    const cable = [[0.18, 0.88, 0], [0.22, 0.6, 0.05], [0.24, 0.2, 0.15], [0.2, 0.04, 0.3], [0, 0.04, 0.36], [-0.18, 0.04, 0.28], [-0.2, 0.04, 0.16], [-0.12, 0.2, 0.1]]
    thin.push(tube(cable, 0.02, { material: 'rubber', sides: 5 }))

    return {
      tree: union(plinth, body, cap, bezel),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, 0.5, 0], box([0.4, 2, 0.4])),
    }
  },
}
