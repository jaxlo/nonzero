// The plaza's street lamp: the blockout's prop kind 'lamp-post', nominal box
// 0.3 x 5 x 0.3 m (propKinds in scenes/sump.blockout.js), front +Z.
//
// A square steel post on a concrete plinth, with an arm reaching 0.75 m
// toward +Z at the top and a hooded head over a lens that glows. Everything
// is a box square to the grid, so the mesher keeps it to a few dozen flat
// faces even on a 5 cm grid. What the grid cannot hold (the bracket stays,
// the cable taped up the post, the flyers) is thin geometry.
//
// Height and lane clearance: the head's underside is at 4.75 m, above the
// 4.5 m a lane keeps clear, so the arm may lean over a lane's edge.
//
// Seeded: the colour of the light, the neon ring a third of the way up (a
// cheap way to make every lamp a landmark at night), and a few paper flyers
// stuck to the post. `dim: true` (the pocket yard's lamp) swaps the head for
// a sodium glow and leaves off the ring.
//
// What a player bumps into is only the post: a `collisionTree` of the
// nominal 0.3 m box.

import { box, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const HEIGHT = 5

export default {
  cellSize: 0.05,
  collisionCellSize: 0.15,

  build({ dim = false } = {}, rng) {
    const light = dim ? 'lamp.sodium' : rng.pick(['lamp.warm', 'lamp.white', 'lamp.cool', 'lamp.warm'])
    const ring = dim ? null : rng.pick(['neon.cyan', 'neon.magenta', 'neon.amber', 'neon.lime', null])

    // Plinth from 0.5 m below the ground (the foundation) to 0.4 m up.
    const plinth = translate([0, -0.05, 0], box([0.3, 0.9, 0.3], 'concrete.dark'))
    const post = translate([0, HEIGHT / 2, 0], box([0.15, HEIGHT, 0.15], 'metal.dark'))
    // A service hatch on the post, a little proud of it.
    const hatch = translate([0, 0.85, 0.05], box([0.1, 0.4, 0.1], 'metal.black'))
    // The arm leaves the post toward +Z, and the head hangs off its end.
    const arm = translate([0, HEIGHT - 0.1, 0.4], box([0.1, 0.1, 0.8], 'metal.dark'))
    const head = translate([0, HEIGHT - 0.1, 0.85], box([0.3, 0.2, 0.5], 'metal.black'))
    // The lit lens is as wide and long as the hood, so its sides glow too: a
    // lamp seen from across the plaza, not only from under it, reads as lit.
    const glow = translate([0, HEIGHT - 0.25, 0.85], box([0.3, 0.1, 0.5], light))
    const parts = [plinth, post, hatch, arm, head, glow]
    if (ring) parts.push(translate([0, 2.5, 0], box([0.2, 0.15, 0.2], ring)))

    const thin = [
      // Two stays from the post up under the arm.
      tube([[0, HEIGHT - 0.8, 0.08], [0, HEIGHT - 0.15, 0.6]], 0.015, { material: 'metal', sides: 4 }),
      // A cable taped up the back of the post, into the head.
      tube([[0.06, 0, -0.09], [0.06, HEIGHT - 0.15, -0.09], [0.04, HEIGHT - 0.05, 0.1]], 0.02, { material: 'rubber', sides: 4 }),
    ]
    // A cloth banner on two short rods, hanging off the +X side from 3 to
    // 4.2 m: the post's mid-scale detail, seen from the camera's height.
    if (rng.next() < 0.6) {
      const cloth = rng.pick(['awning.red', 'awning.yellow', 'awning.teal', 'awning.purple', 'canvas'])
      thin.push(
        tube([[0.075, 4.2, 0], [0.55, 4.2, 0]], 0.012, { material: 'metal', sides: 4 }),
        tube([[0.075, 3.0, 0], [0.55, 3.0, 0]], 0.012, { material: 'metal', sides: 4 }),
        panel([[0.1, 3.02, 0], [0.53, 3.02, 0], [0.53, 4.18, 0], [0.1, 4.18, 0]], { material: cloth, thickness: 0.02 }),
      )
    }
    // Flyers pasted on the front at head height: 0 to 2 of them.
    const flyerColours = ['plastic.white', 'flower.yellow', 'paint.pink', 'paint.cream', 'tile.blue']
    const flyers = Math.floor(rng.range(0, 3))
    for (let i = 0; i < flyers; i++) {
      const y = 1.4 + i * 0.35 + rng.range(-0.05, 0.05)
      const z = 0.076 + i * 0.002
      thin.push(panel([[-0.07, y, z], [0.07, y, z], [0.07, y + 0.25, z], [-0.07, y + 0.25, z]],
        { material: rng.pick(flyerColours), doubleSided: false }))
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, HEIGHT / 2 - 0.25, 0], box([0.3, HEIGHT + 0.5, 0.3])),
    }
  },
}
