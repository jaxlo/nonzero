// Timber decking laid over the roof garden's walk (zone G): boards along X
// in two close shades of pale timber (a dark third made the rows strobe),
// staggered, with moss in a few of the joints.
//
//   { asset: 'garden/deck', at: [x, 9, z], yaw, params: { length: 18, width: 4 } }
//
// Origin: the middle of the area, on the floor it covers. The boards are
// thin slabs 2 cm thick lying ON the floor (y 0.01 to 0.03), drawn only:
// what the player walks on is still the floor below, at exactly the height
// the blockout measured, so the deck changes nothing a player can feel.
// It is there to break the bare roof into a surface at the scale of a
// footstep.

import { panel } from '../../src/bake/thin.js'

const BOARD = 0.25 // board width
const GAP = 0.03

export default {
  collision: false,

  build({ length = 18, width = 4, woods = ['wood.pale', 'wood.weathered', 'wood.pale'], moss = 0.12 } = {}, rng) {
    if (!(length >= 1 && width >= 1)) throw new Error(`garden/deck: length and width must be at least 1 m, got ${length} by ${width}`)
    const thin = []
    const rows = Math.floor(width / BOARD)
    const z0 = -(rows * BOARD) / 2
    const flat = (x0, x1, za, zb, y, material) => panel([[x0, y, zb], [x1, y, zb], [x1, y, za], [x0, y, za]], { material, thickness: 0.02 })
    for (let r = 0; r < rows; r++) {
      const za = z0 + r * BOARD + GAP / 2
      const zb = za + BOARD - GAP
      // Boards of 1.5 to 3 m end to end along the row, starting at a random
      // offset so the joints stagger.
      let x = -length / 2
      let next = x + rng.range(0.5, 2.5)
      while (x < length / 2 - 1e-6) {
        const end = Math.min(length / 2, next)
        thin.push(flat(x + GAP / 2, end - GAP / 2, za, zb, 0.02, rng.pick(woods)))
        // Now and then a tuft of moss grows in the joint.
        if (rng.next() < moss && end < length / 2) thin.push(flat(end - 0.1, end + 0.1, za - 0.02, zb + 0.02, 0.025, rng.pick(['moss.bright', 'grass', 'moss'])))
        x = end
        next = x + rng.range(1.5, 3)
      }
    }
    return { thin }
  },
}
