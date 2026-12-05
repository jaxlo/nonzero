// A cable hanging between two points: the demo of an asset that is ONLY thin
// geometry.
//
// A 6 cm cable is far below what the sampling grid can hold, so it is a tube
// swept along a path by src/bake/thin.js (design.md A3). With no SDF tree and
// no collisionTree, nothing here collides: players pass under it and through
// it, which is right for something overhead.
//
// The cable starts at the origin and ends `length` metres along +X at the
// same height, sagging `sag` metres in the middle. In a scene, put `at` on
// the first attachment point and turn the cable toward the second with `yaw`.

import { cablePath, tube } from '../src/bake/thin.js'

export default {
  build({ length = 8, sag = 0.8 } = {}) {
    return { thin: tube(cablePath([0, 0, 0], [length, 0, 0], sag, 8), 0.03, { material: 'rubber', sides: 5 }) }
  },
}
