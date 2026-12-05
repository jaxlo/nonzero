// The podium of the hab block (B3): a 9 m building whose roof is the garden.
// scenes/sump.blockout.js, volume 'b3-podium': 25 by 10 m, 9 m tall, x -49
// to -24 and z 31 to 41 in the Sump. Placed with yaw 0 at its centre.
//
//   { asset: 'hab/podium', at: [-36.5, 0, 36], yaw: 0 }
//
// Two faces are seen, and both are built here:
//   - the WEST face (+X, x = +12.5 here) is the east wall of the pocket
//     yard: the vending shrine stands against its south bay, a service door
//     is in its north bay, and the catwalk's stairs land on its top edge, on
//     a corbel that shows they rest on the podium;
//   - the SOUTH face (-Z, z = -5) runs behind ramp R2, which climbs east from
//     x = +9.5 here (world -27) to the top at x = -8.5 (world -45). Below the
//     ramp's slope the wall is flush, so there is no slot between ramp and
//     wall; above it the wall is set back in the deck's shadow. The bit west
//     of the ramp's foot is a 2 m nook with a roller shutter.
// The east face is against the site wall and the north one against the
// tower, so they are plain.
//
// The structure (assets/hab/_hab.js): columns with stepped capitals carry a
// 1.25 m deck, and the walls stand 0.5 m back between them. Vines hang off
// the deck edge (thin geometry, never collided with); over the ramp they
// are a fringe of at most 1.5 m, clear of the camera that follows a player
// up it.
//
// The player collides with a plain box of the whole footprint (12
// triangles): nothing on the facade can be climbed or snagged on.

import { box, halfSpace, intersect, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'
import { COLUMN, DECK_BOTTOM, DECK_TOP, FOUNDATION, MATERIALS, SETBACK, column, deck, vines } from './_hab.js'

const WIDTH = 25 // along x
const DEPTH = 10 // along z
const HALF_W = WIDTH / 2
const HALF_D = DEPTH / 2

// Ramp R2 in this frame: its surface is at y = (RAMP_FOOT - x) / 2 between
// RAMP_FOOT and RAMP_TOP (9 m in 18 m), and the landing wing is east of it.
const RAMP_FOOT = 9.5
const RAMP_TOP = -8.5
// Vines over the ramp are only a fringe this long under the deck's top. The
// camera rides 8 m behind and 3 m over a player climbing R2, so it is 7 m
// over the ramp below it and 1.5 m from this face: longer strips filled a
// third of the picture all the way up (seen in a scripted climb).
const RAMP_FRINGE = 1.5
const rampY = (x) => (x > RAMP_FOOT ? -Infinity : x < RAMP_TOP ? DECK_TOP : (RAMP_FOOT - x) / 2)
// The floor `vines` keeps strips above: none over the landing wing (it would
// hide them), a fringe over the slope, free east of the foot.
const vineFloor = (x) => (x > RAMP_FOOT ? -Infinity : x < RAMP_TOP ? Infinity : DECK_TOP - RAMP_FRINGE)

// Windows, as [face, centre along the face, bottom, width, height]. Face 's'
// is the south face (along x), 'w' the west face (along z).
const UPPER = { bottom: 4.75, height: 2.25 }
const WINDOWS = [
  ...[-9, -3, 3, 9].flatMap((bay) => [bay - 1.25, bay + 1.25]).map((x) => ['s', x, UPPER.bottom, 1.75, UPPER.height]),
  ['w', -1.75, UPPER.bottom, 3.5, UPPER.height],
  ['w', 2.75, UPPER.bottom, 1.5, UPPER.height],
  // A high strip on the ground floor of each bay, a store room's light,
  // except over the shutter in the nook, where a sign hangs instead.
  ...[-9, -3, 3].map((x) => ['s', x, 3, 3.5, 0.75]),
  ['w', -1.75, 3, 3.5, 0.75],
]
// Service doors: the west one into the yard, the south one in the nook.
const DOORS = [
  { face: 'w', at: 2.75, width: 1.5, height: 2.5, material: MATERIALS.door },
  { face: 's', at: 10.5, width: 1.5, height: 2.5, material: MATERIALS.shutter },
]

// A box on a face: `along` and `width` along the face, from `inset0` to
// `inset1` metres in from the footprint's edge, y from `y0` to `y1`.
function onFace(face, along, width, y0, y1, inset0, inset1, material) {
  const thick = inset1 - inset0
  const mid = (inset0 + inset1) / 2
  return face === 's'
    ? translate([along, (y0 + y1) / 2, -HALF_D + mid], box([width, y1 - y0, thick], material))
    : translate([HALF_W - mid, (y0 + y1) / 2, along], box([thick, y1 - y0, width], material))
}

export default {
  collisionCellSize: 0.5,

  build(params, rng) {
    const wallHeight = DECK_BOTTOM + FOUNDATION
    const wallY = wallHeight / 2 - FOUNDATION
    // The glass core, the set-back wall in front of it, a stained plinth.
    const core = translate([0, wallY, 0], box([WIDTH - 2, wallHeight, DEPTH - 2], MATERIALS.glass))
    const wall = translate([0, wallY, 0], box([WIDTH - 2 * SETBACK, wallHeight, DEPTH - 2 * SETBACK], MATERIALS.wall))
    const plinth = translate([0, 0.125, 0], box([WIDTH - 2 * SETBACK, 1.25, DEPTH - 2 * SETBACK], MATERIALS.plinth))
    // Cutters reach from outside the wall to 0.25 m past the glass.
    const cuts = [
      ...WINDOWS.map(([face, at, bottom, width, height]) => onFace(face, at, width, bottom, bottom + height, 0, 1.25)),
      ...DOORS.map(({ face, at, width, height }) => onFace(face, at, width, -1, height, 0, 1.25)),
    ]
    const walls = subtract(union(plinth, wall), ...cuts)
    // Door leaves 0.25 m inside the wall face, and a hood over each.
    const doors = DOORS.flatMap(({ face, at, width, height, material }) => [
      onFace(face, at, width, -0.5, height, 0.75, 1.25, material),
      onFace(face, at, width + 0.5, height + 0.25, height + 0.75, 0, 0.5, 'metal.dark'),
    ])

    // Columns along the south face and the west face, capitals clipped to
    // the footprint at the corners.
    const columns = [
      ...[-12, -6, 0, 6, 12].map((x) => column(x, -HALF_D + COLUMN / 2, 'x')),
      ...[-4.5, 1, 4.5].map((z) => column(HALF_W - COLUMN / 2, z, 'z')),
    ]
    const frame = intersect(union(...columns), translate([0, 5, 0], box([WIDTH, 12, DEPTH])))

    // Below ramp R2 the south wall is flush with the columns: a solid strip
    // cut off along the ramp's slope (y <= (RAMP_FOOT - x) / 2).
    const behindRamp = intersect(
      translate([0, wallY, -HALF_D + 0.75], box([WIDTH, wallHeight, 1.5], MATERIALS.plinth)),
      halfSpace([0.5, 1, 0], RAMP_FOOT / 2),
    )

    // The corbel on the west face that the catwalk's stairs rest on (they
    // arrive at world z 36.5 to 39, here z 0.5 to 3, underside at +5.75).
    const corbel = union(
      translate([HALF_W, 5.375, 1.75], box([1, 0.75, 2.5], MATERIALS.column)),
      translate([HALF_W - 0.125, 4.75, 1.75], box([0.75, 0.5, 2.5], MATERIALS.column)),
    )

    const tree = union(deck(WIDTH, DEPTH), frame, behindRamp, corbel, ...doors, walls, core)

    // Thin: lit windows, lamps, downpipes, vines.
    const lit = []
    for (const [face, at, bottom, width, height] of WINDOWS) {
      // Only the south face has lit windows: the pocket yard on the west is
      // meant to be lit by its vending machines.
      if (rng.next() > 0.35 || face !== 's') continue
      const inset = 1 - 0.01
      const [x0, x1] = [at - width / 2, at + width / 2]
      const quad = face === 's'
        ? [[x1, bottom, -HALF_D + inset], [x0, bottom, -HALF_D + inset], [x0, bottom + height, -HALF_D + inset], [x1, bottom + height, -HALF_D + inset]]
        : [[HALF_W - inset, bottom, x1], [HALF_W - inset, bottom, x0], [HALF_W - inset, bottom + height, x0], [HALF_W - inset, bottom + height, x1]]
      // Anything below the ramp's slope is buried in the wall behind it.
      if (face === 's' && bottom < rampY(at) + 0.25) continue
      lit.push(panel(quad, { material: 'window.warm', doubleSided: false }))
    }
    // A lamp under each hood: too small for the grid, so a thin slab.
    const lamps = DOORS.map(({ face, at, height }) => {
      const [y0, y1, out] = [height + 0.05, height + 0.25, SETBACK - 0.15]
      const quad = face === 's'
        ? [[at + 0.3, y0, -HALF_D + out], [at - 0.3, y0, -HALF_D + out], [at - 0.3, y1, -HALF_D + out], [at + 0.3, y1, -HALF_D + out]]
        : [[HALF_W - out, y0, at + 0.3], [HALF_W - out, y0, at - 0.3], [HALF_W - out, y1, at - 0.3], [HALF_W - out, y1, at + 0.3]]
      return panel(quad, { material: MATERIALS.lamp, thickness: 0.1 })
    })
    const pipes = [
      tube([[HALF_W - SETBACK - 0.15, DECK_BOTTOM, 0.15], [HALF_W - SETBACK - 0.15, 0.3, 0.15], [HALF_W - SETBACK + 0.2, 0.15, 0.15]], 0.1, { material: 'copper.patina' }),
      tube([[6.85, DECK_BOTTOM, -HALF_D + SETBACK + 0.15], [6.85, rampY(6.85) - 0.2, -HALF_D + SETBACK + 0.15]], 0.1, { material: 'copper.patina' }),
    ]
    const hanging = [
      ...vines({ spans: [[-HALF_W, HALF_W]], face: (u, y) => [u, y, -HALF_D - 0.05], rng, floor: vineFloor, clearance: 0, longest: 4.5 }),
      ...vines({ spans: [[-HALF_D, 0.25], [3.25, HALF_D]], face: (u, y) => [HALF_W + 0.05, y, u], rng, longest: 4.5 }),
    ]

    return {
      tree,
      thin: mergeMeshes([...lit, ...lamps, ...pipes, ...hanging]),
      collisionTree: translate([0, (DECK_TOP - FOUNDATION) / 2, 0], box([WIDTH, DECK_TOP + FOUNDATION, DEPTH])),
    }
  },
}
