// The kit's catwalk segment: a straight run of steel grating with railings,
// the piece the Sump's catwalk loop (zone K, at +6 m) is built from.
//
//   { asset: 'kit/catwalk', at: [x, 6, z], yaw, params: { length: 12, width: 2.5 } }
//
// The run lies along +Z from z = 0 to z = `length`, centred on x, with the
// WALKING SURFACE at y = 0: place `at` on the start of the run at deck level
// (y = 6 for the catwalk) and turn it with yaw. Lengths and widths are
// multiples of 0.25 m, the grid every catwalk volume of the blockout is on.
//
// What it is made of:
//   - the deck: grating (src/bake/thin.js), drawn only, so the ground shows
//     through it;
//   - two edge beams and a cross beam every `bay` metres under it, 0.25 m
//     deep, on a 0.125 m grid so they keep their edges;
//   - an open railing on each side named in `railings`: 'both', 'left',
//     'right' or 'none', as seen walking toward +Z. By the project's
//     convention the right hand is then -X, so 'left' is the +X edge. Leave
//     a side off where runs join or stairs leave.
//
// What a player collides with (`collisionTree`): a solid deck 0.25 m thick
// under the walking surface, and a low wall 1.1 m tall where each railing
// is, so nobody falls through the grating or over the rail. The camera is
// not stopped by thin bars, so it can still hang outside the railing.
//
// No supports: posts or brackets depend on what is below, so the zone adds
// them (a kit/low-wall stood on end, or a box).

import { box, translate, union } from '../../src/bake/sdf.js'
import { grating, mergeMeshes, railing, transformMesh } from '../../src/bake/thin.js'

const DECK = 0.25 // thickness of the deck and depth of the beams
const BEAM = 0.25 // width of a beam
const BAR = 0.0625 // width and depth of the grating's bars: the beams' tops are this far down
const RAIL_HEIGHT = 1.1

export default {
  cellSize: 0.125,

  build({ length = 6, width = 2.5, railings = 'both', bay = 2, grate = 'metal.galvanised', steel = 'metal.dark', rail = 'paint.yellow' } = {}) {
    for (const [name, value] of Object.entries({ length, width })) {
      if (!(value >= 1 && Number.isInteger(value * 4))) throw new Error(`kit/catwalk: ${name} must be a multiple of 0.25 m, at least 1, got ${value}`)
    }
    const sides = { both: [1, -1], left: [1], right: [-1], none: [] }[railings]
    if (!sides) throw new Error(`kit/catwalk: railings is 'both', 'left', 'right' or 'none', not '${railings}'`)
    const half = width / 2

    // The beams: one along each edge, and one across every `bay` metres
    // (at both ends too), all hanging below the walking surface.
    const beams = [-1, 1].map((side) => translate([side * (half - BEAM / 2), -DECK / 2 - BAR, length / 2], box([BEAM, DECK, length], steel)))
    const bays = Math.max(1, Math.round(length / bay))
    for (let i = 0; i <= bays; i++) {
      const z = Math.min(length - BEAM / 2, Math.max(BEAM / 2, (i * length) / bays))
      beams.push(translate([0, -DECK / 2 - BAR, z], box([width - 2 * BEAM, DECK, BEAM], steel)))
    }

    // The grating's top is at y = 0; it sits on the beams.
    const thin = [transformMesh(grating(width, length, { material: grate, spacing: 0.25, bar: BAR }), { translate: [0, 0, length / 2] })]
    const walls = []
    for (const side of sides) {
      const x = side * (half - 0.05)
      thin.push(railing([[x, 0, 0], [x, 0, length]], { material: rail, height: RAIL_HEIGHT, spacing: 1.5 }))
      walls.push(translate([side * (half - 0.125), RAIL_HEIGHT / 2, length / 2], box([0.25, RAIL_HEIGHT, length])))
    }

    return {
      tree: union(...beams),
      thin: mergeMeshes(thin),
      collisionTree: union(translate([0, -DECK / 2, length / 2], box([width, DECK, length])), ...walls),
    }
  },
}
