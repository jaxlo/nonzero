// Paint on the plaza floor for one side of the service-lane loop: a strip of
// dry asphalt, worn white edge lines and arrows (scenes/sump.blockout.js,
// zone S, 'lane-marking': flat, no collision).
//
//   { asset: 'overlook/lane-marking', at: [16, 0, 0], yaw: 0, params: { length: 36, lines: 28 }, seed: 1 }
//
// The lane runs along Z, `width` wide, centred on the origin; the arrows
// point toward +Z, the way traffic goes (turn the whole strip with yaw). It
// is all decals: single-sided quads facing up, written as triangles, a hair
// above the floor so they draw over it (asphalt 2 cm, paint 3 cm; a player
// never feels either, as nothing here collides). The walking surface stays
// the floor's own, at y = 0.
//
// `length` is the asphalt; `lines` is how far the edge lines run, shorter so
// that where two sides of the loop cross at a corner only one strip of
// asphalt is drawn (two coplanar strips would flicker) and no line runs into
// the crossing lane. Wear is seeded: each edge line is laid in dashes of 1
// to 4 m and about a fifth of them are gone.

import { mergeMeshes, panel } from '../../src/bake/thin.js'

const ASPHALT_Y = 0.02
const PAINT_Y = 0.03
const LINE = 0.15

// A flat quad facing up (+Y) from x0..x1 and z0..z1 at height y. Corners go
// counter-clockwise seen from above, which is +Y for panel().
function decal(x0, x1, z0, z1, y, material) {
  return panel([[x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0]], { material, doubleSided: false })
}

export default {
  collision: false,

  build({ length = 36, lines = 28, width = 4, arrows = 3, surface = 'asphalt.dry', paint = 'paint.white' } = {}, rng) {
    if (!(length > 0 && lines > 0 && lines <= length && width >= 2)) throw new Error('overlook/lane-marking: need length > 0, 0 < lines <= length and width >= 2')
    const parts = [decal(-width / 2, width / 2, -length / 2, length / 2, ASPHALT_Y, surface)]

    // Edge lines, 0.2 m in from each edge, in seeded worn dashes.
    for (const side of [-1, 1]) {
      const x = side * (width / 2 - 0.2 - LINE / 2)
      let z = -lines / 2
      while (z < lines / 2) {
        const dash = Math.min(rng.range(1, 4), lines / 2 - z)
        if (rng.next() > 0.2) parts.push(decal(x - LINE / 2, x + LINE / 2, z, z + dash, PAINT_Y, paint))
        z += dash + rng.range(0, 0.6)
      }
    }

    // Arrows down the middle, evenly spaced: a shaft and a head (the head is
    // a quad whose tip is 2 cm wide, as panel() wants four corners).
    for (let i = 0; i < arrows; i++) {
      const z = -lines / 2 + lines * (i + 0.5) / arrows
      if (rng.next() < 0.15) continue // one worn away
      parts.push(decal(-0.15, 0.15, z - 1.2, z + 0.2, PAINT_Y, paint))
      parts.push(panel([[-0.6, PAINT_Y, z + 0.2], [-0.01, PAINT_Y, z + 1.2], [0.01, PAINT_Y, z + 1.2], [0.6, PAINT_Y, z + 0.2]], { material: paint, doubleSided: false }))
    }
    return { thin: mergeMeshes(parts) }
  },
}
