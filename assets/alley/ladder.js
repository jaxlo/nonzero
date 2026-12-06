// The ladder that goes nowhere (scenes/sump.blockout.js, zone A1,
// 'ladder'): a rusted steel ladder on the wall that closes the alley's
// north leg, from 1 m above the ground up to a bricked-up doorway at 9 m.
//
//   { asset: 'alley/ladder', at: [1, 0, 39], yaw: Math.PI }
//
// The wall is the plane z = 0 and the ladder stands off it toward +Z; the
// origin is on the ground at the foot of the wall, under the ladder's
// middle. 0.6 m wide, 0.3 m deep. Its bottom metre is missing (the stubs of
// the rails show where it was cut), so it reads as a thing nobody is meant
// to climb, and its top meets an opening that was walled up long ago.
// Players climb it anyway: scenes/sump/A1P.js gives it a ladder volume
// (design.md D28), which needs nothing from this module.
//
// The test yard borrows it as a plain ladder up a block (scenes/testyard.js):
// with `bottom` under 0.5 m it has its full length and no cut stubs, and
// `doorway: false` leaves out the bricked-up doorway.
//
// All thin geometry (src/bake/thin.js): rails, rungs and stand-off brackets
// are tubes, the bricked-up doorway is a panel just proud of the wall. It
// collides with nothing, so it never snags a player in the lane below.

import { mergeMeshes, tube } from '../../src/bake/thin.js'
import { thinBox } from './_parts.js'

export default {
  collision: false,

  build({ bottom = 1, top = 9, doorway = true } = {}, rng) {
    if (!(top - bottom >= 1)) throw new Error('alley/ladder: top must be at least 1 m above bottom')
    const out = 0.22 // the rails' distance from the wall
    const parts = []
    for (const x of [-0.25, 0.25]) {
      // The rail, bent back into the wall at the top like a real one.
      parts.push(tube([[x, bottom, out], [x, top, out], [x, top + 0.3, 0.02]], 0.03, { material: 'rust', sides: 4 }))
      // The cut stubs of the missing bottom metre, at the wall.
      if (bottom >= 0.5) parts.push(tube([[x, 0.2, 0.02], [x, 0.45, 0.02]], 0.035, { material: 'rust.dark', sides: 4 }))
      // Brackets back to the wall every 2 m.
      for (let y = bottom + 0.5; y < top; y += 2) parts.push(tube([[x, y, 0.02], [x, y, out]], 0.025, { material: 'metal.dark', sides: 4 }))
    }
    for (let y = bottom + 0.2; y < top; y += 0.3) {
      // A few rungs are rusted through and gone.
      if (rng.next() < 0.08) continue
      parts.push(tube([[-0.25, y, out], [0.25, y, out]], 0.02, { material: rng.pick(['metal.dark', 'rust', 'rust']), sides: 4 }))
    }
    // The doorway the ladder once led to, bricked up: 1.2 m by 2.2 m with a
    // concrete lintel, just proud of the wall.
    if (!doorway) return { thin: mergeMeshes(parts) }
    parts.push(thinBox([-0.6, top + 0.1, 0], [0.6, top + 2.3, 0.04], 'brick.dark'))
    parts.push(thinBox([-0.75, top + 2.3, 0], [0.75, top + 2.55, 0.08], 'concrete.dark'))
    parts.push(thinBox([-0.75, top - 0.05, 0], [0.75, top + 0.1, 0.1], 'concrete.dark'))
    return { thin: mergeMeshes(parts) }
  },
}
