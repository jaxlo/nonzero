// A raised pad with a kerb around it: the demo of a STEP.
//
// A slab whose top is `height` above the ground (0.3 m by default). The
// character controller steps onto anything up to 0.35 m without a ramp
// (CHARACTER_STEP_HEIGHT), so this is a pavement, not a wall.
//
// 0.3 m is barely more than one grid cell, and a shape needs two to survive
// sampling (design.md D7). So the slab is not 0.3 m thick: it reaches 0.5 m
// below the ground, like the ramp (ramp.js explains why), which makes it
// 0.8 m of solid with only the top 0.3 showing. Its top edge still comes out
// rounded by a few centimetres; that is the mesher.

import { box, translate } from '../src/bake/sdf.js'

const FOUNDATION = 0.5 // metres below the ground

export default {
  build({ width = 8, depth = 5, height = 0.3 } = {}) {
    return translate([0, (height - FOUNDATION) / 2, 0], box([width, height + FOUNDATION, depth], 'concrete.light'))
  },
}
