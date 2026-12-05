// A stack of plastic market crates, for the gaps between the stalls and the
// ends of the rows (scenes/sump.blockout.js, zone M: "crates").
//
//   { asset: 'market/crate-stack', at: [38.25, 0, -10], yaw: -90 * DEG, params: { columns: 1, rows: 2 } }
//
// `columns` crates across (X, 0.5 m each) by `rows` deep (Z, 0.375 m each),
// every column `layers` high or, by default, a seeded 4 to 6 crates of
// 0.25 m. Each crate is a coloured box with a dark hand-hold through it,
// all thin geometry; the stack's origin is the
// middle of its footprint on the ground and its front is +Z.
//
// It collides as ONE box over the whole footprint, 1 m tall and reaching
// 0.5 m below the ground (docs/authoring.md section 1). 1 m is the shortest
// column (four crates) and is over the 0.7 m a player could be fooled into
// trying to climb (section 9); the taller columns above it need no
// collision of their own because no one can get up there. A crate is 0.375 m
// deep, so the collision is meshed on a 0.125 m grid to keep that edge exact.

import { box, translate } from '../../src/bake/sdf.js'
import { mergeMeshes } from '../../src/bake/thin.js'
import { cuboid } from './_parts.js'

const CRATE = [0.5, 0.25, 0.375]
const COLOURS = ['plastic.red', 'plastic.yellow', 'plastic.blue', 'plastic.green', 'plastic.white', 'plastic.red', 'plastic.blue']

export default {
  collisionCellSize: 0.125,

  build({ columns = 2, rows = 1, layers } = {}, rng) {
    if (!(Number.isInteger(columns) && columns >= 1 && columns <= 6)) throw new Error('market/crate-stack: columns must be a whole number from 1 to 6')
    if (!(Number.isInteger(rows) && rows >= 1 && rows <= 6)) throw new Error('market/crate-stack: rows must be a whole number from 1 to 6')
    if (layers !== undefined && !(Number.isInteger(layers) && layers >= 4 && layers <= 8)) throw new Error('market/crate-stack: layers must be a whole number from 4 to 8 (under 4 the stack would be a step a player cannot climb)')
    const [cw, ch, cd] = CRATE
    const width = columns * cw
    const depth = rows * cd
    const parts = []
    for (let c = 0; c < columns; c++) {
      for (let r = 0; r < rows; r++) {
        const x = -width / 2 + cw * (c + 0.5)
        const z = -depth / 2 + cd * (r + 0.5)
        const height = layers ?? 4 + Math.floor(rng.next() * 3)
        for (let k = 0; k < height; k++) {
          // A crate sits a few centimetres off true, so the stack reads as stacked.
          const dx = rng.range(-0.02, 0.02)
          const y = k * ch + ch / 2
          parts.push(cuboid([x + dx, y, z], [cw - 0.02, ch - 0.01, cd - 0.02], rng.pick(COLOURS)))
          parts.push(cuboid([x + dx, y + 0.04, z], [0.2, 0.06, cd], 'void'))
        }
      }
    }
    return {
      thin: mergeMeshes(parts),
      collisionTree: translate([0, 0.25, 0], box([width, 1.5, depth], 'plastic.black')),
    }
  },
}
