// The big sign across each end of the market lane: a long lit board
// cantilevered out of the west wall over the lane, held up by two stays from
// higher up the wall, so that from the plaza the lane announces itself.
//
//   { asset: 'market/gate-sign', at: [39, 7, -14.5], yaw: -90 * DEG, params: { reach: 7.25 } }
//
// The origin is on the wall face (the plane z = 0, as for anything
// wall-hung, docs/authoring.md section 1) at the BOTTOM of the board, and the
// board runs out of the wall along +Z for `reach` metres, `height` tall, its
// two faces looking along X. Placed on the Sump's west wall with yaw -90
// degrees it spans the lane east-west and reads from both ends of it.
//
// Its bottom edge is the placement's height, so it is the placement that
// keeps it out of the lane's 4.5 m and clear of heads on the catwalk (put it
// 7 m up and end it short of the catwalk railing). Nothing collides: it is
// out of reach. A board 0.2 m thick is not a roof over the lane.

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'
import { cuboid, glyphs } from './_parts.js'

export default {
  collision: false,

  build({ reach = 7.25, height = 1.25, glow = 'neon.magenta', accent = 'neon.white', trim = 'neon.cyan' } = {}, rng) {
    if (!(reach >= 2 && reach <= 12)) throw new Error('market/gate-sign: reach must be between 2 and 12 m')
    if (!(height >= 0.5 && height <= 3)) throw new Error('market/gate-sign: height must be between 0.5 and 3 m')
    const z0 = 0.4 // the board stands off the wall on its arm
    const parts = [cuboid([0, height / 2, (z0 + reach) / 2], [0.2, height, reach - z0], 'metal.black')]
    for (const facing of [-1, 1]) {
      const x = facing * 0.101
      const face = [[x, 0.1, z0 + 0.1], [x, 0.1, reach - 0.1], [x, height - 0.1, reach - 0.1], [x, height - 0.1, z0 + 0.1]]
      parts.push(panel(facing > 0 ? [...face].reverse() : face, { material: glow, doubleSided: false }))
      parts.push(...glyphs({ u: [z0 + 0.3, reach - 0.3], v: [0.2, height - 0.2], at: x }, rng, { axis: 'x', facing, material: accent, maxCell: 1 }))
      // A neon tube along the top and bottom edges of each face.
      for (const y of [0.04, height - 0.04]) parts.push(tube([[facing * 0.12, y, z0], [facing * 0.12, y, reach]], 0.025, { material: trim, sides: 4 }))
    }
    // The arm into the wall, and two stays from 3 m higher up the wall.
    parts.push(cuboid([0, height / 2, z0 / 2], [0.15, 0.3, z0], 'metal.dark'))
    for (const z of [reach * 0.5, reach - 0.3]) parts.push(tube([[0, height + 3, 0.05], [0, height, z]], 0.035, { material: 'metal.dark', sides: 5 }))
    parts.push(cuboid([0, height + 3, 0.1], [0.3, 0.3, 0.2], 'metal.dark'))
    return { thin: mergeMeshes(parts) }
  },
}
