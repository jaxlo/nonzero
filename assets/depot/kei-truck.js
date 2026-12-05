// A kei truck: the tiny cab-over flatbed that does the Sump's hauling
// (scenes/sump.blockout.js, zone D: "one, parked"). It must read at a glance
// as a toy-sized work truck, not a road car: so the cab sits right over the
// front wheels with a steep raked windscreen, the wheels are small, the bed
// is a low open tray with drop sides and a cab guard, and there is an amber
// beacon on the roof and something lashed in the back.
//
// Size and frame: the blockout's 'kei-truck' prop kind, 1.5 m wide, 1.8 m
// tall (the beacon's top), 3.4 m long; origin at the middle of its
// footprint on the ground, front (the headlights) toward +Z. No foundation:
// it stands on its wheels, sunk 2 cm so they meet the floor in a line.
//
// How it is built: an SDF tree on a 5 cm grid for the solid parts (the cab
// as a box cut by one tilted plane for the windscreen, arches cut round the
// front wheels, a chassis, the bed as a box with its inside cut out). Every
// part is at least two cells thick. Glass, lamps, mirrors and the cab guard
// are thin geometry.
//
// Collision: the cab (1.7 m) and the bed with its sides (1.05 m), as two
// plain boxes. Both are too tall to step onto.
//
// Params: `body` (cab and drop sides, default 'paint.white'), `stripe` (a
// band on the doors, default 'paint.teal'), `cargo` ('crates', 'tarp' or
// 'none'; default 'crates').

import { box, cylinder, halfSpace, intersect, rotateZ, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const DEG = Math.PI / 180
const WIDTH = 1.4 // the body; the wing mirrors reach out to the prop kind's 1.5
const LENGTH = 3.4
const WHEEL = { radius: 0.25, width: 0.18, x: 0.56, front: 1.05, rear: -1.1 }
const CAB = { back: 0.3, front: 1.6, bottom: 0.45, top: 1.7 }
// The windscreen plane: solid where 0.2 y + 0.65 z <= 1.27. It passes
// through the cab's front face at y = 1.15 and its roof 0.2 m back.
const SCREEN = { normal: [0, 0.2, 0.65], offset: 1.27 }
const BED = { back: -1.7, front: 0.25, floor: 0.6, top: 1.05, wall: 0.1 }

export default {
  cellSize: 0.05,
  collisionCellSize: 0.25,

  build({ body = 'paint.white', stripe = 'paint.teal', cargo = 'crates' } = {}) {
    if (!['crates', 'tarp', 'none'].includes(cargo)) throw new Error(`depot/kei-truck: cargo is 'crates', 'tarp' or 'none', not '${cargo}'`)
    const wheelY = WHEEL.radius - 0.02
    const wheel = rotateZ(90 * DEG, cylinder(WHEEL.radius, WHEEL.width, 'rubber'))
    const hub = rotateZ(90 * DEG, cylinder(0.11, WHEEL.width + 0.04, 'metal.light'))
    const wheels = []
    for (const x of [-WHEEL.x, WHEEL.x]) {
      for (const z of [WHEEL.front, WHEEL.rear]) wheels.push(translate([x, wheelY, z], union(hub, wheel)))
    }

    // The chassis rails, the full length under everything.
    const chassis = translate([0, 0.45, -0.05], box([1.2, 0.2, 3.2], 'metal.dark'))

    // The cab: a box, the windscreen's slope cut off the top of its front,
    // and the arches of the front wheels cut out of its sides.
    const cabBox = translate([0, (CAB.bottom + CAB.top) / 2, (CAB.back + CAB.front) / 2], box([WIDTH, CAB.top - CAB.bottom, CAB.front - CAB.back], body))
    const arch = translate([0, wheelY, WHEEL.front], rotateZ(90 * DEG, cylinder(WHEEL.radius + 0.06, WIDTH + 0.2)))
    const cab = subtract(intersect(cabBox, halfSpace(SCREEN.normal, SCREEN.offset, body)), arch)
    // Bumper across the front, the bottom of the cab's face.
    const bumper = translate([0, 0.5, 1.65], box([WIDTH, 0.2, 0.1], 'metal.black'))

    // The bed: a tray with drop sides, its inside cut out.
    const bedLength = BED.front - BED.back
    const bedZ = (BED.front + BED.back) / 2
    const tray = translate([0, (BED.floor + BED.top) / 2, bedZ], box([WIDTH, BED.top - BED.floor, bedLength], body))
    const hollow = translate([0, BED.top, bedZ], box([WIDTH - 2 * BED.wall, 2 * (BED.top - BED.floor - BED.wall), bedLength - 2 * BED.wall]))
    const bed = subtract(tray, hollow)
    // Boards on the floor of the tray: a box filling the tray's own floor,
    // listed before the tray so it wins the tie for the top face's colour.
    const bedFloor = translate([0, BED.floor + BED.wall / 2, bedZ], box([WIDTH - 2 * BED.wall, BED.wall, bedLength - 2 * BED.wall], 'wood.weathered'))
    // The roof beacon, the one thing that pokes up: 10 cm of amber.
    const beacon = translate([0, CAB.top + 0.05, 0.75], box([0.2, 0.1, 0.15], 'neon.amber'))

    const parts = [...wheels, chassis, cab, bumper, bedFloor, bed, beacon]
    const floorTop = BED.floor + BED.wall
    if (cargo === 'crates') {
      // Plastic crates, two stacked and one beside, and a sack.
      parts.push(translate([0.35, floorTop + 0.15, -1.2], box([0.55, 0.3, 0.4], 'plastic.blue')))
      parts.push(translate([0.35, floorTop + 0.45, -1.2], box([0.55, 0.3, 0.4], 'plastic.red')))
      parts.push(translate([0.35, floorTop + 0.15, -0.7], box([0.55, 0.3, 0.4], 'plastic.green')))
      parts.push(translate([-0.3, floorTop + 0.15, -0.5], box([0.5, 0.3, 0.7], 'canvas')))
    } else if (cargo === 'tarp') {
      parts.push(translate([0, floorTop + 0.3, -0.75], box([1.2, 0.6, 1.6], 'tarp.blue')))
    }

    // --- Thin parts ------------------------------------------------------
    const thin = []
    // The windscreen, 1 cm proud of the cut slope; and the side windows.
    const along = (y) => (SCREEN.offset - SCREEN.normal[1] * y) / SCREEN.normal[2] // the slope's z at height y
    const out = 0.012
    const y0 = 1.2
    const y1 = 1.62
    thin.push(panel([[-0.66, y0, along(y0) + out], [0.66, y0, along(y0) + out], [0.66, y1, along(y1) + out], [-0.66, y1, along(y1) + out]], { material: 'glass.dark', thickness: 0.01 }))
    for (const s of [-1, 1]) {
      const x = s * (WIDTH / 2 + 0.006)
      thin.push(panel([[x, 1.12, 0.45], [x, 1.12, 1.25], [x, 1.6, 1.15], [x, 1.6, 0.45]], { material: 'glass.dark', thickness: 0.01 }))
      // A band of colour on each door, under the window.
      thin.push(panel([[x, 0.8, 0.45], [x, 0.8, 1.35], [x, 0.95, 1.35], [x, 0.95, 0.45]], { material: stripe, thickness: 0.01 }))
      // A wing mirror on a stalk off the front corner.
      const sx = s * (WIDTH / 2)
      thin.push(tube([[sx, 1.2, 1.45], [sx + s * 0.03, 1.25, 1.45]], 0.015, { material: 'metal.black', sides: 4 }))
      thin.push(panel([[sx + s * 0.03, 1.2, 1.45], [sx + s * 0.03, 1.2, 1.35], [sx + s * 0.03, 1.38, 1.35], [sx + s * 0.03, 1.38, 1.45]], { material: 'metal.black', thickness: 0.04 }))
    }
    // Headlights and a grille on the cab's face; tail lights at the back.
    const face = CAB.front + 0.006
    for (const x of [-0.5, 0.5]) {
      thin.push(panel([[x - 0.12, 0.8, face], [x + 0.12, 0.8, face], [x + 0.12, 0.95, face], [x - 0.12, 0.95, face]], { material: 'lamp.white', doubleSided: false }))
      thin.push(panel([[x + 0.08, 0.75, BED.back - 0.006], [x - 0.08, 0.75, BED.back - 0.006], [x - 0.08, 0.9, BED.back - 0.006], [x + 0.08, 0.9, BED.back - 0.006]], { material: 'led.red', doubleSided: false }))
    }
    thin.push(panel([[-0.3, 0.75, face], [0.3, 0.75, face], [0.3, 1.0, face], [-0.3, 1.0, face]], { material: 'metal.black', doubleSided: false }))
    // The plate on the bumper.
    thin.push(panel([[-0.17, 0.45, 1.706], [0.17, 0.45, 1.706], [0.17, 0.56, 1.706], [-0.17, 0.56, 1.706]], { material: 'paint.yellow', doubleSided: false }))
    // The cab guard: a frame of tubes at the front of the bed, a little
    // higher than the bed's sides, with three uprights.
    const gz = BED.front - 0.05
    const gx = WIDTH / 2 - 0.05
    thin.push(tube([[-gx, BED.top, gz], [-gx, 1.5, gz], [gx, 1.5, gz], [gx, BED.top, gz]], 0.025, { material: 'metal.dark', sides: 4 }))
    for (const x of [-0.25, 0.25]) thin.push(tube([[x, BED.top, gz], [x, 1.5, gz]], 0.018, { material: 'metal.dark', sides: 4 }))
    if (cargo !== 'none') {
      // Two straps over the load, from side to side.
      // Each strap at the height of the load under it: [z, top].
      const straps = cargo === 'crates' ? [[-1.2, floorTop + 0.62], [-0.6, floorTop + 0.32]] : [[-1.2, floorTop + 0.62], [-0.3, floorTop + 0.62]]
      for (const [z, top] of straps) {
        thin.push(tube([[-gx, BED.top, z], [-0.55, top, z], [0.6, top, z], [gx, BED.top, z]], 0.012, { material: 'paint.orange', sides: 4 }))
      }
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: union(
        translate([0, CAB.top / 2, (CAB.back + 1.7) / 2], box([WIDTH, CAB.top, 1.7 - CAB.back])),
        translate([0, BED.top / 2, (BED.back + CAB.back) / 2], box([WIDTH, BED.top, CAB.back - BED.back])),
      ),
    }
  },
}
