// The pipe run along the foot of a trench wall (scenes/sump.blockout.js,
// zone T, 'pipe-run': 0.6 by 0.6 m, the length of the floor).
//
//   { asset: 'trench/pipes', at: [-5, -3, 18], yaw: 0, params: { length: 64 } }
//
// The wall is the plane z = 0 and the pipes lie along X in front of it, from
// x = -length/2 to +length/2; the origin is the middle of the run on the
// trench floor. At each end (where the floor meets a ramp) every pipe turns
// up the wall and goes into it just under the coping, a little short of the
// one before, so they climb side by side.
//
// Pipes are tubes (src/bake/thin.js), seeded in radius and material, on
// concrete saddles every `saddleSpacing` metres and with a steel strap over
// them at each saddle, and a small marker light on the wall above each
// saddle (`glow`). The pipes collide with nothing, so the asset adds a
// plain box 0.6 m deep along the run (`collisionTree`): the player is kept
// out of the pipes instead of walking through them. Its top is the top of
// the pipes (0.65 m, the small pipe's highest point), still well above what
// reads as a step. It used to be 0.9 m: a player who dropped off the rim by
// the wall stood on an invisible ledge 0.3 m above the drawn pipes. Nothing
// of it reaches past 0.6 m from the wall, so the middle 4 m of the 6 m
// trench stays clear.

import { box, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'
import { decal } from './_decal.js'

const DEPTH = 0.6 // how far the run reaches out from the wall
const LAMP = 0.15 // how far a marker light's box stands off the wall
const TOP = 0.65 // the collision's top: the small pipe on top reaches 0.55 + 0.09 m

export default {
  cellSize: 0.125,
  collisionCellSize: 0.25,

  build({ length = 64, height = 3, saddleSpacing = 4, glow = 'neon.cyan', materials = ['metal', 'rust', 'copper.patina', 'metal.dark', 'steel.painted'] } = {}, rng) {
    if (!(length >= 4 && height >= 1)) throw new Error('trench/pipes: length must be 4 m or more and height 1 m or more')
    // Two big pipes side by side on the saddles, a smaller one on top.
    const pipes = [
      { r: rng.range(0.13, 0.16), y: 0.3, z: 0.2 },
      { r: rng.range(0.11, 0.14), y: 0.3, z: 0.45 },
      { r: rng.range(0.06, 0.09), y: 0.55, z: 0.3 },
    ]
    const half = length / 2
    const thin = pipes.map((p, i) => {
      const material = rng.pick(materials)
      // Turn up the wall at both ends, further in for the pipes further out,
      // then back into the wall under the coping (not over the rim: the
      // ground behind it is the alley's lane, which must stay empty).
      const inset = 0.25 + i * 0.35
      const up = (x) => [[x, height - 0.6, p.z], [x, height - 0.6, -0.4]]
      const path = [
        ...up(-half + inset).reverse(),
        [-half + inset, p.y, p.z],
        [half - inset, p.y, p.z],
        ...up(half - inset),
      ]
      return tube(path, p.r, { material, sides: 8 })
    })

    // Saddles: a concrete block under the two big pipes, and a strap over
    // all three. Kept off the ends, where the pipes turn up.
    const saddles = []
    const count = Math.max(1, Math.round((length - 2) / saddleSpacing))
    for (let i = 0; i <= count; i++) {
      const x = -half + 1 + (i * (length - 2)) / count
      saddles.push(translate([x, -0.0625, 0.3125], box([0.25, 0.625, 0.625], 'concrete.stained')))
      thin.push(panel([[x - 0.04, 0.12, DEPTH], [x + 0.04, 0.12, DEPTH], [x + 0.04, 0.72, 0.02], [x - 0.04, 0.72, 0.02]], { material: 'metal.dark', thickness: 0.02 }))
      // A marker light over each saddle: a glowing slot in a small steel
      // box on the wall, just above the pipes. The box stands on the wall
      // itself and reaches 0.025 m past the face of trench/wall's plinth
      // (0.125 m proud), so it sits on the plinth where there is one and
      // does not float where there is none (under the footbridge). At night
      // the two rows of dots are the low light that leads down the channel.
      thin.push(panel([[x - 0.2, 0.76, LAMP / 2], [x + 0.2, 0.76, LAMP / 2], [x + 0.2, 0.92, LAMP / 2], [x - 0.2, 0.92, LAMP / 2]], { material: 'metal.dark', thickness: LAMP }))
      thin.push(decal([[x - 0.15, 0.8, LAMP + 0.006], [x + 0.15, 0.8, LAMP + 0.006], [x + 0.15, 0.88, LAMP + 0.006], [x - 0.15, 0.88, LAMP + 0.006]], [0, 0, 1], glow))
    }

    return {
      tree: union(...saddles),
      thin: mergeMeshes(thin),
      // From 0.5 m below the floor to TOP.
      collisionTree: translate([0, (TOP - 0.5) / 2, DEPTH / 2], box([length, TOP + 0.5, DEPTH])),
    }
  },
}
