// One straight run of the Sump's catwalk loop (zone K, scenes/sump.blockout.js):
// steel grating at +6 m that the ground shows through.
//
//   { asset: 'catwalk/deck', at: [30.25, 6, 3.25], params: { size: [2.5, 44.5], edges: [...] } }
//
// Unlike kit/catwalk, a deck is placed by its CENTRE, at the walking surface
// (y = 0 is the top of the grating; place it at y = 6), never turned: `size`
// is [x, z] in world axes, exactly a catwalk volume of the blockout, so a
// fragment can copy the blockout's numbers and list each open edge in the
// same frame. The longer side is the run's direction.
//
// What it is made of (docs/authoring.md sections 4 and 5):
//   - grating (thin), bars across the run, 0.25 m apart;
//   - two edge beams along the run and a cross beam every 2 m, 0.25 m deep
//     under the grating, in dark steel (SDF boxes on the 0.125 m grid);
//   - `edges`: the open sides, as [x0, z0, x1, z1] segments relative to the
//     centre. Each gets a railing, a kick plate, a neon line and a
//     collision wall (assets/catwalk/_edge.js). Leave out the sides that
//     meet another run, a ramp, or a building's wall;
//   - `truss`: spans [a0, a1] along the run (metres from the centre, along
//     the long axis) where a Warren truss 1 m deep hangs under both edge
//     beams: the long spans with no post under them, over the trench and the
//     market's gap. Its bottom chord is at 4.75 m, above the 4.5 m lanes;
//   - `lamps`: positions along the run (as for truss) of lamps hanging
//     0.8 m under the deck on a cord, to light what is below.
//
// What a player collides with: a solid 0.25 m deck under the grating and the
// edges' walls. Nothing else (beams, truss, lamps are out of reach or thin).

import { box, rotateY, translate, union } from '../../src/bake/sdf.js'
import { grating, mergeMeshes, panel, transformMesh, tube } from '../../src/bake/thin.js'
import { edges as edgeParts } from './_edge.js'

const DECK = 0.25 // deck thickness and beam depth
const BEAM = 0.25 // beam width
const BAR = 0.0625 // grating bar width and depth: the beams' tops are this far down
const BAY = 2 // cross-beam spacing
const TRUSS = 1 // truss depth below the beams

const quarter = (v) => Number.isInteger(v * 4)

export default {
  cellSize: 0.125,

  build({
    size = [2.5, 8],
    edges = [[1.25, -4, 1.25, 4], [-1.25, -4, -1.25, 4]],
    truss = [],
    lamps = [0],
    neon = 'neon.cyan',
    grate = 'metal.galvanised',
    steel = 'metal.dark',
    rail = 'paint.yellow',
  } = {}) {
    const [sx, sz] = size
    if (!(sx >= 1 && sz >= 1 && quarter(sx) && quarter(sz))) throw new Error(`catwalk/deck: size must be [x, z], each a multiple of 0.25 m and at least 1, got [${size}]`)
    // Build the run along Z (width w across, length L along), then turn it a
    // quarter for a run along X. A quarter turn keeps every box on the grid.
    const alongX = sx > sz
    const w = alongX ? sz : sx
    const L = alongX ? sx : sz
    const half = L / 2
    for (const [a0, a1] of truss) {
      if (!(a0 < a1 && a0 >= -half && a1 <= half)) throw new Error(`catwalk/deck: truss span [${a0}, ${a1}] is not inside the run (${-half} to ${half})`)
    }
    for (const a of lamps) if (!(Math.abs(a) <= half)) throw new Error(`catwalk/deck: lamp at ${a} is off the run (${-half} to ${half})`)

    const beamY = -DECK / 2 - BAR
    const beams = [-1, 1].map((side) => translate([side * (w / 2 - BEAM / 2), beamY, 0], box([BEAM, DECK, L], steel)))
    const bays = Math.max(1, Math.round(L / BAY))
    for (let i = 0; i <= bays; i++) {
      const z = Math.min(half - BEAM / 2, Math.max(-half + BEAM / 2, -half + (i * L) / bays))
      beams.push(translate([0, beamY, z], box([w - 2 * BEAM, DECK, BEAM], steel)))
    }

    const parts = [grating(w, L, { material: grate, spacing: 0.25, bar: BAR })]
    // Warren truss: the edge beam is the top chord; a bottom chord 1 m lower
    // and diagonals zigzagging between them about every 1.5 m.
    const bottom = beamY - DECK / 2 - TRUSS
    const top = beamY - DECK / 2
    for (const [a0, a1] of truss) {
      const n = Math.max(2, Math.round((a1 - a0) / 1.5))
      for (const side of [-1, 1]) {
        const x = side * (w / 2 - BEAM / 2)
        parts.push(tube([[x, bottom, a0], [x, bottom, a1]], 0.06, { material: steel, sides: 4 }))
        const zig = []
        for (let i = 0; i <= n; i++) zig.push([x, i % 2 === 0 ? top : bottom, a0 + ((a1 - a0) * i) / n])
        parts.push(tube(zig, 0.04, { material: steel, sides: 4 }))
        parts.push(tube([[x, top, a0], [x, bottom, a0]], 0.05, { material: steel, sides: 4 }))
        parts.push(tube([[x, top, a1], [x, bottom, a1]], 0.05, { material: steel, sides: 4 }))
      }
    }
    // Lamps on a cord: a dark shade 0.6 m square over a glowing box 0.4 m
    // square, big enough to read from the plaza at night as a warm spot
    // under the cyan line of the edges.
    for (const a of lamps) {
      const hang = -0.8
      parts.push(tube([[0, top, a], [0, hang + 0.1, a]], 0.015, { material: 'rubber', sides: 4 }))
      parts.push(panel([[-0.3, hang + 0.05, a - 0.3], [0.3, hang + 0.05, a - 0.3], [0.3, hang + 0.05, a + 0.3], [-0.3, hang + 0.05, a + 0.3]], { material: steel, thickness: 0.06 }))
      parts.push(panel([[-0.2, hang - 0.06, a - 0.2], [0.2, hang - 0.06, a - 0.2], [0.2, hang - 0.06, a + 0.2], [-0.2, hang - 0.06, a + 0.2]], { material: 'lamp.sodium', thickness: 0.15 }))
    }

    let structure = union(...beams)
    let drawn = mergeMeshes(parts)
    if (alongX) {
      structure = rotateY(Math.PI / 2, structure)
      drawn = transformMesh(drawn, { yaw: Math.PI / 2 })
    }

    // Edges are given in world axes, so they are built after the turn.
    const open = edgeParts(edges, { rail, kick: rail, neon })
    return {
      tree: structure,
      thin: mergeMeshes([drawn, ...open.thin]),
      collisionTree: union(translate([0, -DECK / 2, 0], box([sx, DECK, sz])), ...open.walls),
    }
  },
}
