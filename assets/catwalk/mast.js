// A lamp mast clamped to the catwalk's edge (zone K): the light a player
// walks between at night, and something standing up off the long flat line
// of the loop by day.
//
//   { asset: 'catwalk/mast', at: [31.5, 6, -10], yaw: -Math.PI / 2, params: { sign: 'neon.pink' } }
//
// The origin is on the deck's edge at the walking surface (place it at
// y = 6); +Z points in over the deck. The pole stands just outside the edge,
// clamped to the edge beam, and rises 5.5 m; an arm reaches 1 m in over the
// walkway with a lamp under it, 5.15 m above the deck. The height is for
// the camera, which rides 3 to 4 m above the deck: cables strung from the
// pole's top (y = 5.5, z = -0.1; the fragment does that with kit/cable)
// then sag to about 4.9 m, above it rather than across the middle of the
// picture, which is where they were at 3.75 m.
//
// `sign`: an emissive material for a small blade sign on the pole, facing
// along the edge, or null for none. `light`: the lamp's material.
//
// All thin geometry; nothing collides (the edge's own wall stops players).

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

export const MAST_TOP = 5.5

export default {
  collision: false,

  build({ light = 'lamp.white', sign = null, steel = 'metal.black' } = {}) {
    const z = -0.1
    const parts = [
      tube([[0, -0.4, z], [0, MAST_TOP, z]], 0.06, { material: steel, sides: 6 }),
      tube([[0, MAST_TOP - 0.15, z], [0, MAST_TOP - 0.1, 0.4], [0, MAST_TOP - 0.35, 1.0]], 0.035, { material: steel, sides: 4 }),
      // Clamps to the rails and the edge beam.
      ...[-0.2, 0.55, 1.1].map((y) => tube([[0, y, z - 0.06], [0, y, z + 0.12]], 0.05, { material: steel, sides: 4 })),
      // The lamp: a dark shade over a glowing bar.
      panel([[-0.25, MAST_TOP - 0.35, 0.85], [0.25, MAST_TOP - 0.35, 0.85], [0.25, MAST_TOP - 0.35, 1.15], [-0.25, MAST_TOP - 0.35, 1.15]], { material: steel, thickness: 0.08 }),
      panel([[-0.18, MAST_TOP - 0.42, 0.92], [0.18, MAST_TOP - 0.42, 0.92], [0.18, MAST_TOP - 0.42, 1.08], [-0.18, MAST_TOP - 0.42, 1.08]], { material: light, thickness: 0.06 }),
    ]
    if (sign) {
      // A blade sign hung off the outside of the pole, its faces toward +X
      // and -X so it reads from along the catwalk and from below.
      parts.push(panel([[0, 2.4, z - 0.15], [0, 2.4, z - 0.55], [0, 3.6, z - 0.55], [0, 3.6, z - 0.15]], { material: 'metal.black', thickness: 0.06 }))
      parts.push(panel([[0, 2.48, z - 0.2], [0, 2.48, z - 0.5], [0, 3.52, z - 0.5], [0, 3.52, z - 0.2]], { material: sign, thickness: 0.09 }))
    }
    return { thin: mergeMeshes(parts) }
  },
}
