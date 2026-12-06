// Ramp R2 and the wing it lands on: the quiet way up to the roof garden.
// scenes/sump.blockout.js, ramp 'r2' (3 m wide, 9 m up in 18 m: 26.6
// degrees, from [-27, 0, 29.5] east to [-45, 9, 29.5]) and volume
// 'b3-landing' (the wing at its top, 4 by 3 m and 9 m tall, x -49 to -45).
// They are one piece here because they are one straight walk: 18 m of
// slope, then 4 m of level landing at the garden's height, from which the
// garden opens to the north.
//
//   { asset: 'hab/r2', at: [-27, 0, 29.5], yaw: -90 * DEG }
//
// The frame is the ramp's own, like grey/ramp and kit/stairs: the origin is
// the middle of the foot, it climbs toward +Z, and x is across it. Turned
// by -90 degrees, +Z runs east and +X north, so -X (x = -1.5) is the SOUTH
// side, the one seen from the terrace, and +X is against the podium.
//
// The south side, which a player walks past at eye level:
//   - the ramp is a sloping slab (pale, 0.75 m deep on edge) over a solid
//     base, so nobody walks under it; the base is cut into recessed panels
//     between piers every 3 m, with a store-room shutter in one of them
//     and a sodium lamp on each upper pier. The panels are stained concrete
//     between pale piers: all pale, the side was the largest bright blank
//     in every view of it from the plaza;
//   - the wing has the podium's columns, deck edge and set-back wall
//     (assets/hab/_hab.js), with a roller shutter at ground level;
//   - an open railing (thin) runs the whole length, up the slope and along
//     the landing.
// The player collides with the solid ramp and wing and with a 1.1 m wall
// where the railing is, so nobody falls the 9 m to the terrace.

import { box, halfSpace, intersect, repeat, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, railing } from '../../src/bake/thin.js'
import { DECK_BOTTOM, FOUNDATION, MATERIALS, SETBACK, column, deck } from './_hab.js'

const WIDTH = 3
const RUN = 18
const RISE = 9
const LANDING = 4
const LENGTH = RUN + LANDING
const SIDE = -WIDTH / 2 // the south side, x
const TAN = RISE / RUN
const TOE = FOUNDATION / TAN // the slope carries on this far in front of the foot, buried

// Everything under the slope y = TAN * z, and under the landing.
const underSlope = (offset = 0) => halfSpace([0, 1, -TAN], offset)
// Everything over the slope lowered by `depth`.
const overSlope = (depth) => halfSpace([0, -1, TAN], depth)

export default {
  cellSize: 0.125,
  collisionCellSize: 0.125,

  build() {
    const rampBlock = translate([0, (RISE - FOUNDATION) / 2, (RUN - TOE) / 2], box([WIDTH, RISE + FOUNDATION, RUN + TOE], 'concrete.pale'))
    const ramp = intersect(rampBlock, underSlope())
    // The walked slab: the top 0.75 m of the ramp, a lighter concrete.
    const slab = intersect(rampBlock, underSlope(), overSlope(0.75), box([WIDTH, 30, 2 * RUN], 'concrete.light'))

    // Recessed panels in the south side, between piers every 3 m, from the
    // plinth (0.5 m) to 1 m under the slope.
    const panelCut = intersect(
      translate([SIDE, 10.25, 1.5], repeat('z', 3, 6, box([1, 19.5, 2.25]))),
      underSlope(-1),
    )
    // A store room under the ramp: a shutter in the panel at z 9.75 to 11.25.
    const shutterCut = translate([SIDE, 1.25, 10.5], box([1, 3, 1.5]))
    const shutter = translate([SIDE + 0.5, 1.25, 10.5], box([0.25, 2.5, 1.5], MATERIALS.shutter))
    // The panels' backs, stained: the cut goes 0.5 m in and a 0.25 m fill
    // (two cells of the grid, so the mesher keeps it) takes back the inner
    // half, leaving a 0.25 m recess. Clear of the shutter's opening.
    const panelBack = intersect(
      translate([SIDE + 0.375, 10.25, 1.5], repeat('z', 3, 6, box([0.25, 19.5, 2.25], 'concrete.stained'))),
      underSlope(-1),
    )
    const base = union(subtract(ramp, panelCut, shutterCut), subtract(panelBack, shutterCut))

    // The wing: columns at its two corners, set-back wall between them with
    // a roller shutter and a window, and the deck on top (level with the
    // garden at +9).
    const wingZ = RUN + LANDING / 2
    const wallHeight = DECK_BOTTOM + FOUNDATION
    const wingWall = translate([SETBACK / 2, wallHeight / 2 - FOUNDATION, wingZ], box([WIDTH - SETBACK, wallHeight, LANDING], MATERIALS.wall))
    const wingCuts = [
      translate([SIDE + SETBACK, 1.25, wingZ], box([1, 3.5, 1.75])), // door, from below the ground to 3 m
      translate([SIDE + SETBACK, 5.875, wingZ], box([1, 2.25, 1.75])), // window
    ]
    const wingInside = [
      translate([SIDE + SETBACK + 0.375, 1.25, wingZ], box([0.25, 3.5, 1.75], MATERIALS.shutter)),
      translate([SIDE + SETBACK + 0.375, 5.875, wingZ], box([0.25, 2.25, 1.75], MATERIALS.glass)),
      translate([SIDE + SETBACK / 2, 3.125, wingZ], box([SETBACK, 0.25, 2.25], 'metal.dark')), // hood over the door
      translate([SIDE + 0.125, 2.875, wingZ], box([0.25, 0.25, 1], MATERIALS.lamp)), // a strip light under its lip
    ]
    const wing = union(
      translate([0, 0, wingZ], deck(WIDTH, LANDING)),
      intersect(
        union(column(SIDE + 0.5, RUN + 0.5, 'z'), column(SIDE + 0.5, LENGTH - 0.5, 'z')),
        translate([0, 5, wingZ], box([WIDTH, 12, LANDING])),
      ),
      ...wingInside,
      subtract(wingWall, ...wingCuts),
    )

    const tree = union(slab, shutter, base, wing)

    // The railing along the south edge, up the slope and along the landing.
    const edge = SIDE + 0.125
    const rail = railing([[edge, 0, 0], [edge, RISE, RUN], [edge, RISE, LENGTH]], { material: 'steel.painted', spacing: 1.5, rails: 3, radius: 0.03 })
    // Moss and stain along the foot of the south side.
    const moss = [[0.5, 4], [7, 9.5], [12.5, 16], [19, 21]].map(([z0, z1]) =>
      panel([[SIDE - 0.03, -0.1, z1], [SIDE - 0.03, -0.1, z0], [SIDE - 0.03, 0.4, z0 + 0.25], [SIDE - 0.03, 0.4, z1 - 0.25]], { material: 'moss.wet', thickness: 0.02 }))
    // A sodium lamp on each pier, tucked a metre under the slope, under a
    // small dark hood: at night a row of amber points climbs the ramp, the
    // one thing that draws its line from the court. Thin slabs (too small
    // for the grid); the first pier, at ankle height, has none.
    const lamps = [6, 9, 12, 15].flatMap((z) => {
      const top = TAN * z - 1
      const face = (x, y0, y1, half) => [[x, y0, z + half], [x, y0, z - half], [x, y1, z - half], [x, y1, z + half]]
      return [
        panel(face(SIDE - 0.05, top - 0.25, top, 0.25), { material: 'lamp.sodium', thickness: 0.1 }),
        panel(face(SIDE - 0.1, top, top + 0.1, 0.35), { material: 'metal.dark', thickness: 0.2 }),
      ]
    })

    // Collision: the ramp and the wing as solids, and a 1.1 m wall 0.25 m
    // thick where the railing is. The wall starts where the railing does,
    // at the foot (z = 0): carried on over the buried toe it was an unseen
    // kerb 0.6 m tall on the terrace, a metre short of the first post.
    const solid = union(
      intersect(rampBlock, underSlope()),
      translate([0, (RISE - FOUNDATION) / 2, wingZ], box([WIDTH, RISE + FOUNDATION, LANDING])),
    )
    const railWall = intersect(
      translate([SIDE + 0.125, (RISE + 1.1 - FOUNDATION) / 2, LENGTH / 2], box([0.25, RISE + 1.1 + FOUNDATION, LENGTH])),
      underSlope(1.1),
    )

    return { tree, thin: mergeMeshes([rail, ...moss, ...lamps]), collisionTree: union(solid, railWall) }
  },
}
