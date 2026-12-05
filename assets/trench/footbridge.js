// The footbridge over the trench: one open steel span 3 m wide and 6 m
// long, no piers (scenes/sump.blockout.js, zone F: 'footbridge-deck' and
// 'footbridge-railing'; it stands in for the greybox volume 'footbridge').
//
//   { asset: 'trench/footbridge', at: [0, 0, 21] }
//
// The origin is the middle of the walking surface, which is at y = 0 (plaza
// level). The span runs along Z (across the trench) and is exactly as big as
// the greybox deck: 3 m wide, 6 m long and 0.25 m deep, because that is what
// the blockout's underpass exemption allows (2.75 m left under it over the
// 3 m trench). Only the two edge girders go further: they carry on 0.5 m
// into the ground at each end, below the plaza's surface, so the span sits
// in the rim instead of resting on nothing.
//
// What it is made of:
//   - two edge girders, 0.25 m square, in painted steel, and cross beams
//     under the deck every metre (on a 0.0625 m grid, so they keep their
//     edges);
//   - a grating deck (thin) between the girders, so the trench is seen
//     through it from above and the sky from below;
//   - a railing down each side whose bays are braced with diagonals: a
//     small truss, which is what makes a 6 m span with no piers believable.
//     Open bars only, so the camera can hang outside it;
//   - a cyan neon strip along the outside of each girder: the small sharp
//     light that marks the crossing from far down the trench, at night most
//     of all.
//
// What a player collides with (`collisionTree`): a solid deck 0.25 m thick
// and a wall 1.1 m tall where each railing is; the ends are open.

import { box, translate, union } from '../../src/bake/sdf.js'
import { grating, mergeMeshes, tube } from '../../src/bake/thin.js'
import { decal } from './_decal.js'

const DECK = 0.25 // depth of the deck and the girders
const GIRDER = 0.25 // width of a girder
const BAR = 0.0625 // depth of the grating's bars
const RAIL = 1.1 // height of the top rail
const BEARING = 0.5 // how far the girders run into the ground at each end

export default {
  cellSize: 0.0625,
  collisionCellSize: 0.125, // the deck is 0.25 m: two cells

  build({ length = 6, width = 3, bay = 1.5, steel = 'steel.painted', rail = 'steel.painted', grate = 'metal.galvanised', glow = 'neon.cyan' } = {}) {
    if (!(length >= 2 && width >= 1.5 && bay > 0.5)) throw new Error('trench/footbridge: needs length of 2 m or more, width of 1.5 m or more, bay over 0.5 m')
    const half = width / 2
    const end = length / 2

    const girders = [-1, 1].map((side) => translate([side * (half - GIRDER / 2), -DECK / 2, 0], box([GIRDER, DECK, length + 2 * BEARING], steel)))
    const beams = []
    const n = Math.round(length)
    for (let i = 0; i <= n; i++) {
      const z = Math.min(end - 0.0625, Math.max(-end + 0.0625, -end + (i * length) / n))
      beams.push(translate([0, -DECK / 2 - BAR / 2, z], box([width - 2 * GIRDER, DECK - BAR, 0.125], 'metal.dark')))
    }

    const thin = [grating(width - 2 * GIRDER, length, { material: grate, spacing: 0.25, bar: BAR })]
    // The railings: posts at every bay, a top rail, a mid rail, and one
    // diagonal per bay, alternating, so each side reads as a Warren truss.
    const bays = Math.max(1, Math.round(length / bay))
    for (const side of [-1, 1]) {
      const x = side * (half - 0.08)
      const zs = Array.from({ length: bays + 1 }, (_, i) => -end + (i * length) / bays)
      thin.push(tube([[x, RAIL, -end], [x, RAIL, end]], 0.045, { material: rail, sides: 6 }))
      thin.push(tube([[x, RAIL / 2, -end], [x, RAIL / 2, end]], 0.025, { material: rail, sides: 4 }))
      thin.push(tube([[x, 0.12, -end], [x, 0.12, end]], 0.025, { material: rail, sides: 4 }))
      zs.forEach((z, i) => {
        const r = i === 0 || i === bays ? 0.06 : 0.04
        thin.push(tube([[x, 0, z], [x, RAIL + 0.05, z]], r, { material: rail, sides: 6 }))
        if (i < bays) {
          const [a, b] = i % 2 ? [z, zs[i + 1]] : [zs[i + 1], z]
          thin.push(tube([[x, 0.12, a], [x, RAIL, b]], 0.025, { material: rail, sides: 4 }))
        }
      })
      // The neon strip on the girder's outer face, a little below the deck.
      thin.push(tube([[side * (half + 0.03), -DECK / 2, -end + 0.1], [side * (half + 0.03), -DECK / 2, end - 0.1]], 0.03, { material: glow, sides: 4 }))
    }
    // A hazard plate on the ground at each end: where the span begins.
    for (const z of [-end - 0.25, end + 0.25]) {
      for (let x = -half, i = 0; x < half - 1e-6; x += 0.5, i++) {
        thin.push(decal([[x, 0.015, z - 0.2], [x, 0.015, z + 0.2], [x + 0.5, 0.015, z + 0.2], [x + 0.5, 0.015, z - 0.2]], [0, 1, 0], i % 2 ? 'hazard.black' : 'hazard.yellow'))
      }
    }

    const walls = [-1, 1].map((side) => translate([side * (half - 0.125), RAIL / 2, 0], box([0.25, RAIL, length])))
    return {
      tree: union(...girders, ...beams),
      thin: mergeMeshes(thin),
      collisionTree: union(translate([0, -DECK / 2, 0], box([width, DECK, length])), ...walls),
    }
  },
}
