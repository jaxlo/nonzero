// B1, the stack housing: the 38 x 40 x 20 m backdrop that closes the
// north-west of the Sump (scenes/sump.blockout.js, zone B1, 'housing-facade').
//
// What it is: the kit's building shell (assets/kit/shell.js) nine storeys
// tall, with a two-storey extension stacked on the west end of its roof, and
// dressed face by face so that each face the player sees is different:
//
//   front (+Z, placed facing south over the terrace and the catwalk)
//     - the ground floor is one long run of shop bays inside the shell's
//       shop opening: rolling shutters, half-drawn shutters, a lit counter;
//     - floor 2 (7 m, beside the catwalk) has small awnings over some
//       windows, their low edge above the catwalk's headroom;
//     - floor 3 (10.5 m) has shallow "French" balconies, 0.5 m deep, so
//       nothing hangs far over the catwalk that runs along this face at 6 m;
//     - floors 4 to 8 (14 m up) carry the full balconies and the enclosed
//       add-on rooms ("pods") of stacked housing, seeded column by column:
//       railings or solid screens, pots and plants, AC units, washing racks,
//       tarps;
//     - service risers (pipes) run up between the window columns from the
//       catwalk's deck (6 m) to the parapet;
//     - vines climb the west end, where no catwalk runs in front.
//   right (+X, placed facing east into the alley's north leg)
//     - a tall advertising screen on the corner above the alley, seen from
//       the court and from the terrace;
//     - vines over the lower floors, AC units hung on the upper ones, and
//       washing lines strung across the alley to the tenement (B2) at 12 to
//       17 m, so they hang well above the 4.5 m lane and the 6 m catwalk.
//   roof (seen from the overlook and the roof garden only): the extension,
//     two water tanks on steel frames, a lift housing, antennas and dishes,
//     and a neon sign on a frame behind the south parapet, the one part of
//     the roof the court sees; all under the blockout's 40 m.
//   back and left (north and west): blind walls, the shell's windows filled
//     in (blind in _parts.js), since nobody stands where they can be seen
//     and their recesses would cost a few thousand triangles.
//
// Origin: the middle of the footprint on the ground, front +Z, as every
// asset. Place it at [21, 0, 38] with yaw 180 degrees (scenes/sump/B12.js).
//
// The building is the kit shell's solid block on the kit's 0.25 m grid, and
// everything hung on it is thin geometry (assets/blocks/_parts.js), which
// costs no bake time. It collides as the shell's plain box; nothing hung on
// it collides.

import shell from '../kit/shell.js'
import { box, cylinder, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, transformMesh, tube } from '../../src/bake/thin.js'
import { acUnit, antenna, balcony, blind, dish, flat, laundry, onFace, pod, riser, shutter, tbox, vines, windowColumns } from './_parts.js'

const W = 38
const D = 20
const FLOORS = 9
const STOREY = 3.5
const ROOF = FLOORS * STOREY // 31.5: the floor of the sunken roof
const SPACING = 3

export default {
  collisionCellSize: 0.5,

  build({ lit = 0.3 } = {}, rng) {
    if (!(lit >= 0 && lit <= 1)) throw new Error('blocks/stack: lit is a share of the windows, 0 to 1')
    const main = shell.build({
      width: W, depth: D, floors: FLOORS, walls: 'concrete.pale', trim: 'concrete.stained',
      ground: 'shop', ledges: false, lit,
    }, rng)
    // The extension on the west end of the roof (local -X): 13 x 12 m, two
    // storeys, standing in the roof well, set back from every parapet.
    const ext = shell.build({
      width: 13, depth: 12, floors: 2, walls: 'plaster.white', trim: 'concrete', ground: 'same',
      windowWidth: 2, spacing: 3, ledges: false, lit: 0.4, light: 'window.cool',
    }, rng)
    const solids = [
      main.tree,
      // The north and west faces stand against the edge of the site: blind.
      ...blind(W, D, ROOF, ['back', 'left'], 'concrete.pale'),
      translate([-11.5, ROOF, -2], ext.tree),
      ...tank([6, ROOF, -4], 1.5),
      ...tank([10.5, ROOF, 2.5], 1.25),
      translate([2, ROOF + 1.5, 5.5], box([3, 3.5, 3], 'plaster.grey')), // the lift housing (from 0.5 below the roof)
      translate([14, ROOF + 0.5, -6], box([3, 1.5, 2], 'metal.galvanised')), // a plant room box
    ]

    const columns = windowColumns(W, SPACING) // -16.5 .. 16.5
    const front = [
      ...shopBays(rng),
      ...frenchRow(columns, rng),
      ...upperBalconies(columns, rng),
      ...extraLights(columns, rng),
      vines(-19, -11, 15, rng, { proud: 0.2 }),
    ]
    // Risers in the gaps between window columns, rising out of the
    // catwalk's deck (its top is at 6 m, against this face) to the parapet.
    for (const gap of [-6, 3, 9]) front.push(riser(gap - 0.15, 5.9, ROOF + 1, rng, { pipes: 2 }))

    // The east face, seen from the alley: wall x runs from the front corner
    // (-10) to the back (+10) of this face; only -10 to +1 is seen below the
    // tenement's 28 m roof.
    const right = [
      vines(-10, 1, 11, rng, { proud: 0.2 }),
      billboard(-7.25, 14, 4.5, 14),
      ...[[-2, 17.5], [0.5, 21], [-1, 24.5], [4, 28.5], [7, 25]].map(([x, y]) => acUnit(x, y + 1.2, rng)),
      riser(-4, 0, ROOF + 1, rng, { pipes: 3 }),
    ]

    const thin = [
      ...main.thin ?? [],
      ...(ext.thin ?? []).map((m) => transformMesh(m, { translate: [-11.5, ROOF, -2] })),
      onFace('front', W, D, front),
      onFace('right', W, D, right),
      ...alleyWashing(rng),
      antenna([8, ROOF, -7], 7.5, rng),
      antenna([-15, ROOF + 7, -5], 1, rng),
      dish([12, ROOF, 7], 1),
      dish([16, ROOF, 6], 0.8),
      transformMesh(dish([0, 0, 0], 1), { yaw: Math.PI / 2, translate: [-6, ROOF + 7, 1] }),
    ]
    // Drawn last, so that the seeded draws above stay as they were.
    thin.push(roofSign(rng), onFace('front', W, D, floorTwoAwnings(columns, rng)))
    return { tree: union(...solids), thin, collisionTree: main.collisionTree }
  },
}

// A water tank on a steel frame, its feet on the roof at `at`: a 2 m drum
// raised 1.5 m on four legs. Returns SDF parts.
function tank([x, y, z], radius) {
  const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([dx, dz]) =>
    translate([x + dx * (radius - 0.5), y + 0.5, z + dz * (radius - 0.5)], box([0.5, 2, 0.5], 'metal.dark')))
  return [
    ...legs,
    translate([x, y + 1.25, z], box([2 * radius, 0.5, 2 * radius], 'rust')),
    translate([x, y + 2.75, z], cylinder(radius, 2.5, 'metal.galvanised')),
  ]
}

// The shop bays along the ground floor, inside the shell's shop opening
// (35.5 m wide, 3 m tall, its glass 0.5 m in). Piers 0.5 m wide split it into
// eight bays; each is shut, half shut or open and lit.
function shopBays(rng) {
  const parts = []
  const x0 = -17.75
  const bay = 35.5 / 8
  for (let i = 0; i < 8; i++) {
    const a = x0 + i * bay
    const b = a + bay
    if (i > 0) parts.push(tbox([a, 1.5, -0.25], [0.5, 3, 0.5], 'concrete.pale'))
    const r = rng.next()
    const colour = rng.pick(['metal.blue', 'paint.grey', 'metal.galvanised', 'paint.teal', 'rust.light'])
    if (r < 0.4) {
      parts.push(shutter(a + 0.25, b - 0.25, 0, 2.75, -0.35, colour))
    } else if (r < 0.75) {
      parts.push(shutter(a + 0.25, b - 0.25, 1.75, 2.75, -0.35, colour))
      parts.push(flat(a + 0.25, 0, b - 0.25, 1.75, -0.45, rng.pick(['window.cool', 'window.lit', 'lamp.cool'])))
    } else {
      parts.push(flat(a + 0.25, 0.9, b - 0.25, 2.75, -0.45, rng.pick(['window.warm', 'window.lit'])))
      parts.push(tbox([(a + b) / 2, 0.45, -0.3], [b - a - 0.75, 0.9, 0.3], rng.pick(['wood.pale', 'tile.white', 'plastic.red'])))
    }
    // A strip of sign over every bay, on the fascia above the opening.
    parts.push(tbox([(a + b) / 2, 3.35, 0.05], [bay - 1, 0.5, 0.1], rng.pick(['paint.red', 'paint.yellow', 'paint.white', 'paint.teal', 'metal.black'])))
  }
  return parts
}

// Floor 3: shallow balconies under the windows of a seeded half of the
// columns. Floor 3's floor line is 10.5 m.
function frenchRow(columns, rng) {
  return columns.filter(() => rng.next() < 0.5).map((x) => balcony(x, 3 * STOREY, rng, { width: 2, depth: 0.5 }))
}

// Floors 4 to 8: full balconies and pods. Each column is either empty, a
// balcony or a pod, floor by floor; now and then a balcony runs across two
// columns.
function upperBalconies(columns, rng) {
  const parts = []
  for (let floor = 4; floor < FLOORS; floor++) {
    const y = floor * STOREY
    for (let i = 0; i < columns.length; i++) {
      const r = rng.next()
      if (r < 0.15 && i + 1 < columns.length) {
        parts.push(balcony((columns[i] + columns[i + 1]) / 2, y, rng, { width: 5.5 }))
        i++
      } else if (r < 0.55) {
        parts.push(balcony(columns[i], y, rng))
      } else if (r < 0.75) {
        parts.push(pod(columns[i], y, rng))
      }
    }
  }
  return parts
}

// A few windows lit other colours than the shell's warm (a television, a
// fluorescent kitchen), on a face's grid, just in front of the shell's own
// panels.
function extraLights(columns, rng) {
  const parts = []
  for (let floor = 1; floor < FLOORS; floor++) {
    for (const x of columns) {
      if (rng.next() < 0.08) {
        const y = floor * STOREY + 1
        parts.push(flat(x - 0.75, y, x + 0.75, y + 1.5, -0.48, rng.pick(['window.tv', 'window.cool'])))
      }
    }
  }
  return parts
}

// Floor 2 (7 m) is the row a player on the catwalk looks at from a metre
// away, and the row under the balconies seen from the court: small sloping
// awnings over a seeded half of its windows. Their low edge is at 9.45 m, so
// they stay above the catwalk's headroom (its deck is at 6 m), and they stand
// only 0.4 m off the wall: the follow camera of a player on the catwalk rides
// at about 10 m, 1.25 m or less from this face, and deeper awnings filled
// its picture (camera collision ignores thin geometry).
function floorTwoAwnings(columns, rng) {
  const top = 2 * STOREY + 2.7 // just above the window's head at 9.5 m
  const colours = ['awning.red', 'awning.teal', 'awning.yellow', 'tarp.blue', 'awning.green', 'canvas', 'rust']
  const parts = []
  for (const x of columns) {
    if (rng.next() < 0.5) continue
    const w = 0.9
    parts.push(panel([[x - w, top, 0], [x + w, top, 0], [x + w, top - 0.25, 0.4], [x - w, top - 0.25, 0.4]], { material: rng.pick(colours), thickness: 0.04 }))
  }
  return parts
}

// A sign on the roof over the court: a dark board on a steel frame, 10 m
// wide, standing 1.5 m behind the south parapet (32.5 m) with its top at
// 38.5 m, its face a row of neon "glyphs" (seeded strokes) over an underline.
// It is what B1's roofline shows from the court and the overlook, and a
// light high in the night. In building coordinates.
function roofSign(rng) {
  const x = 6
  const z = D / 2 - 1.5
  const y0 = 34
  const y1 = 38.5
  const parts = [tbox([x, (y0 + y1) / 2, z], [10, y1 - y0, 0.2], 'metal.black')]
  for (const lx of [x - 4.5, x - 1.5, x + 1.5, x + 4.5]) {
    parts.push(tbox([lx, (ROOF + y0) / 2, z - 0.15], [0.15, y0 - ROOF, 0.15], 'metal.dark'))
    parts.push(tube([[lx, y0 + 1, z - 0.2], [lx, ROOF, z - 2.5]], 0.04, { material: 'metal.dark', sides: 4 }))
  }
  // Six glyphs, 1.2 x 2.4 m, of two to four strokes each.
  const glow = rng.pick(['neon.cyan', 'neon.pink', 'neon.lime'])
  for (let i = 0; i < 6; i++) {
    const gx = x - 3.75 + i * 1.5
    const gy = y0 + 1.6
    const strokes = [
      [gx - 0.5, gy, gx - 0.3, gy + 2.4], // a stem on the left or the right
      [gx - 0.6, gy + 2.2, gx + 0.6, gy + 2.4], // a top bar
      [gx - 0.6, gy + 1.1, gx + 0.6, gy + 1.3], // a middle bar
      [gx + 0.3, gy, gx + 0.5, gy + 2.4],
      [gx - 0.6, gy, gx + 0.6, gy + 0.2], // a bottom bar
    ].filter(() => rng.next() < 0.6)
    for (const [a, b, c, d] of strokes) parts.push(flat(a, b, c, d, z + 0.11, glow))
  }
  parts.push(flat(x - 4.6, y0 + 0.5, x + 4.6, y0 + 0.75, z + 0.11, 'neon.magenta'))
  return mergeMeshes(parts)
}

// A tall advertising screen on brackets: a steel frame, a pink screen, and
// neon bars across it; `x` is its middle, `y` its bottom.
function billboard(x, y, width, height) {
  const w = width / 2
  const parts = [
    tbox([x, y + height / 2, 0.35], [width + 0.3, height + 0.3, 0.2], 'metal.black'),
    flat(x - w, y, x + w, y + height, 0.46, 'screen.pink'),
  ]
  for (let i = 1; i < 6; i++) parts.push(flat(x - w * 0.7, y + i * height / 6, x + w * 0.7, y + i * height / 6 + 0.25, 0.47, i % 2 ? 'neon.white' : 'neon.cyan'))
  parts.push(flat(x - w, y - 0.3, x + w, y - 0.1, 0.47, 'neon.magenta'))
  for (let h = y + 1; h < y + height; h += 3) parts.push(tbox([x, h, 0.13], [width, 0.15, 0.25], 'metal.dark'))
  return mergeMeshes(parts)
}

// Washing lines across the alley's north leg, from this face (local x 19)
// to the tenement's west wall 4 m away (local x 23), at 12 to 17 m. In
// local coordinates the alley's north leg is local z 4 to 10.
function alleyWashing(rng) {
  return [[12.5, 9], [14, 6.5], [15.5, 8], [17, 5]].map(([y, z]) =>
    laundry([19, y, z], [23, y - rng.range(0, 0.5), z + rng.range(-0.5, 0.5)], rng, { sag: 0.35 }))
}
