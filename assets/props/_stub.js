// Stand-ins for the props of the blockout, until each kind has its real
// asset: a box of the kind's nominal size (propKinds in
// scenes/sump.blockout.js) with a yellow plate on its FRONT, local +Z, so a
// picture shows which way each one faces. Not an asset (the "_" says so):
// each file beside it is `export default stub('<kind>')`.
//
// Replacing a stub: write the real prop into its file, keeping the
// footprint (the blockout's checks and the plaza's lanes were measured with
// it), the origin at the centre of its base and the front toward +Z. The
// 'props' fragment (scenes/sump/props.js) places it wherever the blockout
// lists one.

import { box, translate } from '../../src/bake/sdf.js'
import { panel } from '../../src/bake/thin.js'
import { sump } from '../../scenes/sump.blockout.js'

export function stub(kind) {
  const nominal = sump.propKinds[kind]
  if (!nominal) throw new Error(`there is no prop kind '${kind}' in scenes/sump.blockout.js`)
  const [width, height, depth] = nominal.size
  // Two cells across the thinnest side, on one of the usual grids.
  const cellSize = [0.25, 0.125, 0.1, 0.05].find((cell) => Math.min(width, depth) >= 2 * cell) ?? 0.05
  return {
    cellSize,
    build() {
      // The plate covers the upper half of the front, 1 cm proud of it.
      const x = width / 2 - Math.min(0.1, width / 4)
      const z = depth / 2 + 0.01
      return {
        tree: translate([0, height / 2, 0], box([width, height, depth], 'plaster.teal')),
        thin: panel([[-x, height / 2, z], [x, height / 2, z], [x, height * 0.95, z], [-x, height * 0.95, z]], { material: 'hazard.yellow', doubleSided: false }),
      }
    },
  }
}
