// The kit's low wall: a garden wall, a parapet, the kerb of a planting bed,
// the side of a ramp, with a coping along its top.
//
//   { asset: 'kit/low-wall', at: [x, 0, z], yaw, params: { length: 6, height: 1 } }
//
// The wall runs along X, centred on the origin, standing on y = 0 and
// reaching 0.5 m below it like every asset that stands on the ground. Lengths
// are multiples of 0.25 m. Mind the player's step (CLAUDE.md): a wall under
// 0.35 m is walked over, and one from 0.35 to 0.7 m stops the player but
// looks as if it should not. Use 0.3 for a kerb, at least 0.9 for a wall.
//
// The coping is `coping` (default 'concrete.pale'), the top 0.25 m, standing
// 0.125 m proud on both faces, so the wall is on a 0.125 m grid. `holes` cuts a row of
// openings `holeWidth` wide, every `holeSpacing` metres, from `holeBottom` up
// to under the coping: a breeze-block screen, or drains at the foot (0).
// What a player collides with is the wall itself.

import { box, repeat, subtract, translate, union } from '../../src/bake/sdf.js'

const FOUNDATION = 0.5
const COPING = { height: 0.25, proud: 0.125 } // two cells tall, one proud

export default {
  cellSize: 0.125,

  build({ length = 6, height = 1, thickness = 0.375, material = 'concrete', coping = 'concrete.pale', holes = false, holeWidth = 0.5, holeSpacing = 1, holeBottom = 0.25 } = {}) {
    if (!(length >= 0.5 && Number.isInteger(length * 4))) throw new Error(`kit/low-wall: length must be a multiple of 0.25 m, at least 0.5, got ${length}`)
    if (!(height >= 0.25 && thickness >= 0.25)) throw new Error('kit/low-wall: height and thickness must be at least 0.25 m')
    const body = height - COPING.height
    let wall = translate([0, (body - FOUNDATION) / 2, 0], box([length, body + FOUNDATION, thickness], material))
    if (holes) {
      const count = Math.max(1, Math.floor((length - holeSpacing / 2) / holeSpacing))
      const tall = body - 0.125 - holeBottom
      if (tall > 0.25) {
        wall = subtract(wall, translate([-(count - 1) * holeSpacing / 2, holeBottom + tall / 2, 0], repeat('x', holeSpacing, count, box([holeWidth, tall, thickness * 3]))))
      }
    }
    const cap = translate([0, height - COPING.height / 2, 0], box([length + 2 * COPING.proud, COPING.height, thickness + 2 * COPING.proud], coping))
    return union(cap, wall)
  },
}
