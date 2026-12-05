// The strangler fig that has grown up, round and through the dead stack:
// its root columns, its limbs and the trunk that climbs out of the stack's
// mouth (scenes/sump.blockout.js, zone C, 'root-tree'). The leaves are
// assets/root/canopy.js, the roots that cross the court's steps are
// assets/root/great-root.js.
//
//   { asset: 'root/fig', at: [0, -1, 0] }        the court floor is at y = -1
//
// The origin is the stack's axis on the court floor; every number it fits
// to is in assets/root/_plan.js. How it is grown:
//   - eight COLUMNS of root, a metre thick, climb the stack's wall from a
//     flared foot on the floor, drifting round it as they rise. Where the
//     balcony rings the stack (zone K, +7 here) their centres are inside
//     the wall, so no more than half a metre stands proud of it and the
//     balcony's 2.5 m rim stays clear;
//   - each column's foot sends two roots over the floor that dive under it
//     by radius 7.25, so the ring of spawns at radius 8 is never touched (a
//     spawn needs a capsule's width clear);
//   - above 13 m (12 m in the world, where the crown may start) six columns
//     leave the wall as LIMBS that end inside the canopy's pads; the other
//     two climb on over the warning bands and the broken rim into the
//     stack's mouth;
//   - the TRUNK rises out of the mouth, leans north and forks under the top
//     pad, which stands off the mouth so the rim still shows.
// Every part is a capsule; a smooth union melts them into one woody mass and
// a little noise roughens the bark. It is `soft` (rounded, every facet kept)
// on half-metre cells: on a 0.25 m grid it cost 32 000 triangles, so every
// part is at least a metre thick (two cells), as a tree this size would be.
//
// What collides: one plain block over each column's foot and its floor
// roots, 1 m high (a round collision mesh cost 14 000 triangles). The
// columns on the wall are covered by the stack's own collision, give or
// take the half metre they stand proud; the limbs are out of reach, and the
// camera should pass through them.

import { box, capsule, displace, rotateY, smoothUnion, translate, union } from '../../src/bake/sdf.js'
import { BALCONY, COLUMNS, PADS, STACK, at } from './_plan.js'

const DEG = Math.PI / 180

/**
 * A chain of capsules through `points` ([x, y, z, radius]); each segment
 * takes the smaller radius of its two ends. A capsule's ends are already
 * round, so the bends need nothing more (a ball at each joint made beads).
 */
function chain(points, material) {
  const parts = []
  for (let i = 1; i < points.length; i++) {
    const [px, py, pz, pr] = points[i - 1]
    const [x, y, z, r] = points[i]
    parts.push(capsule([px, py, pz], [x, y, z], Math.min(r, pr), material))
  }
  return parts
}

export default {
  cellSize: 0.5,
  soft: true,

  build(params, rng) {
    const wood = []
    const tops = []
    const blocks = []

    COLUMNS.forEach((bearing, i) => {
      const drift = rng.range(-14, 14) * DEG
      const b = (t) => bearing + drift * t
      // [bearing fraction, distance from the axis, height, radius]
      const spine = [
        [0, 5.25, 0.1, 0.75],
        [0.1, 4.6, 1.5, 0.7],
        [0.25, 4.3, 3.5, 0.6],
        [0.4, 4.0, BALCONY.from, 0.5],
        [0.6, 4.0, 9, 0.5],
        [0.8, 4.0, BALCONY.to + 0.5, 0.5],
        [1, 3.85, STACK.step, 0.55],
      ].map(([t, d, y, r]) => [...at(b(t), d, y), r])
      wood.push(...chain(spine, i % 2 ? 'root' : 'bark'))
      tops.push({ bearing: b(1), top: spine.at(-1) })
      for (const side of [-1, 1]) {
        const a = bearing + side * rng.range(9, 14) * DEG
        wood.push(...chain([
          [...at(b(0), 5.25, 0.1), 0.6],
          [...at(a, 6.2, -0.05), 0.5],
          [...at(a + side * 3 * DEG, 6.75, -0.35), 0.5],
        ], 'root'))
      }
      // What a player bumps into: one block over the foot and its roots,
      // turned to the column's bearing (a turn about +Y only, which bakes
      // exactly): 2 m wide, 1 m above the floor, from the wall to radius 6.5.
      blocks.push(rotateY(bearing, translate([0, 0.25, 5.125], box([2, 1.5, 2.75], 'root'))))
    })

    // The strangling lattice: roots from each column across to the next one
    // round, climbing as they go. A straight chord between two points on the
    // wall sinks into it in the middle, so these wrap the stack instead of
    // standing off it.
    COLUMNS.forEach((bearing, i) => {
      const next = COLUMNS[(i + 1) % COLUMNS.length]
      const y0 = rng.range(2, 9)
      wood.push(capsule(at(bearing, 4.05, y0), at(next, 4.05, y0 + rng.range(1.5, 3.5)), 0.5, 'root'))
    })

    // Limbs: from a column's top, up and out to the middle of its pad, with
    // a fork toward the pad's far edge.
    for (const pad of PADS) {
      if (pad.column < 0) continue
      const { top } = tops[pad.column]
      const end = [pad.x, pad.y + 0.5, pad.z]
      const mid = [top[0] + (end[0] - top[0]) * 0.4, Math.max(top[1] + 2, end[1] - 1.5), top[2] + (end[2] - top[2]) * 0.4]
      wood.push(...chain([[...top], [...mid, 0.55], [...end, 0.5]], 'bark'))
      const side = rng.next() < 0.5 ? -1 : 1
      const fork = [end[0] + side * pad.r * 0.45, end[1] + 0.3, end[2] - side * pad.r * 0.3]
      wood.push(...chain([[...mid, 0.5], [...fork, 0.5]], 'bark.dark'))
    }

    // Two columns without a pad climb on over the bands and the rim into the
    // mouth, where they join the trunk.
    for (const index of [3, 1]) {
      const b = tops[index].bearing + 8 * DEG
      wood.push(...chain([
        [...tops[index].top],
        [...at(b, 3.75, 17), 0.5],
        [...at(b, 4.0, 21), 0.5],
        [...at(b, 4.1, 24.5), 0.5],
        [...at(b, 3.6, 25.7), 0.5],
        [...at(b, 2.2, 25.9), 0.55],
        [...at(b, 0.6, 24.5), 0.6],
      ], 'root'))
    }

    // The trunk out of the mouth, forking under the top pad.
    const crown = PADS.find((p) => p.column < 0)
    const head = [crown.x, crown.y - 0.5, crown.z]
    wood.push(...chain([[0, 20, 0, 1.25], [0.3, 24, 0.2, 1.1], [...head, 0.9]], 'bark'))
    for (let i = 0; i < 4; i++) {
      const a = (i * 90 + rng.range(-25, 25)) * DEG
      const d = crown.r * rng.range(0.45, 0.6)
      wood.push(...chain([[...head, 0.6], [head[0] + d * Math.sin(a), crown.y + 0.75, head[2] + d * Math.cos(a), 0.5]], 'bark'))
    }

    const tree = displace({ amplitude: 0.08, wavelength: 1.2, seed: 7 }, smoothUnion(0.3, ...wood))
    return { tree, collisionTree: union(...blocks) }
  },
}
