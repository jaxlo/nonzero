// A depot golf cart: the little electric runabout that lives in the Sump's
// cart depot (scenes/sump.blockout.js, zone D: "two, in the charging bays
// against the shed, facing out"). It has to read at a glance from 8 m behind
// a running player as "a small slow thing for people", not a car: so it is
// all canopy and seat, with a big flat roof on four thin posts, a bench you
// can see straight through, small wheels and a short utility tray at the back.
//
// Size and frame: the blockout's 'golf-cart' prop kind, 1.2 m wide, 1.8 m
// tall, 2.4 m long, origin at the middle of its footprint on the ground,
// front (the windscreen and the headlights) toward +Z. The body sits on its
// wheels with no foundation: a vehicle rests on the ground, it is not built
// into it. The wheels are sunk 2 cm so they meet the floor in a line.
//
// How it is built: the solid parts (body tubs, seat, roof slab, wheels) are
// an SDF tree on a 5 cm grid, which is fine enough for 0.4 m wheels to come
// out round-ish and for the 10 cm roof to be two cells thick. What the grid
// cannot hold (the canopy posts, the steering wheel, the windscreen, lamps
// and the stripe) is thin geometry. The roof therefore floats on posts the
// mesher never sees, so the report counts it as its own component: that is
// meant.
//
// Collision is one plain box over the tub, 1.2 m tall: a player cannot climb
// it (anything over 0.7 m blocks) and the camera is not caught under the
// canopy, which nobody needs to stand under.
//
// Params: `body` (the paint of the tubs, default 'paint.teal'), `roof`
// (default 'plastic.white'), `seat` (default 'plastic.black'), `cargo` (true:
// a yellow crate in the tray).

import { box, cylinder, rotateZ, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const DEG = Math.PI / 180
const WIDTH = 1.2
const LENGTH = 2.4
const WHEEL = { radius: 0.22, width: 0.15, x: 0.48, z: 0.78 } // x, z: where each wheel's middle is
const ROOF_Y = 1.7 // underside of the roof slab; its top is 10 cm higher, at the prop kind's 1.8 m

export default {
  cellSize: 0.05,
  collisionCellSize: 0.25,

  build({ body = 'paint.teal', roof = 'plastic.white', seat = 'plastic.black', cargo = true } = {}) {
    // Four wheels, axles along X, sunk 2 cm into the ground.
    const wheelY = WHEEL.radius - 0.02
    const wheel = rotateZ(90 * DEG, cylinder(WHEEL.radius, WHEEL.width, 'rubber'))
    const hub = rotateZ(90 * DEG, cylinder(0.1, WHEEL.width + 0.05, 'metal.light'))
    const wheels = []
    for (const x of [-WHEEL.x, WHEEL.x]) {
      for (const z of [-WHEEL.z, WHEEL.z]) wheels.push(translate([x, wheelY, z], union(hub, wheel)))
    }

    // The arches every tub is cut by: a little bigger than the wheels.
    const arch = rotateZ(90 * DEG, cylinder(WHEEL.radius + 0.06, WIDTH + 0.2))
    const arches = [-WHEEL.z, WHEEL.z].map((z) => translate([0, wheelY, z], arch))

    // The floor pan along the whole cart, and the two tubs on it: a nose
    // (front cowl) and a tail (rear deck), each with its arches cut out.
    const pan = translate([0, 0.35, 0], box([1.1, 0.2, 2.2], 'metal.dark'))
    const nose = translate([0, 0.55, 0.85], box([1.1, 0.5, 0.6], body))
    const tail = translate([0, 0.55, -0.8], box([1.1, 0.5, 0.7], body))
    const tubs = subtract(union(nose, tail), ...arches)
    // Rubber bumpers across the front and back.
    const bumpers = [1.15, -1.15].map((z) => translate([0, 0.35, z], box([1.2, 0.15, 0.1], 'rubber')))

    // The bench: a cushion over a box, and a back rest; a second, rear-facing
    // seat would make it a people carrier, so the tail is a tray instead.
    const seatBox = translate([0, 0.55, -0.15], box([1.0, 0.4, 0.6], body))
    const cushion = translate([0, 0.8, -0.15], box([1.0, 0.1, 0.6], seat))
    const back = translate([0, 1.05, -0.4], box([1.0, 0.5, 0.1], seat))
    // The tray: a lip round the rear deck, open to the sky.
    const tray = subtract(translate([0, 0.875, -0.85], box([1.0, 0.15, 0.6], 'metal.galvanised')), translate([0, 0.95, -0.85], box([0.9, 0.2, 0.5])))
    const parts = [...wheels, pan, tubs, ...bumpers, seatBox, cushion, back, tray]
    if (cargo) parts.push(translate([0.1, 1.0, -0.85], box([0.5, 0.3, 0.4], 'plastic.yellow')))

    // The roof: a 10 cm slab with a lip, overhanging the posts a little.
    parts.push(translate([0, ROOF_Y + 0.05, 0.05], box([WIDTH, 0.1, 1.9], roof)))

    // Thin parts. Canopy posts from the tubs to the roof; the front pair
    // leans back with the windscreen.
    const postR = 0.025
    const thin = []
    for (const x of [-0.5, 0.5]) {
      thin.push(tube([[x, 0.8, 0.6], [x, ROOF_Y, 0.8]], postR, { material: 'metal.light', sides: 6 }))
      thin.push(tube([[x, 0.8, -0.55], [x, ROOF_Y, -0.55]], postR, { material: 'metal.light', sides: 6 }))
    }
    // Windscreen between the front posts: a 2 cm sheet of glass (a closed
    // thin box, so it is seen properly from both sides).
    thin.push(panel([[-0.5, 0.85, 0.62], [0.5, 0.85, 0.62], [0.5, ROOF_Y - 0.05, 0.79], [-0.5, ROOF_Y - 0.05, 0.79]], { material: 'glass', thickness: 0.02 }))
    // Steering column and an octagonal wheel, driver on the +X side (the
    // left, facing +Z), tilted toward the seat.
    thin.push(tube([[0.25, 0.75, 0.6], [0.25, 1.05, 0.35]], 0.02, { material: 'metal.black', sides: 4 }))
    const ring = []
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * 2 * Math.PI
      ring.push([0.25 + 0.16 * Math.cos(a), 1.06 + 0.11 * Math.sin(a), 0.34 - 0.11 * Math.sin(a)])
    }
    thin.push(tube(ring, 0.018, { material: 'metal.black', sides: 4, closedEnds: false }))
    // Headlights on the nose, tail lights on the tray, small and sharp.
    const front = 1.15 + 0.006
    for (const x of [-0.38, 0.38]) {
      thin.push(panel([[x - 0.09, 0.62, front], [x + 0.09, 0.62, front], [x + 0.09, 0.72, front], [x - 0.09, 0.72, front]], { material: 'lamp.white', doubleSided: false }))
      thin.push(panel([[x + 0.07, 0.62, -front], [x - 0.07, 0.62, -front], [x - 0.07, 0.7, -front], [x + 0.07, 0.7, -front]], { material: 'led.red', doubleSided: false }))
    }
    // A pale stripe along each flank of the tubs, under the seat, so the
    // cart reads long and low from the side.
    for (const s of [-1, 1]) {
      const x = s * 0.555
      thin.push(panel([[x, 0.45, -1.15], [x, 0.45, 1.15], [x, 0.52, 1.15], [x, 0.52, -1.15]], { material: 'paint.white', thickness: 0.01 }))
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, 0.6, 0], box([WIDTH, 1.2, LENGTH])),
    }
  },
}
