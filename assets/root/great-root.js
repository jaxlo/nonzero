// A great root of the fig, crossing the court and its treads to dive under
// the plaza (scenes/sump.blockout.js, zone C: "great roots over concrete").
//
//   { asset: 'root/great-root', at: [4.5 sin b, -1, 4.5 cos b], yaw: b }
//
// Like the kit's catwalk and stairs, it runs along +Z from its origin: the
// origin is where it leaves the stack's foot, 4.5 m from the court's axis on
// the court floor, so one placement per bearing b (a yaw) lays it radially.
// It climbs the foot of the wall, humps over the floor, follows the three
// treads up (assets/root/_plan.js, groundAt) and dives under the plaza 14.5 m
// from the axis, with two rootlets forking off beyond the ring of spawns.
//
// Keep it off the spawns: on a bearing 15 degrees from a spawn's (the
// diagonals are), the root and its wiggle pass 2 m from the spawn's centre.
// It is a wall a metre high that players walk round; it collides as plain
// capsules on a half-metre grid. Soft, on half-metre cells like the fig, and
// every part at least a metre thick.

import { capsule, displace, smoothUnion, union } from '../../src/bake/sdf.js'
import { groundAt } from './_plan.js'

const FROM_AXIS = 4.5

export default {
  cellSize: 0.5,
  soft: true,
  collisionCellSize: 0.5,

  build(params, rng) {
    const { reach = 10 } = params
    if (!(reach >= 6 && reach <= 12)) throw new Error('root/great-root: reach must be 6 to 12 m')
    const ground = (z) => groundAt(FROM_AXIS + z)
    // [z, height above the local ground, radius]
    const spine = [
      [-0.75, 2.5, 0.8],
      [1, 0.9, 0.85],
      [3, 0.3, 0.75],
      [5.5, 0.2, 0.6],
      [7, 0.25, 0.55],
      [8.5, 0.2, 0.5],
      [reach, -0.6, 0.5],
    ].map(([z, h, r]) => [rng.range(-0.4, 0.4), ground(z) + h, z, r])
    spine[0][0] = 0
    const parts = []
    const link = (a, b, material) => parts.push(capsule(a.slice(0, 3), b.slice(0, 3), Math.min(a[3], b[3]), material))
    for (let i = 1; i < spine.length; i++) link(spine[i - 1], spine[i], i < 3 ? 'bark' : 'root')
    // Two rootlets from beyond the spawn ring, out and down.
    for (const [i, side] of [[4, 1], [5, -1]]) {
      const [x, y, z] = spine[i]
      const tipZ = z + rng.range(1.5, 2.5)
      link(spine[i], [x + side * rng.range(1.75, 2.5), ground(tipZ) - 0.5, tipZ, 0.5], 'root')
    }
    const tree = displace({ amplitude: 0.08, wavelength: 1.2, seed: 11 }, smoothUnion(0.3, ...parts))
    return { tree, collisionTree: union(...parts) }
  },
}
