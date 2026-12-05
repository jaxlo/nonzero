// A public bench with a back: plaza dressing the props fragment places on
// the overlook and round the court. Not a blockout prop kind; its box is
// 2 x 0.9 x 0.75 m, the seat facing +Z.
//
// Two cast concrete end frames, three timber seat slats and two back slats,
// on a 6.25 cm grid so a slat (12.5 cm) is two cells and the gaps between
// them read as dark lines. Seeded: the slats' timber (or painted steel), a
// cup or a bag left on the seat, and moss creeping up the frames.
//
// A seat at 0.45 m is in the range a player cannot step up but expects to
// (docs/authoring.md section 9), so the bench collides as one 0.9 m block,
// back and all: plainly a barrier, never a ledge.

import { box, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel } from '../../src/bake/thin.js'

const W = 2
const H = 0.875
const D = 0.75

export default {
  cellSize: 0.0625,
  collisionCellSize: 0.25,

  build(params, rng) {
    const slat = rng.pick(['wood.weathered', 'wood', 'wood.pale', 'steel.painted', 'paint.teal', 'wood.weathered'])
    const frame = rng.pick(['concrete.pale', 'concrete', 'metal.dark', 'concrete.pale'])

    const parts = []
    for (const x of [-W / 2 + 0.25, W / 2 - 0.25]) {
      // An end frame: a leg block to the foundation and a back post.
      parts.push(translate([x, (0.375 - 0.5) / 2, 0.0625], box([0.25, 0.375 + 0.5, 0.5], frame)))
      parts.push(translate([x, (H - 0.5) / 2, -D / 2 + 0.125], box([0.25, H + 0.5, 0.25], frame)))
    }
    // Three seat slats at 0.375..0.5 and two back slats.
    for (let i = 0; i < 3; i++) parts.push(translate([0, 0.4375, -0.125 + i * 0.1875], box([W, 0.125, 0.125], slat)))
    for (const y of [0.625, 0.8125]) parts.push(translate([0, y, -D / 2 + 0.125], box([W, 0.125, 0.125], slat)))

    const thin = []
    // Moss up the foot of each frame's front.
    for (const x of [-W / 2 + 0.25, W / 2 - 0.25]) {
      const top = rng.range(0.05, 0.3)
      const z = 0.3125 + 0.004
      thin.push(panel([[x - 0.125, 0, z], [x + 0.125, 0, z], [x + 0.125, top, z], [x - 0.125, top, z]], { material: 'moss', doubleSided: false }))
    }
    // Something left on the seat.
    if (rng.next() < 0.4) {
      const x = rng.range(-0.6, 0.6)
      thin.push(panel([[x - 0.05, 0.56, 0.05], [x - 0.05, 0.56, 0.15], [x + 0.05, 0.56, 0.15], [x + 0.05, 0.56, 0.05]], { material: rng.pick(['plastic.white', 'paint.red', 'canvas']), thickness: 0.12 }))
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (H - 0.5) / 2, 0], box([W, H + 0.5, D])),
    }
  },
}
