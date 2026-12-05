// A raised planting bed of the grove between the court and the market
// (scenes/sump.blockout.js, zone C, grove-bed-north and grove-bed-south):
// 4 m by 9 m and 1 m tall. The metre is what stops it being walked over
// (there is no jump); its trees and shrubs are assets/root/grove-planting.js,
// placed on the same spot.
//
//   { asset: 'root/grove-bed', at: [23.5, 0, 7.5] }
//
// The origin is the middle of its footprint on the plaza. A stone wall with
// a pale 0.25 m coping, filled with dark soil to 0.25 m below the coping so
// the planting sits in it, not on it. It reaches 0.5 m below the plaza like
// everything that stands on the ground, and collides as one plain box.

import { box, subtract, translate, union } from '../../src/bake/sdf.js'

export default {
  cellSize: 0.25,
  collisionCellSize: 0.5,

  build(params) {
    const { width = 4, depth = 9, height = 1 } = params
    if (!(width >= 2 && depth >= 2 && height >= 0.75)) throw new Error('root/grove-bed: width and depth must be at least 2 m and height at least 0.75 m')
    const soilTop = height - 0.25
    const soil = translate([0, (soilTop - 0.5) / 2, 0], box([width - 1, soilTop + 0.5, depth - 1], 'soil.dark'))
    const stone = translate([0, (soilTop - 0.5) / 2, 0], box([width, soilTop + 0.5, depth], 'stone'))
    const coping = subtract(
      translate([0, (height - 0.5) / 2, 0], box([width, height + 0.5, depth], 'concrete.light')),
      translate([0, height, 0], box([width - 1, 1, depth - 1], 'concrete.light')),
    )
    // Listed in this order, the soil wins the bed's top and the stone the
    // wall's sides below the coping (ties go to the child listed first).
    const tree = union(soil, stone, coping)
    const collisionTree = translate([0, (height - 0.5) / 2, 0], box([width, height + 0.5, depth], 'stone'))
    return { tree, collisionTree }
  },
}
