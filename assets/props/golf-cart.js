// An electric utility cart: the blockout's prop kind 'golf-cart', nominal
// box 1.2 x 1.8 x 2.4 m (propKinds in scenes/sump.blockout.js), front +Z.
// Two stand in the depot's charging bays, facing out.
//
// A low chassis on four small wheels (cylinders turned about Z), a front
// cowl, a bench seat with its back, and a cargo tray behind; the roof is a
// thin panel on four thin posts, with a windscreen hung from the front pair.
// A charging lead runs from the back of the tray down to the ground, since
// both carts the blockout places are on charge.
//
// Seeded: the body and roof colours and the seat. It collides as its
// nominal box: the roof at 1.8 m is under the player's head and nobody gets
// under it.

import { box, cylinder, rotateZ, translate, union } from '../../src/bake/sdf.js'
import { cablePath, mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const W = 1.2
const H = 1.8
const D = 2.4
const WHEEL_R = 0.25

export default {
  cellSize: 0.125,
  collisionCellSize: 0.5,

  build(params, rng) {
    const body = rng.pick(['plastic.white', 'plastic.white', 'paint.cream', 'paint.teal', 'paint.lime', 'plastic.yellow'])
    const roof = rng.pick(['plastic.white', 'canvas', 'tarp.green', 'awning.teal', 'plastic.black'])
    const seat = rng.pick(['plastic.black', 'awning.red', 'wood.dark', 'plastic.blue'])

    const chassis = translate([0, 0.375, 0], box([W - 0.25, 0.25, D - 0.25], 'metal.black'))
    // The cowl over the front wheels, a footwell behind it.
    const cowl = translate([0, 0.625, 0.875], box([W, 0.5, 0.625], body))
    // The bench: a box under the seat, the cushion and the back.
    const base = translate([0, 0.5625, -0.25], box([W, 0.375, 0.5], body))
    const cushion = translate([0, 0.875, -0.25], box([W - 0.25, 0.25, 0.5], seat))
    const back = translate([0, 1.25, -0.375], box([W - 0.25, 0.5, 0.25], seat))
    // The cargo tray behind the seat, open topped.
    const tray = translate([0, 0.75, -0.875], box([W, 0.25, 0.75], body))
    const wheel = (x, z) => translate([x, WHEEL_R - 0.02, z], rotateZ(Math.PI / 2, cylinder(WHEEL_R, 0.25, 'rubber')))
    const wheels = [-1, 1].flatMap((s) => [wheel(s * (W / 2 - 0.125), 0.8), wheel(s * (W / 2 - 0.125), -0.8)])
    const parts = [chassis, cowl, base, cushion, back, tray, ...wheels]

    const thin = []
    // Four posts and the roof.
    const px = W / 2 - 0.05
    const zFront = 0.6
    const zBack = -0.95
    for (const x of [-px, px]) {
      thin.push(tube([[x, 0.875, zFront], [x, H - 0.05, zFront - 0.05]], 0.025, { material: 'metal.dark', sides: 4 }))
      thin.push(tube([[x, 0.875, zBack], [x, H - 0.05, zBack]], 0.025, { material: 'metal.dark', sides: 4 }))
    }
    thin.push(panel([[-W / 2, H - 0.03, -D / 2 + 0.1], [-W / 2, H - 0.03, zFront + 0.1], [W / 2, H - 0.03, zFront + 0.1], [W / 2, H - 0.03, -D / 2 + 0.1]], { material: roof, thickness: 0.05 }))
    // The windscreen, a tinted sheet between the front posts.
    thin.push(panel([[-px, 1.0, zFront], [px, 1.0, zFront], [px, H - 0.1, zFront - 0.05], [-px, H - 0.1, zFront - 0.05]], { material: 'glass.frosted', thickness: 0.02 }))
    // Headlights and a stripe along each side of the cowl.
    const zf = D / 2 - 0.06
    for (const s of [-1, 1]) {
      thin.push(panel([[s * 0.4 - 0.08, 0.72, zf + 0.0], [s * 0.4 + 0.08, 0.72, zf], [s * 0.4 + 0.08, 0.8, zf], [s * 0.4 - 0.08, 0.8, zf]].map(([x, y, z]) => [x, y, 0.875 + 0.3125 + 0.004]), { material: 'lamp.white', doubleSided: false }))
      const x = s * (W / 2 + 0.004)
      const q = [[x, 0.55, -1.25], [x, 0.55, 1.1875], [x, 0.65, 1.1875], [x, 0.65, -1.25]]
      thin.push(panel(s > 0 ? q.reverse() : q, { material: 'paint.orange', doubleSided: false }))
    }
    // The charging lead: from the back of the tray, sagging to the ground
    // and a little way along it.
    thin.push(tube([...cablePath([0.3, 0.8, -D / 2 + 0.1], [0.4, 0.04, -D / 2 + 0.05], 0.05, 4), [0.5, 0.04, -D / 2 + 0.02]], 0.02, { material: 'rubber', sides: 4 }))

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (H - 0.5) / 2, 0], box([W, H + 0.5, D])),
    }
  },
}
