// A plain tall block: a stand-in for a building, to make streets and alleys with.
//
// Two of these a few metres apart are an alley, which is what the camera and
// the character controller most need to be tried in (design.md section 6
// asks for alleys of at least 3.5 m).
//
// `cellSize: 0.5`: a block this size has no detail to lose, and its walls
// are most of a scene's surface, so a coarse grid saves the most triangles
// here. Its edges come out rounded by up to a quarter of a metre. Like the
// ramp (ramp.js) it reaches 0.5 m below the ground.

import { box, translate } from '../src/bake/sdf.js'

const FOUNDATION = 0.5 // metres below the ground

export default {
  cellSize: 0.5,

  build({ width = 8, height = 10, depth = 6 } = {}) {
    return translate([0, (height - FOUNDATION) / 2, 0], box([width, height + FOUNDATION, depth], 'concrete.dark'))
  },
}
