// One bay of the market's west wall: everything that hangs on the basin wall
// above one stall, from the stall's fascia to the planting on the wall top
// (scenes/sump.blockout.js, zone M: "the densest neon, signs and cables
// overhead"). Nine of them side by side dress the whole 12 m wall behind the
// west row of stalls.
//
//   { asset: 'market/wall-bay', at: [39, 0, z], yaw: -90 * DEG, seed }
//
// Like every wall-hung thing (docs/authoring.md section 1) the wall is the
// plane z = 0 and the bay sticks out toward +Z; the origin is the foot of the
// wall in the middle of the bay, which is `width` metres wide along X. Yaw
// -90 degrees turns +Z to -X, out of the Sump's west wall toward the lane.
//
// Three scales, bottom to top:
//
//   3.4 to 4.1 m  a shop fascia over the stall (painted board, a row of neon
//                 lettering, a strip light under it) and a pair of conduits
//                 above it that run on from bay to bay;
//   5 to 9 m      a blade sign standing 1.25 m off the wall on a bracket,
//                 lettered on both faces, so it reads from along the lane;
//                 beside it either an AC unit on brackets or a shuttered
//                 door onto a narrow ledge with a window box, seeded;
//   10 to 12.4 m  in most bays a lit billboard, and on the wall top a gutter
//                 planter with vines hanging down the face.
//
// Params: `width` [4]; `glow`, the blade's neon (seeded from a list if not
// given); `fascia` [true] and `blade` [true] to leave those out (the bays
// past the ends of the stall rows have neither); `upper` ['ac' | 'shutter' |
// 'none', seeded]; `billboard` [seeded].
//
// The lowest thing that leaves the wall by more than 0.3 m is the blade
// sign at 5 m, so the lane's 4.5 m of clear air is never entered (the
// stalls, 2.5 m deep, already keep anyone 2.5 m from the wall below that).
// It is all thin geometry: nobody can reach it, so nothing collides, and a
// bay costs about 500 triangles and no bake time.

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'
import { cuboid, glyphs } from './_parts.js'

const NEON = ['neon.magenta', 'neon.pink', 'neon.cyan', 'neon.amber', 'neon.lime', 'neon.violet', 'neon.red', 'neon.teal', 'neon.blue']
const FASCIA = ['paint.red', 'paint.teal', 'paint.yellow', 'paint.blue', 'plaster.white', 'paint.pink', 'paint.cream', 'paint.lime']
const WALL_TOP = 12 // the Sump's west wall (wall-west in the blockout)

export default {
  collision: false,

  build({ width = 4, glow, upper, billboard, fascia = true, blade = true } = {}, rng) {
    if (!(width >= 2 && width <= 8)) throw new Error('market/wall-bay: width must be between 2 and 8 m')
    if (upper !== undefined && !['ac', 'shutter', 'none'].includes(upper)) throw new Error("market/wall-bay: upper must be 'ac', 'shutter' or 'none'")
    const half = width / 2
    const neon = glow ?? rng.pick(NEON)
    const parts = []

    // --- The fascia over the stall, 3.375 to 4.125 m.
    if (fascia) {
      const board = rng.pick(FASCIA)
      const w = width - 0.5
      parts.push(cuboid([0, 3.75, 0.15], [w, 0.75, 0.3], board))
      parts.push(...glyphs({ u: [-w / 2 + 0.25, w / 2 - 0.25], v: [3.45, 4.05], at: 0.3 }, rng, { material: rng.next() < 0.5 ? neon : 'neon.white' }))
      parts.push(cuboid([0, 3.32, 0.26], [w - 0.25, 0.05, 0.06], 'lamp.cool'))
    }
    // Two conduits along the wall at 4.5 m, end to end with the next bay's.
    parts.push(tube([[-half, 4.5, 0.1], [half, 4.5, 0.1]], 0.05, { material: 'metal.dark', sides: 6 }))
    parts.push(tube([[-half, 4.68, 0.12], [half, 4.68, 0.12]], 0.035, { material: 'rubber', sides: 5 }))

    // --- The blade sign, on one side of the bay; the upper fitting on the other.
    const side = rng.next() < 0.5 ? -1 : 1
    const bx = side * (half - 0.9)
    const bottom = 5
    const top = bottom + rng.range(2.5, 3.75)
    const out0 = 0.35
    const out1 = 1.35
    const yc = (bottom + top) / 2
    if (blade) {
      parts.push(cuboid([bx, yc, (out0 + out1) / 2], [0.14, top - bottom, out1 - out0], 'metal.black'))
      for (const facing of [-1, 1]) {
        const at = bx + facing * 0.075
        const face = [[at, bottom + 0.08, out0 + 0.08], [at, bottom + 0.08, out1 - 0.08], [at, top - 0.08, out1 - 0.08], [at, top - 0.08, out0 + 0.08]]
        // The corners above go round counter-clockwise seen from -X; reverse for +X.
        parts.push(panel(facing > 0 ? [...face].reverse() : face, { material: neon, doubleSided: false }))
        parts.push(...glyphs({ u: [out0 + 0.15, out1 - 0.15], v: [bottom + 0.2, top - 0.2], at }, rng, { axis: 'x', facing, material: 'neon.white' }))
      }
      // The bracket: an arm from the wall over the sign, a stay from higher up
      // the wall to the arm's end, and a short arm under it.
      parts.push(cuboid([bx, top + 0.08, (out1 + 0.1) / 2], [0.08, 0.08, out1 + 0.1], 'metal.dark'))
      parts.push(tube([[bx, top + 1.1, 0.02], [bx, top + 0.1, out1]], 0.03, { material: 'metal.dark', sides: 4 }))
      parts.push(cuboid([bx, bottom - 0.08, out0 / 2], [0.08, 0.08, out0], 'metal.dark'))
    }

    const ux = -side * (half - 1.1)
    const fitting = upper ?? rng.pick(['ac', 'shutter', 'shutter'])
    if (fitting === 'ac') {
      // An AC unit on two brackets, with a drip pipe down to the conduits.
      parts.push(cuboid([ux, 6.4, 0.4], [1, 0.75, 0.6], rng.pick(['plastic.white', 'metal.light', 'metal.galvanised'])))
      parts.push(cuboid([ux - 0.15, 6.4, 0.705], [0.55, 0.55, 0.01], 'void'))
      parts.push(cuboid([ux + 0.33, 6.4, 0.705], [0.2, 0.55, 0.01], 'metal.dark'))
      for (const dx of [-0.35, 0.35]) parts.push(cuboid([ux + dx, 5.97, 0.35], [0.06, 0.1, 0.7], 'metal.dark'))
      parts.push(tube([[ux + 0.4, 6.05, 0.15], [ux + 0.4, 4.8, 0.15]], 0.02, { material: 'rubber', sides: 4 }))
    } else if (fitting === 'shutter') {
      // A shuttered door onto a narrow ledge, a lamp over it and a window
      // box of plants on the ledge's edge: someone lives in the wall.
      parts.push(cuboid([ux, 6.25, 0.04], [1.25, 2.25, 0.08], rng.pick(['metal.blue', 'paint.grey', 'paint.cream', 'rust'])))
      for (let k = 0; k < 6; k++) parts.push(cuboid([ux, 5.3 + k * 0.35, 0.09], [1.2, 0.04, 0.02], 'metal.dark'))
      parts.push(cuboid([ux, 5.06, 0.5], [2, 0.12, 1], 'concrete'))
      parts.push(cuboid([ux, 7.55, 0.15], [0.2, 0.15, 0.3], 'metal.black'))
      parts.push(cuboid([ux, 7.45, 0.25], [0.12, 0.06, 0.12], 'lamp.sodium'))
      parts.push(cuboid([ux, 5.28, 0.88], [1.75, 0.3, 0.2], 'plastic.green'))
      for (let k = 0; k < 5; k++) {
        const lx = ux - 0.75 + k * 0.375
        parts.push(cuboid([lx, 5.55 + rng.range(0, 0.2), 0.88], [rng.range(0.3, 0.45), rng.range(0.3, 0.5), 0.3], rng.pick(['leaf.lime', 'leaf.sun', 'fern', 'flower.pink'])))
      }
      // Two strands trailing over the ledge.
      for (const lx of [ux - 0.6, ux + 0.5]) {
        const drop = rng.range(0.8, 1.6)
        parts.push(cuboid([lx, 5.1 - drop / 2, 1.0], [0.18, drop, 0.04], 'vine'))
      }
    }

    // --- High up: a billboard (seeded unless asked for), a drain pipe and a
    // gutter planter with vines on the wall top.
    // The billboard is a screen (it glows), so the top third of the wall still
    // reads at night. It sits from 10.25 to 11.75 m, above the 9.5 to 9.9 m
    // band where the wall's own pipe run is expected (the SO fragment's
    // kit/pipe-run on the basin wall), with two uplighters on arms below it.
    if (billboard ?? rng.next() < 0.6) {
      const bw = Math.min(width - 0.5, 3)
      const screen = rng.pick(['screen.pink', 'screen.blue', 'screen.amber', 'screen.green'])
      parts.push(cuboid([0, 11, 0.1], [bw, 1.5, 0.15], 'metal.black'))
      parts.push(cuboid([0, 11, 0.18], [bw - 0.2, 1.3, 0.02], screen))
      parts.push(...glyphs({ u: [-bw / 2 + 0.3, bw / 2 - 0.3], v: [10.95, 11.55], at: 0.19 }, rng, { material: 'neon.white' }))
      for (const dx of [-bw / 3, bw / 3]) parts.push(cuboid([dx, 10.1, 0.35], [0.1, 0.1, 0.5], 'metal.dark'))
      for (const dx of [-bw / 3, bw / 3]) parts.push(cuboid([dx, 10.15, 0.6], [0.2, 0.1, 0.12], 'lamp.white'))
    }
    const px = side * (half - 0.2)
    parts.push(tube([[px, 0, 0.12], [px, WALL_TOP - 0.2, 0.12]], 0.07, { material: rng.pick(['rust', 'metal', 'copper.patina']), sides: 6 }))
    parts.push(cuboid([px, WALL_TOP - 0.1, 0.15], [0.3, 0.3, 0.3], 'metal.dark'))
    parts.push(cuboid([0, WALL_TOP + 0.2, 0.25], [width, 0.4, 0.5], 'concrete.dark'))
    for (let k = 0; k < Math.round(width / 0.5); k++) {
      const lx = -half + 0.25 + k * 0.5
      parts.push(cuboid([lx, WALL_TOP + 0.5 + rng.range(0, 0.15), 0.25], [0.55, rng.range(0.3, 0.6), 0.55], rng.pick(['leaf', 'leaf.sun', 'leaf.lime', 'fern', 'moss.bright'])))
      if (rng.next() < 0.45) {
        const drop = rng.range(1, 3.5)
        parts.push(cuboid([lx, WALL_TOP - drop / 2, 0.52], [rng.range(0.15, 0.35), drop, 0.04], rng.pick(['vine', 'vine.dark', 'leaf'])))
      }
    }

    return { thin: mergeMeshes(parts) }
  },
}
