// Greybox: a ramp of the blockout (or a flight of stairs, which collides as a
// ramp anyway), as a solid wedge.
//
// The origin is the middle of the ramp's foot, and it climbs `rise` metres
// over `run` metres toward +Z; src/bake/greybox.js places it at the ramp's
// start and turns it toward its end. It is solid from the slope down to
// `foundation` metres below its foot, so nobody walks under it, and the slope
// carries on down to that depth in front of the foot, so the toe is buried in
// whatever the ramp starts from instead of ending in a knife edge
// (assets/ramp.js explains both).

import { box, halfSpace, intersect, translate } from '../../src/bake/sdf.js'

export default {
  build({ run = 10, rise = 3, width = 3, foundation = 0.5, material = 'concrete.light' } = {}) {
    if (!(rise > 0 && run > 0)) throw new Error('a greybox ramp needs a positive rise and run')
    const tan = rise / run
    const buried = foundation / tan
    const block = translate([0, (rise - foundation) / 2, (run - buried) / 2], box([width, rise + foundation, run + buried], material))
    return intersect(block, halfSpace([0, 1, -tan], 0, material))
  },
}
