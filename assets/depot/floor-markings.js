// Paint on the depot's apron: the lines that make a yard of concrete read as
// a working depot from 8 m behind a running player (scenes/sump.blockout.js,
// zone D: "floor markings").
//
// Three kinds, chosen by `kind`:
//   'bays'    `bays` parking bays side by side along X, each `spacing` wide
//             and `length` deep (toward +Z, the bay's mouth), with white
//             lines between them and a green charging strip with a white
//             bolt at each bay's mouth;
//   'hazard'  a `length` by `width` band of yellow and black diagonal
//             stripes, as in front of a roller door;
//   'dashes'  a dashed yellow line `length` long along Z, a walkway edge.
//
// It is all paint: flat quads (src/bake/thin.js) 2 cm above the floor so
// they never fight it for the same depth, facing up and single-sided.
// Nothing collides. Origin: the middle of the marked area on the ground.

import { mergeMeshes, panel } from '../../src/bake/thin.js'

const Y = 0.02 // paint height above the floor

// A flat quad on the floor from its four corners given as [x, z], listed
// counter-clockwise seen from above (+Y).
// `lift` raises paint that lies on other paint, so the two never share a depth.
function floorQuad(corners, material, lift = 0) {
  return panel(corners.map(([x, z]) => [x, Y + lift, z]), { material, doubleSided: false })
}
// An axis-aligned rectangle on the floor, x0 < x1, z0 < z1.
const rect = (x0, z0, x1, z1, material) => floorQuad([[x0, z1], [x1, z1], [x1, z0], [x0, z0]], material)

export default {
  collision: false,

  build({ kind = 'bays', bays = 3, spacing = 3, length = 3.5, width = 1 } = {}) {
    const parts = []
    if (kind === 'bays') {
      if (!(Number.isInteger(bays) && bays >= 1)) throw new Error('depot/floor-markings: bays must be a whole number, 1 or more')
      const w = bays * spacing
      const line = 0.1
      for (let i = 0; i <= bays; i++) {
        const x = -w / 2 + i * spacing
        parts.push(rect(x - line / 2, -length / 2, x + line / 2, length / 2, 'paint.white'))
      }
      for (let i = 0; i < bays; i++) {
        const cx = -w / 2 + (i + 0.5) * spacing
        // The charging strip across the bay's mouth, and a bolt on it: two
        // slanted bars, each a convex quad, lifted off the strip.
        const z0 = length / 2 - 0.8
        const z1 = length / 2 - 0.1
        parts.push(rect(cx - spacing / 2 + 0.15, z0, cx + spacing / 2 - 0.15, z1, 'paint.green'))
        const mid = (z0 + z1) / 2
        parts.push(floorQuad([[cx - 0.1, z1 - 0.05], [cx + 0.2, z1 - 0.05], [cx + 0.05, mid - 0.03], [cx - 0.25, mid - 0.03]], 'paint.white', 0.003))
        parts.push(floorQuad([[cx + 0.25, mid + 0.03], [cx + 0.4, mid + 0.03], [cx + 0.1, z0 + 0.05], [cx - 0.05, z0 + 0.05]], 'paint.white', 0.003))
      }
    } else if (kind === 'hazard') {
      // A yellow band, black stripes at 45 degrees across it every 0.5 m,
      // clipped to the band by keeping each stripe's corners inside it.
      const hx = length / 2
      const hz = width / 2
      parts.push(rect(-hx, -hz, hx, hz, 'hazard.yellow'))
      const stripe = 0.25
      for (let x = -hx; x + stripe + 2 * hz <= hx; x += 0.5) {
        parts.push(floorQuad([[x, hz], [x + stripe, hz], [x + stripe + 2 * hz, -hz], [x + 2 * hz, -hz]], 'hazard.black', 0.003))
      }
    } else if (kind === 'dashes') {
      for (let z = -length / 2; z + 0.6 <= length / 2 + 1e-9; z += 1) parts.push(rect(-0.06, z, 0.06, z + 0.6, 'paint.yellow'))
    } else {
      throw new Error(`depot/floor-markings: kind is 'bays', 'hazard' or 'dashes', not '${kind}'`)
    }
    return { thin: mergeMeshes(parts) }
  },
}
