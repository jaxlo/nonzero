// B2's front block: a five-storey tenement, 12 x 20 x 7 m, on the terrace
// between the alley's two legs (scenes/sump.blockout.js, zone B2,
// 'tenement-front'). Lower and older than the stack housing beside it, and
// the one building whose every face is seen, so every face is different:
//
//   front (+Z, placed facing south over the terrace)
//     a shop on the ground floor with two shutters, then old balconies with
//     painted-steel railings and clutter from 7 m up (a metre over the
//     terrace, so 7 m clears the 6 m roof rule), and cornices.
//   right (+X, placed facing east into the pocket yard)
//     a fire escape from 7 m to the top floor that no door opens on, its
//     drop ladder pulled up, a caged bulb over each landing, and vines from
//     the ground.
//   left (-X, placed facing west into the alley's north leg, with the
//     catwalk against it at 6 m)
//     kept flat: vines to above the catwalk, a pipe riser, a neon sign at
//     9 m over the catwalk.
//   back (-Z, placed facing north into the alley's east leg)
//     grilles on the lower windows, a riser, and washing lines strung across
//     the leg to the rear block at 12 to 16 m.
//   roof: a tin shack, a water tank on stilts, pots, an antenna.
//
// Origin: the middle of the footprint on the ground, front +Z. Place it at
// [-8, 0, 31.5] with yaw 180 degrees (scenes/sump/B12.js).
//
// The walls are the kit shell (assets/kit/shell.js) without its ledges,
// which would stick out over the lane and the catwalk at 3.5 and 7 m: the
// cornices here start at 10.5 m instead, as thin boxes. Everything hung on
// the walls is thin geometry (assets/blocks/_parts.js), and the block
// collides as the shell's plain box.

import shell from '../kit/shell.js'
import { box, cylinder, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes } from '../../src/bake/thin.js'
import { acUnit, antenna, balcony, band, fireEscape, grille, laundry, onFace, riser, shutter, tbox, vines, windowColumns } from './_parts.js'

const W = 12
const D = 7
const FLOORS = 5
const STOREY = 3.5
const ROOF = FLOORS * STOREY // 17.5
const SPACING = 2.5
const OLD_RAIL = { rail: 'steel.painted', slab: 'concrete', screens: ['plaster.cream', 'paint.teal', 'rust'] }

export default {
  collisionCellSize: 0.5,

  build({ walls = 'plaster.pink' } = {}, rng) {
    const { tree, thin, collisionTree } = shell.build({
      width: W, depth: D, floors: FLOORS, walls, trim: 'concrete.stained',
      windowWidth: 1, windowHeight: 1.5, spacing: SPACING, ground: 'shop', ledges: false, lit: 0.35,
    }, rng)
    const roof = [
      // The shack: a tin box in the roof well, with a dark door.
      translate([-3, ROOF + 1, -1], box([3.5, 3, 3], 'metal.galvanised')),
      translate([-3, ROOF + 0.75, 0.5], box([1, 2.5, 0.5], 'void')),
      // A water tank on four stilts.
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dz]) => translate([2.5 + dx * 0.75, ROOF + 0.5, -0.5 + dz * 0.75], box([0.5, 2, 0.5], 'wood.weathered'))),
      translate([2.5, ROOF + 1.25, -0.5], box([2.5, 0.5, 2.5], 'wood.weathered')),
      translate([2.5, ROOF + 2.25, -0.5], cylinder(1.25, 1.5, 'plastic.blue')),
    ]

    const across = windowColumns(W, SPACING) // -3.75 .. 3.75
    const cornices = (length) => [10.5, 14, ROOF + 1].map((y, i) => band(length, y - 0.15, { proud: i === 2 ? 0.375 : 0.25, height: i === 2 ? 0.5 : 0.3 }))

    const front = [
      ...cornices(W),
      shutter(-4.75, -0.5, 0, 2.75, -0.35, 'metal.blue'),
      shutter(0.5, 4.75, 1.5, 2.75, -0.35, 'paint.grey'),
      tbox([2.6, 0.75, -0.4], [4, 1.5, 0.1], 'window.lit'),
      tbox([0, 1.5, -0.25], [1, 3, 0.5], walls),
      tbox([0, 3.4, 0.05], [9.5, 0.6, 0.1], 'paint.teal'),
    ]
    for (let floor = 2; floor < FLOORS; floor++) {
      // Two balconies a floor, each over two window columns, or one of them
      // left bare.
      for (const x of [-2.5, 2.5]) if (rng.next() < 0.8) front.push(balcony(x, floor * STOREY, rng, { width: 4.5, ...OLD_RAIL }))
    }

    const right = [
      ...cornices(D),
      fireEscape(0, 2 * STOREY, 4 * STOREY, { width: 4.5 }),
      vines(-3.5, 3.5, 6, rng, { proud: 0.25 }),
      // A caged bulb over each landing, between its two windows: the only
      // light in the yard at night besides the shrine.
      ...[2, 3, 4].map((floor) => bulb(0, floor * STOREY + 2.6)),
    ]

    const left = [
      ...cornices(D),
      vines(-3.5, 3.5, 9, rng, { proud: 0.2 }),
      riser(2.75, 0, ROOF + 1, rng, { pipes: 2 }),
      sign(0, 9.25, 1.5, 0.8, 'neon.cyan'),
    ]

    const back = [
      ...cornices(W),
      ...across.map((x) => grille(x, STOREY + 1.75, 1.2, 1.7)),
      riser(-5, 0, ROOF + 1, rng, { pipes: 3 }),
      vines(2.5, 6, 8, rng, { proud: 0.2 }),
      acUnit(-1.25, 12.5, rng),
      acUnit(3.75, 16, rng),
    ]
    // Washing across the east leg to the rear block, 4 m to the north: in
    // local coordinates from the back face (z = -3.5) to z = -7.5.
    const washing = [[-4, 12.5], [-1, 14], [2.5, 13], [5, 15.5]].map(([x, y]) =>
      laundry([x, y, -D / 2], [x + rng.range(-0.5, 0.5), y - rng.range(0, 0.5), -D / 2 - 4], rng, { sag: 0.3 }))
    const roofThin = [antenna([4.5, ROOF, 2], 4, rng)]
    for (const x of [-5, -4.25, 0.25, 1]) roofThin.push(tbox([x, ROOF + 0.25, 3], [0.5, 0.5, 0.5], 'soil.red'), tbox([x, ROOF + 0.9, 3], [0.7, 0.8, 0.6], rng.pick(['leaf', 'leaf.lime', 'fern'])))

    return {
      tree: union(tree, ...roof),
      thin: [
        ...thin ?? [],
        onFace('front', W, D, front),
        onFace('right', W, D, right),
        onFace('left', W, D, left),
        onFace('back', W, D, back),
        ...washing,
        ...roofThin,
      ],
      collisionTree,
    }
  },
}

// A small flat neon sign in a frame, centred at (x, y) on the wall.
function sign(x, y, w, h, glow) {
  return mergeMeshes([
    tbox([x, y, 0.05], [w + 0.15, h + 0.15, 0.1], 'metal.black'),
    tbox([x, y, 0.12], [w, h, 0.04], glow),
    tbox([x, y, 0.15], [w * 0.6, 0.08, 0.02], 'neon.white'),
  ])
}

// A bare bulb under a small shade on a bracket, at (x, y) on the wall.
function bulb(x, y) {
  return mergeMeshes([
    tbox([x, y + 0.3, 0.2], [0.06, 0.06, 0.4], 'metal.dark'),
    tbox([x, y + 0.24, 0.35], [0.5, 0.06, 0.45], 'metal.dark'),
    tbox([x, y, 0.35], [0.3, 0.42, 0.3], 'lamp.warm'),
  ])
}
