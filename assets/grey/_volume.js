// The shared shape of the greybox's volumes: a box or an upright cylinder,
// sitting on its origin, with plan outlines cut out of it. Not an asset (the
// "_" says so); assets/grey/block.js, slab.js and deck.js are this shape on
// three different grids.
//
// The params are the ones src/bake/greybox.js writes from a blockout volume:
//
//   shape     'box' or 'cylinder' (then size is [diameter, height, diameter])
//   size      [width, height, depth] in metres
//   holes     [{ shape, offset: [x, 0, z], size, yaw }]: outlines cut all the
//             way through, given in the volume's own frame
//   material  a palette name
//
// The volume stands on y = 0 and is centred on the origin in plan, like any
// asset. A hole's cutter is 2 m taller than the volume so that no skin is
// left at its top or bottom (assets/kiosk.js explains why cutters overreach).

import { box, cylinder, rotateY, subtract, translate } from '../../src/bake/sdf.js'

export function volume({ shape = 'box', size = [4, 4, 4], holes = [], material = 'concrete' } = {}) {
  const height = size[1]
  const solid = translate([0, height / 2, 0], outline(shape, size, material))
  if (holes.length === 0) return solid
  const cutters = holes.map((hole) => {
    const cutter = outline(hole.shape, [hole.size[0], height + 2, hole.size[2]], material)
    return translate([hole.offset[0], height / 2, hole.offset[2]], hole.yaw ? rotateY(hole.yaw, cutter) : cutter)
  })
  return subtract(solid, ...cutters)
}

function outline(shape, [width, height, depth], material) {
  if (shape === 'cylinder') return cylinder(width / 2, height, material)
  if (shape === 'box') return box([width, height, depth], material)
  throw new Error(`a greybox volume is a 'box' or a 'cylinder', not '${shape}'`)
}
