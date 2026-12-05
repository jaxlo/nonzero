// An end ramp of the trench: 3 m up in 10 m (16.7 degrees), as wide as the
// trench (scenes/sump.blockout.js, zone T, 'trench-ramp'; it stands in for
// the greybox ramps 'trench-ramp-west' and 'trench-ramp-east').
//
//   { asset: 'trench/ramp', at: [27, -3, 21], yaw: 90 * DEG }
//
// The origin is the middle of the ramp's foot, and it climbs toward +Z, like
// the greybox wedge it replaces (assets/grey/ramp.js), so the same placement
// puts it in the same place. It is solid from the slope down to `foundation`
// below its foot, and the slope carries on below the foot to that depth, so
// the toe is buried in the trench floor instead of ending in a knife edge
// and nobody can walk under it.
//
// Dressing, all of it in the colour of the faces rather than in their shape
// (the walking surface stays one plane):
//   - the lower third is stained where water runs off the plaza and stands;
//   - a yellow line down each side 0.5 m in from the walls and a hazard band
//     across the top, thin panels 2 cm above the slope;
//   - the drain of trench/floor carries on up the middle as a dark strip.

import { box, halfSpace, intersect, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes } from '../../src/bake/thin.js'
import { decal } from './_decal.js'

export default {
  cellSize: 0.25,
  collisionCellSize: 0.5,

  build({ run = 10, rise = 3, width = 6, foundation = 0.5 } = {}) {
    if (!(rise > 0 && run > 0 && rise / run <= Math.tan(30 * Math.PI / 180))) throw new Error('trench/ramp: needs a positive rise and run, no steeper than 30 degrees')
    const tan = rise / run
    const buried = foundation / tan
    // Two blocks, one per colour, cut by the same slope: the stained one
    // from below the toe to a third of the way up.
    const split = run / 3
    const lower = translate([0, (rise - foundation) / 2, (split - buried) / 2], box([width, rise + foundation, split + buried], 'concrete.stained'))
    const upper = translate([0, (rise - foundation) / 2, (run + split) / 2], box([width, rise + foundation, run - split], 'concrete.light'))
    // The slope cuts each block in that block's own material, so the walking
    // face takes the block's colour (intersect shows the nearest child's).
    const slope = (material) => halfSpace([0, 1, -tan], 0, material)
    const tree = union(intersect(lower, slope('concrete.stained')), intersect(upper, slope('concrete.light')))

    // Lines on the slope: a strip from z0 to z1 at x0..x1, 2 cm above it.
    const lift = 0.02
    const strip = (x0, x1, z0, z1, material) =>
      decal([[x0, z0 * tan + lift, z0], [x0, z1 * tan + lift, z1], [x1, z1 * tan + lift, z1], [x1, z0 * tan + lift, z0]], [0, 1, 0], material)
    const edge = width / 2 - 0.5
    const thin = [
      strip(edge - 0.125, edge, 0.25, run - 0.75, 'paint.yellow'),
      strip(-edge, -edge + 0.125, 0.25, run - 0.75, 'paint.yellow'),
      strip(-0.375, 0.375, 0, run - 0.75, 'soil.wet'),
    ]
    // The hazard band across the top: alternating blocks 0.5 m wide.
    for (let x = -width / 2, i = 0; x < width / 2 - 1e-6; x += 0.5, i++) {
      thin.push(strip(x, x + 0.5, run - 0.5, run - 0.05, i % 2 ? 'hazard.black' : 'hazard.yellow'))
    }
    return { tree, thin: mergeMeshes(thin) }
  },
}

