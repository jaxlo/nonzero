// B2's rear block: a seven-storey brick tenement, 26 x 28 x 9 m, closing the
// north end of the alley and the pocket yard (scenes/sump.blockout.js, zone
// B2, 'tenement-rear'). Only its front is seen, from the alley's east leg,
// from the catwalk that runs along it at 6 m, from the yard, and over the
// front block from the court, so only the front is dressed:
//
//   - floors 0 and 1: barred windows (grilles), the old brick at eye level;
//   - floors 2 and 3, beside the catwalk: kept flat (the deck runs against
//     this wall), AC units hung above head height, pipe risers, vines over
//     the part that faces the yard;
//   - floors 4 to 6, from 14 m: balconies and add-on rooms, laundry;
//   - cornices at 14 and 21 m and round the roof (none lower: they would
//     overhang the lane and the catwalk);
//   - the roof: a big sign on a steel frame facing south, seen from the
//     court above the front block, two water tanks and an antenna.
//
// The blank strip at the east end of this face (local x -13 to -10.75, the
// last window is 0.75 m clear of it) is where the alley's ladder that goes
// nowhere ends (blockout prop note, zone A1: at world x = 1).
//
// Origin: the middle of the footprint on the ground, front +Z. Place it at
// [-11, 0, 43.5] with yaw 180 degrees (scenes/sump/B12.js).
//
// Walls: the kit shell without ledges, collides as its plain box; the
// dressing is thin geometry (assets/blocks/_parts.js).

import shell from '../kit/shell.js'
import { box, cylinder, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, tube } from '../../src/bake/thin.js'
import { acUnit, antenna, balcony, band, blind, dish, grille, onFace, pod, riser, tbox, vines, windowColumns } from './_parts.js'

const W = 26
const D = 9
const FLOORS = 7
const STOREY = 3.5
const ROOF = FLOORS * STOREY // 24.5
const SPACING = 2.5
const OLD = { rail: 'steel.painted', slab: 'concrete', screens: ['plaster.cream', 'paint.teal', 'rust', 'plywood'] }

export default {
  collisionCellSize: 0.5,

  build({ walls = 'brick' } = {}, rng) {
    const { tree, thin, collisionTree } = shell.build({
      width: W, depth: D, floors: FLOORS, walls, trim: 'stone.dark',
      windowWidth: 1, windowHeight: 1.5, spacing: SPACING, ground: 'same', ledges: false, lit: 0.3,
    }, rng)
    const roof = [
      // The back and the two ends touch B1, B3 and the site's edge: blind.
      ...blind(W, D, ROOF, ['back', 'left', 'right'], walls),
      ...tank([-6, ROOF, -1.5], 1.25, 'metal.galvanised'),
      ...tank([-9.5, ROOF, -1], 1, 'plastic.white'),
      translate([7, ROOF + 1, -1.5], box([4, 3, 3], 'concrete.stained')), // the stair head
    ]

    const columns = windowColumns(W, SPACING) // -10 .. 10
    const front = [
      band(W, 14 - 0.15),
      band(W, 21 - 0.15),
      band(W, ROOF + 0.75, { height: 0.5, proud: 0.375, material: 'stone.dark' }),
      ...columns.flatMap((x) => [grille(x, 1.75, 1.2, 1.7), grille(x, STOREY + 1.75, 1.2, 1.7)]),
      riser(-6.4, 0, ROOF + 1, rng, { pipes: 3 }),
      riser(5.1, 0, ROOF + 1, rng, { pipes: 2 }),
      vines(3, 13, 11, rng, { proud: 0.25 }), // the face of the yard
      ...[-8.75, -3.75, 1.25, 3.75].map((x, i) => acUnit(x, 9.5 + (i % 2) * 3.5, rng)),
    ]
    for (let floor = 4; floor < FLOORS; floor++) {
      for (let i = 0; i < columns.length; i++) {
        const r = rng.next()
        if (r < 0.2 && i + 1 < columns.length) {
          front.push(balcony((columns[i] + columns[i + 1]) / 2, floor * STOREY, rng, { width: 4.5, ...OLD }))
          i++
        } else if (r < 0.45) {
          front.push(balcony(columns[i], floor * STOREY, rng, { width: 2, ...OLD }))
        } else if (r < 0.6) {
          front.push(pod(columns[i], floor * STOREY, rng, { width: 2, walls: ['metal.blue', 'plywood', 'plaster.cream', 'rust'] }))
        }
      }
    }
    return {
      tree: union(tree, ...roof),
      thin: [
        ...thin ?? [],
        onFace('front', W, D, front),
        roofSign([0, ROOF, 2.5], rng),
        antenna([10, ROOF, 1], 3, rng),
        dish([-2, ROOF, 3], 0.9),
      ],
      collisionTree,
    }
  },
}

// A water tank on a low steel frame, its feet in the roof well at `at`.
function tank([x, y, z], radius, material) {
  return [
    translate([x, y + 0.25, z], box([2 * radius + 0.5, 1.5, 2 * radius + 0.5], 'metal.dark')),
    translate([x, y + 2, z], cylinder(radius, 2, material)),
  ]
}

// The roof sign: a lit panel 9 m wide and 2 m tall on a lattice of steel,
// standing on the roof near its front and facing +Z (south when placed), so
// it shows over the front block from the court.
function roofSign([x, y, z], rng) {
  const w = 4.5
  const bottom = y + 1.25
  const top = bottom + 2
  const parts = [tbox([x, (bottom + top) / 2, z], [2 * w + 0.3, top - bottom + 0.3, 0.15], 'metal.black')]
  parts.push(tbox([x, (bottom + top) / 2, z + 0.1], [2 * w, top - bottom, 0.04], 'neon.amber'))
  // "Lettering": dark blocks on the glow, seeded in width.
  let lx = x - w + 0.4
  while (lx < x + w - 1) {
    const lw = rng.range(0.4, 0.9)
    parts.push(tbox([lx + lw / 2, (bottom + top) / 2, z + 0.13], [lw, 1.3, 0.02], 'metal.black'))
    lx += lw + rng.range(0.2, 0.5)
  }
  for (const px of [-w + 0.5, -w / 3, w / 3, w - 0.5]) {
    parts.push(tube([[x + px, y - 0.25, z - 0.2], [x + px, top, z - 0.2]], 0.06, { material: 'metal.dark', sides: 4 }))
    parts.push(tube([[x + px, y - 0.25, z - 1.5], [x + px, bottom + 0.5, z - 0.2]], 0.04, { material: 'metal.dark', sides: 4 }))
  }
  return mergeMeshes(parts)
}
