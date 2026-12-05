// Moss, damp and low plants at the foot of a trench wall (scenes/
// sump.blockout.js, zone T, 'moss-patch': about 3 by 2 m, flat, no
// collision).
//
//   { asset: 'trench/moss', at: [x, -3, 18.6], yaw: 0, seed: 3 }
//
// The patch lies on the floor in front of the pipe run, its back edge on the
// line z = 0 (place it where the pipes end, 0.6 m off the wall) and spreading
// toward +Z; the origin is the middle of that back edge. It is all thin
// geometry and nothing collides:
//   - a carpet of 0.5 m cells, each seeded in or out and in one of four
//     shade greens, thinning toward the front, 2 cm above the floor (flat colour per
//     face makes it read as a patchwork of growth, not a decal);
//   - `clumps` of fern and weed, each a ring of blades leaning out from a
//     root, 0.5 to 1.1 m tall: low, but tall enough to read from the camera
//     8 m behind and 3 m above the player;
//   - fern fronds growing up out of the gap behind the pipes, so the green
//     climbs the wall a little instead of lying only on the floor.

import { mergeMeshes, panel } from '../../src/bake/thin.js'
import { decal } from './_decal.js'

const CELL = 0.5
// The carpet's greens: the shade and damp ones only. The trench floor is in
// shadow most of the day, and with 'moss.bright' (sunlit moss) in the mix
// the patches read from the plaza as lime squares, the loudest thing in it.
const CARPET = ['moss.wet', 'moss', 'algae', 'moss.dark']

export default {
  collision: false,

  build({ width = 3, depth = 2, clumps = 3 } = {}, rng) {
    if (!(width >= 1 && depth >= 0.5)) throw new Error('trench/moss: width must be 1 m or more and depth 0.5 m or more')
    const parts = []
    const nx = Math.round(width / CELL)
    const nz = Math.round(depth / CELL)
    for (let i = 0; i < nx; i++) {
      for (let k = 0; k < nz; k++) {
        // Full along the back, ragged at the front and at the two ends.
        const edge = Math.min(i, nx - 1 - i) === 0 ? 0.35 : 0
        if (rng.next() < (k / nz) * 0.8 + edge) continue
        const x = -width / 2 + i * CELL
        const z = k * CELL
        const y = 0.02 + ((i + k) % 2) * 0.004 // neighbours a hair apart, so shared edges never flicker
        parts.push(decal([[x, y, z], [x, y, z + CELL], [x + CELL, y, z + CELL], [x + CELL, y, z]], [0, 1, 0], rng.pick(CARPET)))
      }
    }

    // A clump: blades as kites (root, two shoulders, tip), leaning outward.
    const clump = (cx, cz, tall, materials, blades) => {
      const turn = rng.range(0, Math.PI)
      for (let b = 0; b < blades; b++) {
        const a = turn + (b / blades) * 2 * Math.PI
        const h = tall * rng.range(0.7, 1)
        const reach = h * rng.range(0.4, 0.8)
        const dx = Math.sin(a)
        const dz = Math.cos(a)
        const w = h * 0.18
        const root = [cx, 0, cz]
        const tip = [cx + dx * reach, h, cz + dz * reach]
        const mid = [cx + dx * reach * 0.45, h * 0.6, cz + dz * reach * 0.45]
        // The shoulders sit across the blade, at right angles to its lean.
        const left = [mid[0] + dz * w, mid[1], mid[2] - dx * w]
        const right = [mid[0] - dz * w, mid[1], mid[2] + dx * w]
        parts.push(panel([root, right, tip, left], { material: rng.pick(materials), thickness: 0.01 })) // a thin solid: seen from both sides without two faces in one plane
      }
    }
    for (let c = 0; c < clumps; c++) {
      const x = rng.range(-width / 2 + 0.4, width / 2 - 0.4)
      const z = rng.range(0.2, Math.min(depth, 1.2))
      clump(x, z, rng.range(0.5, 1.1), ['fern', 'fern.dark', 'leaf.lime', 'grass'], 7)
    }
    // Fronds out of the gap behind the pipes (z just behind this patch's
    // back edge), taller and upright, against the wall.
    for (let c = 0; c < 2; c++) {
      clump(rng.range(-width / 2 + 0.3, width / 2 - 0.3), -0.45, rng.range(1.1, 1.6), ['fern', 'leaf.lime', 'leaf.sun'], 6)
    }
    return { thin: mergeMeshes(parts) }
  },
}
