// The street cleaner of design.md D31: a waist-high utility robot that
// drives the square service lane round the Root. The client draws it where
// a function of the server time puts it (the route is the four points
// 'robot-route-0' to 'robot-route-3' in scenes/sump/SO.js), so it is never
// placed in the scene and nothing about it collides: players and the ball
// pass through it (`collision: false`).
//
// The origin is the ground under its middle and the front is +Z, as for
// every prop. About 0.8 m wide, 1.2 m long and 1.1 m to the top of its
// beacon.
//
// The body is two boxes with their upper and upright edges cut off at
// 45 degrees, so it reads as a rounded machine while staying faceted: each
// cut is a plane turned about one axis, which the sharp mesher draws
// exactly; only the little corner where three cuts meet gets bevelled, and
// that is the look we want. Under it, four small wheels, and at its front
// corners two brushes on short arms: a hub with bristles splayed out to the
// ground (thin tubes, far too fine for the grid). They do not turn: the
// robot is one baked mesh. On top, an amber beacon in `neon.amber`, an
// emissive entry, so it glows and gets a halo at night (D17). Hazard
// stripes on both bumpers, an orange band down each side, two headlights.

import { box, capsule, cylinder, halfSpace, intersect, rotateZ, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const BODY = 'plastic.white'

// A box of size [w, h, d] standing on y = 0, its four top edges and four
// upright edges cut off `cut` metres in from each face.
function faceted([w, h, d], cut, material) {
  const planes = [-1, 1].flatMap((s) => [
    halfSpace([s, 1, 0], w / 2 - cut + h, material), // a top edge along Z
    halfSpace([0, 1, s], d / 2 - cut + h, material), // a top edge along X
    ...[-1, 1].map((t) => halfSpace([s, 0, t], w / 2 + d / 2 - cut, material)), // an upright edge
  ])
  return intersect(translate([0, h / 2, 0], box([w, h, d], material)), ...planes)
}

// Hazard stripes on a bumper's face at z = `z`, facing +Z (`facing` 1) or
// -Z (-1): yellow parallelograms leaning to one side on the black bumper.
function stripes(z, facing) {
  const quads = []
  for (let i = 0; i < 6; i++) {
    const a = -0.4 + i * 0.13
    const quad = [[a, 0.2, z], [a + 0.065, 0.2, z], [a + 0.125, 0.32, z], [a + 0.06, 0.32, z]]
    quads.push(panel(facing > 0 ? quad : quad.reverse(), { material: 'hazard.yellow', doubleSided: false }))
  }
  return quads
}

// A brush under a front corner: a hub on the ground with eight bristles
// splayed out from its foot to a circle of 0.24 m on the ground.
function bristles(x, z) {
  return Array.from({ length: 8 }, (_, i) => {
    const angle = (i / 8) * Math.PI * 2
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    return tube([[x + 0.04 * c, 0.08, z + 0.04 * s], [x + 0.24 * c, 0.012, z + 0.24 * s]], 0.012, { material: 'plastic.black', sides: 3 })
  })
}

export default {
  // 2.5 cm: the beacon is 11 cm across and the bumpers 6 cm deep, and both
  // need two cells.
  cellSize: 0.025,
  collision: false,

  build() {
    // The lower body from 0.12 m up to 0.8 m, its front at z = 0.5.
    const body = translate([0, 0.12, -0.05], faceted([0.8, 0.68, 1.1], 0.1, BODY))
    // The hopper on its back half, up to 1 m.
    const hopper = translate([0, 0.78, -0.25], faceted([0.6, 0.22, 0.6], 0.08, BODY))
    const beacon = union(
      translate([0, 1.005, -0.25], cylinder(0.07, 0.05, 'metal.black')),
      translate([0, 1.06, -0.25], cylinder(0.055, 0.1, 'neon.amber')),
    )
    const bumpers = union(
      translate([0, 0.26, 0.53], box([0.84, 0.12, 0.06], 'hazard.black')),
      translate([0, 0.26, -0.63], box([0.84, 0.12, 0.06], 'hazard.black')),
    )
    const wheel = (x, z) => translate([x, 0.1, z], rotateZ(Math.PI / 2, cylinder(0.1, 0.08, 'rubber')))
    const wheels = [-0.34, 0.34].flatMap((x) => [wheel(x, 0.3), wheel(x, -0.4)])
    // The brushes: an arm from under the bumper down to a hub over each
    // front corner.
    const brushes = [-0.38, 0.38].flatMap((x) => [
      capsule([x * 0.8, 0.2, 0.45], [x, 0.14, 0.58], 0.025, 'metal.dark'),
      translate([x, 0.1, 0.58], cylinder(0.07, 0.1, 'metal.dark')),
    ])

    const thin = [...stripes(0.564, 1), ...stripes(-0.664, -1), ...bristles(-0.38, 0.58), ...bristles(0.38, 0.58)]
    // The orange band down each side, between the chamfers.
    for (const s of [-1, 1]) {
      const x = s * 0.404
      const band = [[x, 0.5, -0.5], [x, 0.5, 0.35], [x, 0.58, 0.35], [x, 0.58, -0.5]]
      thin.push(panel(s > 0 ? band.reverse() : band, { material: 'paint.orange', doubleSided: false }))
    }
    // Two headlights on the front face, at z = 0.5.
    for (const s of [-1, 1]) {
      const [x0, x1] = [s * 0.18, s * 0.28].sort((a, b) => a - b)
      thin.push(panel([[x0, 0.6, 0.504], [x1, 0.6, 0.504], [x1, 0.66, 0.504], [x0, 0.66, 0.504]], { material: 'lamp.white', doubleSided: false }))
    }

    return { tree: union(body, hopper, beacon, bumpers, ...wheels, ...brushes), thin: mergeMeshes(thin) }
  },
}
