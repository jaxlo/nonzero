// A ramp up to a platform: the demo of a SLOPE, and of standing on the ground.
//
// The origin is the middle of the ramp's foot, where the slope meets the
// ground. The ramp climbs toward +Z and the platform lies beyond its top:
//
//        side view                        z = 0        z = run
//                                           |            |___________  y = height
//                                           |          / |  platform |
//                                           |       /    |           |
//   y = 0  ---------------------------------+----/-------+-----------+----
//                                         (the slope goes on below the ground)
//
// Things worth copying:
//
// - A slope is a box cut by a tilted halfSpace (intersect). The half-space is
//   "everything below the plane y = z * tan(slope)", so the box keeps only
//   what lies under the slope.
// - The wedge is solid down to the ground. Nobody can walk in under a ramp,
//   which matters: the character controller copes badly with being wedged
//   under a sloping ceiling (CLAUDE.md, "The per-tick contract").
// - Everything reaches 0.5 m BELOW the ground, and the slope continues down
//   there too. A wedge that ended in a knife edge at y = 0 would lose its
//   thin end to the sampling grid and start with a blunt step instead; this
//   way the slope simply passes through the ground slab, and where the two
//   meet is a clean line. The mesh report says `touchesGround: false` for an
//   asset built like this, and that is expected.
// - 30 degrees is the steepest ramp the layout rules allow (design.md
//   section 6); the controller climbs up to 45.

import { box, halfSpace, intersect, translate, union } from '../src/bake/sdf.js'

const FOUNDATION = 0.5 // metres below the ground

export default {
  build({ height = 3, width = 4, slope = Math.PI / 6, platformWidth = 6, platformDepth = 6 } = {}) {
    const tan = Math.tan(slope)
    const run = height / tan // the ramp's length along the ground
    const buried = FOUNDATION / tan // how far in front of the foot the slope reaches the foundation's depth

    // A block from the buried start of the slope to just inside the platform...
    const length = buried + run + 0.5
    const block = translate(
      [0, (height - FOUNDATION) / 2, (run + 0.5 - buried) / 2],
      box([width, height + FOUNDATION, length], 'concrete')
    )
    // ...of which only the part under the slope is kept. The half-space's
    // material is what the sloping face itself is made of.
    const ramp = intersect(block, halfSpace([0, 1, -tan], 0, 'concrete.light'))

    const platform = translate(
      [0, (height - FOUNDATION) / 2, run + platformDepth / 2],
      box([platformWidth, height + FOUNDATION, platformDepth], 'concrete.dark')
    )
    // The platform first: where the two overlap (the ramp's block ends inside
    // the platform, with its top in the platform's top), a union takes the
    // material of the child listed first, and that strip belongs to the platform.
    return union(platform, ramp)
  },
}
