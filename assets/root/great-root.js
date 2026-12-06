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
// Near the stack it is a hump a metre high that players walk round; from
// 3 m out (7.5 m from the axis, just inside the ring of spawns) it sinks
// into the ground and rides at most about 0.35 m above it, so players step
// over it like the rootlets. It used to stay a metre-high wall all the way
// to the plaza: that cut the court floor and the treads on both south
// diagonals, left three spawns in a pocket, and made the treads where it
// crossed them the costliest ground on the server (bots jammed on it). Only
// the inner part collides, as one plain box per segment of the spine,
// square to the asset's own axes, which the sharp mesher makes exactly in a
// few triangles. As capsules it cost 816
// collision triangles per root, and the server's per-player cost follows
// the triangles under the capsule: with 200 walking bots the two roots were
// the most expensive ground on the plaza. The rootlets are low (half a metre
// over the ground at most) and do not collide. Soft, on half-metre cells
// like the fig, and every part at least a metre thick.

import { box, capsule, displace, smoothUnion, translate, union } from '../../src/bake/sdf.js'
import { groundAt } from './_plan.js'

const FROM_AXIS = 4.5

export default {
  cellSize: 0.5,
  soft: true,

  build(params, rng) {
    const { reach = 10 } = params
    if (!(reach >= 6 && reach <= 12)) throw new Error('root/great-root: reach must be 6 to 12 m')
    const ground = (z) => groundAt(FROM_AXIS + z)
    // [z, height above the local ground, radius]
    const spine = [
      [-0.75, 2.5, 0.8],
      [1, 0.9, 0.85],
      [3, 0.3, 0.75],
      [5.5, -0.25, 0.6],
      [7, -0.25, 0.55],
      [8.5, -0.3, 0.5],
      [reach, -0.6, 0.5],
    ].map(([z, h, r]) => [rng.range(-0.4, 0.4), ground(z) + h, z, r])
    spine[0][0] = 0
    const parts = []
    const blocks = []
    const link = (a, b, material) => parts.push(capsule(a.slice(0, 3), b.slice(0, 3), Math.min(a[3], b[3]), material))
    for (let i = 1; i < spine.length; i++) {
      const [a, b] = [spine[i - 1], spine[i]]
      link(a, b, i < 3 ? 'bark' : 'root')
      // Only the inner segments (to 3 m out) collide; beyond, the root is low
      // enough to step over and drawn only.
      if (i >= 3) continue
      // The segment's bounding box, from below the ground to the top of the
      // thicker end: a block the capsule stands in.
      const r = Math.min(a[3], b[3])
      const lo = [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - 1, Math.min(a[2], b[2])]
      const hi = [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2])]
      const size = hi.map((h, k) => h - lo[k])
      blocks.push(translate(lo.map((l, k) => l + size[k] / 2), box(size, 'root')))
    }
    // Two rootlets from beyond the spawn ring, out and down.
    for (const [i, side] of [[4, 1], [5, -1]]) {
      const [x, y, z] = spine[i]
      const tipZ = z + rng.range(1.5, 2.5)
      link(spine[i], [x + side * rng.range(1.75, 2.5), ground(tipZ) - 0.5, tipZ, 0.5], 'root')
    }
    const tree = displace({ amplitude: 0.08, wavelength: 1.2, seed: 11 }, smoothUnion(0.3, ...parts))
    return { tree, collisionTree: union(...blocks) }
  },
}
