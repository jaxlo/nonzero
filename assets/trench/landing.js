// The plaza-level ground at the head of a trench ramp, against the basin's
// side wall (scenes/sump.blockout.js, zone T, 'trench-landing'; it stands in
// for the greybox volumes 'trench-landing-west' and 'trench-landing-east').
//
//   { asset: 'trench/landing', at: [38.5, 0, 21], yaw: -90 * DEG }   // the west one
//
// The origin is the middle of its top face, at plaza level; the block is as
// big as the greybox volume (`length` along X, `width` along Z, 4 m deep, so
// it reaches the underside of the ground slabs). Turn it with yaw so that +Z
// points down the ramp: the edge where the ramp arrives gets a drain grate
// across it (thin geometry), the place where water off the plaza would go.
// The top is paving like the plaza either side; the rest is never seen.

import { box, translate } from '../../src/bake/sdf.js'
import { grating, transformMesh } from '../../src/bake/thin.js'

export default {
  cellSize: 0.5,

  build({ length = 6, width = 3, depth = 4 } = {}) {
    if (!(length >= 1 && width >= 1 && depth >= 1)) throw new Error('trench/landing: length, width and depth must be 1 m or more')
    const tree = translate([0, -depth / 2, 0], box([length, depth, width], 'paving'))
    const grate = transformMesh(grating(length - 0.5, 0.5, { material: 'metal.dark', spacing: 0.25, bar: 0.0625 }), { translate: [0, 0.02, width / 2 - 0.5] })
    return { tree, thin: grate }
  },
}
