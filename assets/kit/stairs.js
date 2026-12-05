// The kit's stairs: a flight that LOOKS like steps and COLLIDES as a ramp
// (design.md section 6: stairs are drawn as steps and collide as ramps,
// which is smoother for the camera and cheaper to simulate).
//
//   { asset: 'kit/stairs', at: [x, 6, z], yaw, params: { rise: 3, run: 6, width: 2.5 } }
//
// The origin is the middle of the bottom step's front edge, on the floor the
// flight starts from, and it climbs `rise` metres over `run` metres toward
// +Z. Keep rise / run at or under tan 30 degrees (0.577): the layout rule for
// every ramp. The blockout's k-roof-stairs is rise 3 over run 6 (26.6
// degrees).
//
// The steps are as many as make each riser close to `step` metres (0.25 by
// default), solid down to `foundation` metres below the origin, so nobody
// walks under the flight: 0.5 for a flight on the ground, 0.25 (one deck)
// for one that leaves a catwalk. Optional solid side walls (`sides`, 0.25 m
// thick, 1 m above the nosings) and open railings (`railings`) along both
// edges; a flight that runs along a building wants sides: 'right' or 'left'
// and the railing on the open side only. As for the catwalk, 'left' is +X.
//
// What a player collides with (`collisionTree`): a wedge whose slope runs
// half a riser above the front of every tread, so the feet ride over the
// steps without catching on them, plus a wall 1.1 m tall wherever there is a
// railing or a side wall.
//
// On a 0.125 m grid: a riser is two cells, the least the mesher keeps sharp.

import { box, halfSpace, intersect, paint, translate, union } from '../../src/bake/sdf.js'
import { railing } from '../../src/bake/thin.js'

const WALL = 0.25 // thickness of a side wall, and of a railing's collision wall
const RAIL_HEIGHT = 1.1

export default {
  cellSize: 0.125,

  build({ rise = 3, run = 6, width = 2.5, step = 0.25, foundation = 0.5, sides = 'none', railings = 'both', material = 'concrete.light', wall = 'concrete', rail = 'metal.dark' } = {}) {
    if (!(rise > 0 && run > 0 && width >= 1)) throw new Error('kit/stairs: rise and run must be positive and width at least 1 m')
    if (rise / run > Math.tan(Math.PI / 6) + 1e-9) throw new Error(`kit/stairs: ${(Math.atan(rise / run) * 180 / Math.PI).toFixed(1)} degrees is steeper than the 30 the layout allows`)
    const pick = (value, what) => {
      const chosen = { both: [1, -1], left: [1], right: [-1], none: [] }[value]
      if (!chosen) throw new Error(`kit/stairs: ${what} is 'both', 'left', 'right' or 'none', not '${value}'`)
      return chosen
    }
    const wallSides = pick(sides, 'sides')
    const railSides = pick(railings, 'railings').filter((side) => !wallSides.includes(side))
    const count = Math.max(1, Math.round(rise / step))
    const riser = rise / count
    const tread = run / count
    const half = width / 2

    // Each step is a block from the foundation up to its own top, so the
    // flight is solid underneath without a separate wedge.
    const steps = []
    for (let i = 0; i < count; i++) {
      const top = (i + 1) * riser
      steps.push(translate([0, (top - foundation) / 2, (i + 0.5) * tread], box([width, top + foundation, tread], material)))
    }
    // The walking slope: y = z * rise / run + riser / 2, which runs half a
    // riser above the front of each tread and half a riser below its back,
    // so the feet are never more than 12 cm off the step under them.
    const underSlope = (offset) => halfSpace([0, 1, -rise / run], riser / 2 + offset)
    const slab = (x, w, height) => translate([x, (rise + height - foundation) / 2, run / 2], box([w, rise + height + foundation, run]))

    const walls = wallSides.map((side) => paint(wall, intersect(slab(side * (half - WALL / 2), WALL, 1), underSlope(1))))
    const thin = railSides.map((side) => {
      const x = side * (half - 0.05)
      return railing([[x, riser, 0], [x, rise, run]], { material: rail, height: RAIL_HEIGHT, spacing: 1.5 })
    })
    const fences = [...wallSides, ...railSides].map((side) => intersect(slab(side * (half - WALL / 2), WALL, RAIL_HEIGHT), underSlope(RAIL_HEIGHT)))

    return {
      tree: union(...steps, ...walls),
      thin: thin.length > 0 ? thin : undefined,
      collisionTree: union(intersect(slab(0, width, 0), underSlope(0)), ...fences),
    }
  },
}
