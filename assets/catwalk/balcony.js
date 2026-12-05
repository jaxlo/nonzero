// The balcony ringing the Root (zone K, 'root-balcony' in
// scenes/sump.blockout.js): a ring of grating at +6 m round the dead cooling
// stack, 13 m across outside and 8 m inside, reached by the spur from the
// market run.
//
//   { asset: 'catwalk/balcony', at: [0, 6, 0] }
//
// The origin is the centre of the stack at the walking surface (place it at
// y = 6). The inner edge meets the stack's wall; the outer edge has an open
// railing all round except a gap `gap` metres wide facing +X, where the spur
// arrives.
//
// Everything drawn is thin geometry (src/bake/thin.js), because every part
// is curved and a curved SDF surface costs a triangle pair per cell: radial
// bars and rings of grating, a square-section edge beam, radial beams that
// hang off the stack on diagonal struts, the railing, and a neon ring under
// the rim. The whole ring is about 6 300 triangles.
//
// What a player collides with: a flat ring and a wall 1.1 m tall round the
// outer edge, open at the gap (see the collision tree for its sizes).

import { box, cylinder, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, railing, tube } from '../../src/bake/thin.js'

const SEGMENTS = 48 // around the ring: a 7.5 degree chord sags 1.4 cm at 6.5 m
const RAIL_HEIGHT = 1.1

export default {
  cellSize: 0.125,
  collisionCellSize: 0.25,

  build({ inner = 4, outer = 6.5, gap = 2.5, brackets = 12, grate = 'metal.galvanised', steel = 'metal.dark', rail = 'paint.yellow', neon = 'neon.cyan' } = {}) {
    if (!(inner >= 1 && outer >= inner + 1.5)) throw new Error(`catwalk/balcony: the rim (outer - inner) must be at least 1.5 m, got ${outer - inner}`)
    if (!(gap >= 1 && gap < outer)) throw new Error(`catwalk/balcony: gap must be 1 m or more and less than the radius, got ${gap}`)
    const ring = (r, y, from = 0, to = 2 * Math.PI) => {
      const n = Math.max(2, Math.round((SEGMENTS * (to - from)) / (2 * Math.PI)))
      return Array.from({ length: n + 1 }, (_, i) => {
        const a = from + ((to - from) * i) / n
        return [r * Math.cos(a), y, r * Math.sin(a)]
      })
    }
    const parts = []
    // Grating: radial bars every 5 degrees carry it; rings tie them.
    for (let i = 0; i < 72; i++) {
      const a = (i * Math.PI) / 36
      const c = Math.cos(a)
      const s = Math.sin(a)
      parts.push(tube([[inner * c, -0.04, inner * s], [outer * c, -0.04, outer * s]], 0.04, { material: grate, sides: 4 }))
    }
    for (let r = inner + 0.3; r < outer - 0.1; r += 0.3) parts.push(tube(ring(r, -0.03, 0, 2 * Math.PI), 0.025, { material: grate, sides: 4, closedEnds: false }))
    // The edge beam, and radial beams on struts down to the stack.
    parts.push(tube(ring(outer - 0.1, -0.2, 0, 2 * Math.PI), 0.14, { material: steel, sides: 4, closedEnds: false }))
    for (let i = 0; i < brackets; i++) {
      const a = ((i + 0.5) * 2 * Math.PI) / brackets
      const c = Math.cos(a)
      const s = Math.sin(a)
      parts.push(tube([[inner * c, -0.2, inner * s], [(outer - 0.1) * c, -0.2, (outer - 0.1) * s]], 0.12, { material: steel, sides: 4 }))
      parts.push(tube([[inner * c, -1.75, inner * s], [(outer - 0.6) * c, -0.3, (outer - 0.6) * s]], 0.07, { material: steel, sides: 4 }))
    }
    // The railing and the neon, round the outside except at the gap.
    const open = Math.asin(gap / 2 / outer)
    parts.push(railing(ring(outer - 0.05, 0, open, 2 * Math.PI - open), { material: rail, height: RAIL_HEIGHT, spacing: 1.5 }))
    parts.push(tube(ring(outer + 0.06, -0.2, open, 2 * Math.PI - open), 0.025, { material: neon, sides: 4 }))

    // On its own 0.25 m grid, so the deck is 0.5 m thick and the wall 0.5 m
    // wide, straddling the rail (6.25 to 6.75 m out): a quarter of the
    // triangles of the same ring on the drawing grid, and nobody is under the
    // deck or outside the rail to notice.
    const deck = subtract(translate([0, -0.25, 0], cylinder(outer, 0.5)), cylinder(inner, 2))
    const wall = subtract(
      translate([0, (RAIL_HEIGHT - 0.5) / 2, 0], cylinder(outer + 0.25, RAIL_HEIGHT + 0.5)),
      cylinder(outer - 0.25, 4),
      translate([outer, 0, 0], box([3, 4, gap])),
    )
    return { thin: mergeMeshes(parts), collisionTree: union(deck, wall) }
  },
}
