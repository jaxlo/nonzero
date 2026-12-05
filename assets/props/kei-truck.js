// A kei truck, the tiny cab-over pickup of every Asian back street: the
// blockout's prop kind 'kei-truck', nominal box 1.5 x 1.8 x 3.4 m
// (propKinds in scenes/sump.blockout.js), front +Z. One is parked in the
// depot; one in the market's west row is converted to a stall.
//
// Built from boxes square to the grid: a dark chassis, the cab at the front
// with its windscreen and side windows as thin dark glass, a flat bed with
// drop sides behind it, and four wheels (cylinders turned about Z, the one
// rotation the mesher keeps exact). Thin geometry adds the lights, mirrors
// and number plate.
//
// `stall: true` turns the bed into a shop: a frame of poles with a canvas
// roof at the truck's full 1.8 m, crates of goods in the bed, a lit board
// on the frame and a string of bulbs. Everything stays inside the nominal
// box, so it parks in the stall row like a stall.
//
// Seeded: the paint (lime, white, blue, teal, cream, red) and, for the
// stall, the canopy and goods. It collides as its nominal box.

import { box, cylinder, rotateZ, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const W = 1.5
const H = 1.8
const D = 3.4
const CAB_BACK = 0.5 // the bed runs from the back to here, the cab from here to the front
const BED_TOP = 1.125
const WHEEL_R = 0.3

const PAINTS = ['paint.lime', 'plastic.white', 'paint.blue', 'paint.teal', 'paint.cream', 'paint.red', 'plastic.white']
const GOODS = ['flower.orange', 'flower.red', 'leaf.lime', 'flower.yellow', 'plastic.blue', 'plastic.white', 'leaf.sun', 'canvas']

// An upright quad facing along +X (side = 1) or -X (side = -1) at x.
const sideQuad = (side, x, z0, y0, z1, y1, material) => {
  const q = [[x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0]]
  return panel(side > 0 ? q.reverse() : q, { material, doubleSided: false })
}

// A small box centred on (x, y, z).
const lump = (x, y, z, sx, sy, sz, material) =>
  panel([[x - sx / 2, y, z - sz / 2], [x - sx / 2, y, z + sz / 2], [x + sx / 2, y, z + sz / 2], [x + sx / 2, y, z - sz / 2]], { material, thickness: sy })

export default {
  cellSize: 0.125,
  collisionCellSize: 0.5,

  build({ stall = false } = {}, rng) {
    const paint = rng.pick(PAINTS)

    const chassis = translate([0, 0.4, 0], box([W - 0.25, 0.25, D - 0.25], 'metal.black'))
    // The cab, its roof a cell lower at the back edge of the windscreen.
    const cabD = D / 2 - CAB_BACK
    const cab = translate([0, 0.5 + (H - 0.5) / 2, CAB_BACK + cabD / 2], box([W, H - 0.5, cabD], paint))
    const bumper = translate([0, 0.5, D / 2 - 0.125], box([W, 0.25, 0.25], 'metal.black'))
    // The bed: a tray with 0.25 m sides, hollowed from above.
    const bedD = D / 2 + CAB_BACK - 0.125
    const bedZ = -D / 2 + bedD / 2
    const bed = subtract(
      translate([0, (0.5 + BED_TOP) / 2, bedZ], box([W, BED_TOP - 0.5, bedD], paint)),
      translate([0, BED_TOP, bedZ], box([W - 0.25, 0.5, bedD - 0.25])),
    )
    const wheel = (x, z) => translate([x, WHEEL_R - 0.02, z], rotateZ(Math.PI / 2, cylinder(WHEEL_R, 0.25, 'rubber')))
    const wheels = [-1, 1].flatMap((s) => [wheel(s * (W / 2 - 0.125), 1.05), wheel(s * (W / 2 - 0.125), -1.05)])
    const parts = [chassis, cab, bumper, bed, ...wheels]

    const thin = []
    const zf = D / 2 + 0.004
    // Windscreen, headlights, number plate.
    thin.push(panel([[-0.65, 1.15, zf], [0.65, 1.15, zf], [0.65, 1.7, zf], [-0.65, 1.7, zf]], { material: 'glass.dark', doubleSided: false }))
    for (const s of [-1, 1]) thin.push(panel([[s * 0.55 - 0.1, 0.75, zf], [s * 0.55 + 0.1, 0.75, zf], [s * 0.55 + 0.1, 0.87, zf], [s * 0.55 - 0.1, 0.87, zf]], { material: 'lamp.white', doubleSided: false }))
    thin.push(panel([[-0.17, 0.45, zf], [0.17, 0.45, zf], [0.17, 0.58, zf], [-0.17, 0.58, zf]], { material: 'paint.yellow', doubleSided: false }))
    // Side windows and mirrors.
    for (const s of [-1, 1]) {
      thin.push(sideQuad(s, s * (W / 2 + 0.004), CAB_BACK + 0.15, 1.15, D / 2 - 0.15, 1.65, 'glass.dark'))
      thin.push(tube([[s * W / 2, 1.3, D / 2 - 0.1], [s * (W / 2 + 0.08), 1.3, D / 2 - 0.05]], 0.015, { material: 'metal.black', sides: 4 }))
      thin.push(lump(s * (W / 2 + 0.08), 1.3, D / 2 - 0.05, 0.04, 0.15, 0.1, 'metal.black'))
    }
    // Tail lights.
    const zb = -D / 2 - 0.004
    for (const s of [-1, 1]) thin.push(panel([[s * 0.6 + 0.08, 0.85, zb], [s * 0.6 - 0.08, 0.85, zb], [s * 0.6 - 0.08, 1.0, zb], [s * 0.6 + 0.08, 1.0, zb]], { material: 'led.red', doubleSided: false }))

    if (stall) {
      // A frame of poles from the bed's corners to a canvas roof at 1.8 m.
      const canopy = rng.pick(['awning.red', 'awning.yellow', 'awning.teal', 'tarp.blue', 'awning.orange'])
      const x = W / 2 - 0.06
      const z0 = -D / 2 + 0.06
      const z1 = CAB_BACK - 0.2
      for (const px of [-x, x]) for (const pz of [z0, z1]) thin.push(tube([[px, BED_TOP - 0.2, pz], [px, H - 0.05, pz]], 0.025, { material: 'metal.dark', sides: 4 }))
      thin.push(panel([[-W / 2, H - 0.03, z0 - 0.05], [-W / 2, H - 0.03, z1 + 0.05], [W / 2, H - 0.03, z1 + 0.05], [W / 2, H - 0.03, z0 - 0.05]], { material: canopy, thickness: 0.04 }))
      // A valance round the canopy's edge.
      for (const s of [-1, 1]) thin.push(panel([[s * (W / 2 - 0.01), H - 0.25, z0 - 0.05], [s * (W / 2 - 0.01), H - 0.25, z1 + 0.05], [s * (W / 2 - 0.01), H - 0.05, z1 + 0.05], [s * (W / 2 - 0.01), H - 0.05, z0 - 0.05]], { material: canopy, thickness: 0.02 }))
      // Crates of goods filling the bed, stepping up toward the cab.
      for (let i = 0; i < 4; i++) {
        const z = -D / 2 + 0.45 + i * 0.55
        for (const s of [-1, 1]) {
          const h = 0.2 + i * 0.08
          thin.push(lump(s * 0.3, BED_TOP - 0.1 + h / 2, z, 0.5, h, 0.45, rng.pick(['plastic.red', 'plastic.blue', 'plastic.green', 'wood.pale'])))
          thin.push(lump(s * 0.3, BED_TOP - 0.1 + h + 0.03, z, 0.42, 0.06, 0.38, rng.pick(GOODS)))
        }
      }
      // A lit board across the back of the frame and bulbs along each side.
      thin.push(panel([[0.55, 1.3, z0 - 0.04], [-0.55, 1.3, z0 - 0.04], [-0.55, 1.5, z0 - 0.04], [0.55, 1.5, z0 - 0.04]], { material: rng.pick(['neon.pink', 'neon.cyan', 'neon.amber']), doubleSided: false }))
      for (const s of [-1, 1]) {
        for (let i = 0; i < 5; i++) thin.push(lump(s * (W / 2 - 0.03), H - 0.33, z0 + 0.15 + i * ((z1 - z0 - 0.3) / 4), 0.06, 0.08, 0.06, 'lamp.warm'))
      }
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (H - 0.5) / 2, 0], box([W, H + 0.5, D])),
    }
  },
}
