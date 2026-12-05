// A street lamp: the demo of THIN shapes, and of what happens to them.
//
// The mesher samples the shape on a grid, and anything much thinner than two
// grid cells falls between the sample points (design.md D7). At the default
// 0.25 m cell a 14 cm pole would simply not exist. So this asset does two
// things on purpose:
//
// - It asks for a finer grid with `cellSize: 0.05`. That is the per-asset
//   override, and it is what lets the pole (2.8 cells thick) and the arm
//   (2 cells) come out whole. The price is bake time (125 times the samples
//   of the default grid for the same volume) and triangles wherever the
//   shape is round: flat faces are merged into a few triangles whatever the
//   cell size, but a round surface costs 25 times as many as at 0.25 m. That
//   is fine for one lamp and ruinous for anything large.
//
// - It includes a stay wire only 2.4 cm thick, which is too thin even for
//   this grid. Baking prints a warning for it, and in the result the wire is
//   missing (a slightly thicker one would come out as a row of fragments).
//   It is left in as the worked example of the warning; a real asset would
//   thicken it, or use the direct thin primitives the design plans for
//   cables and railings (design.md A3).
//
// The lamp itself is a 'neon.amber' sphere: an emissive palette entry, so it
// will stay bright at night once the world shader exists.
//
// What a player bumps into is not this mesh. At 5 cm cells it is thousands
// of triangles, most of them in the arm and the lamp 4 m up where nobody
// reaches, and the physics engine would walk all of them. So build() also
// returns a `collisionTree`: one plain post as wide as the foot, meshed on a
// coarser grid (`collisionCellSize`). src/bake/asset.js describes the
// options.

import { box, capsule, cylinder, smoothUnion, sphere, translate, union } from '../src/bake/sdf.js'

export default {
  cellSize: 0.05,
  collisionCellSize: 0.125,

  build({ height = 4 } = {}) {
    const foot = translate([0, 0.2, 0], cylinder(0.18, 0.4, 'metal.dark'))
    // The pole starts inside the foot, not at the ground. A smooth blend
    // swells wherever both parts end together, and two flat bottoms at y = 0
    // would push the base a few centimetres below the ground.
    const pole = translate([0, (height + 0.3) / 2, 0], cylinder(0.07, height - 0.3, 'metal.dark'))
    const arm = capsule([0, height - 0.1, 0], [0.7, height + 0.1, 0], 0.05, 'metal.dark')
    const hood = translate([0.8, height + 0.1, 0], box([0.5, 0.12, 0.26], 'metal'))
    const lamp = translate([0.8, height, 0], sphere(0.12, 'neon.amber'))
    const stayWire = capsule([0.07, height - 1, 0], [0.65, height + 0.05, 0], 0.012, 'rubber')

    // The foot flares into the pole; everything else just touches.
    return {
      tree: union(smoothUnion(0.15, foot, pole), arm, hood, lamp, stayWire),
      collisionTree: translate([0, height / 2, 0], cylinder(0.18, height)),
    }
  },
}
