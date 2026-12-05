// The sunken court round the Root (scenes/sump.blockout.js, zone C:
// court-floor and court-step-1..3): a round floor 22 m across, 1 m below the
// plaza, ringed by three treads 1 m deep that climb 0.25 m each.
//
//   { asset: 'root/court', at: [0, 0, 0] }
//
// The origin is the court's axis at PLAZA level (y = 0), so the floor is at
// y = -1 and the treads at -0.75, -0.5 and -0.25. It fills the round hole
// (radius 14) in the plaza's ground slab, down to -2 (see BOTTOM).
//
// It is a 24-sided polygon, not a circle (assets/root/_shapes.js says why:
// about 600 triangles instead of the greybox's 12 000). The outer ring's
// inradius is 14, so its sides touch the slab's round hole and its corners
// hide 12 cm inside the slab. The heights are the blockout's exactly; the
// treads are a little deeper at the corners (1.02 m), which no one can see.
//
// Dressing, all thin geometry so it costs a few triangles and never trips a
// player: a darker band of paving under the ring of spawns (radius 8), a
// small cool lamp set in the floor at each of the twelve spawns, drain
// gratings at the foot of the steps, and moss creeping out from the stack.
// Collides as itself: plain prisms are cheap.

import { union } from '../../src/bake/sdf.js'
import { grating, mergeMeshes, panel, transformMesh } from '../../src/bake/thin.js'
import { polygon, prism, ring } from './_shapes.js'

const SIDES = 24
const FLOOR = -1
// The slab is 1 m thick under the floor. The plaza's ground slab around it
// goes down to -4, but the court's underside is never seen (the trench, the
// only thing below plaza level, is 4 m beyond the hole) and every metre of
// depth is grid the bake must sample: this one bakes in a third of the time.
const BOTTOM = -2
const LIFT = 0.01 // decals float 1 cm above the floor so they never fight it

export default {
  cellSize: 0.25,

  build(params, rng) {
    // The floor is one prism the full width of the hole, and the treads are
    // rings standing on it.
    const floor = prism(SIDES, 14, BOTTOM, FLOOR, 'paving')
    const treads = [
      ring(SIDES, 11, 12, FLOOR - 0.5, -0.75, 'stone', 'concrete.light'),
      ring(SIDES, 12, 13, FLOOR - 0.5, -0.5, 'stone', 'concrete.light'),
      ring(SIDES, 13, 14, FLOOR - 0.5, -0.25, 'stone', 'concrete.light'),
    ]
    // A plinth under the stack, 0.25 m proud of the floor: the old footing.
    const footing = prism(16, 4.5, FLOOR - 0.5, FLOOR + 0.25, 'concrete.dark', 'concrete.stained')
    const tree = union(footing, floor, ...treads)

    const thin = []
    // The spawn ring's band of darker paving, 1.5 m wide under radius 8: a
    // decal, because a change of material inside one flat face bakes with
    // stair-stepped edges.
    const inside = polygon(SIDES, 7.25, FLOOR + LIFT)
    const outside = polygon(SIDES, 8.75, FLOOR + LIFT)
    for (let i = 0; i < SIDES; i++) {
      const j = (i + 1) % SIDES
      thin.push(panel([inside[i], outside[i], outside[j], inside[j]], { material: 'paving.dark', doubleSided: false }))
    }
    // A lamp set in the floor at each spawn, every 30 degrees at radius 8.
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6
      const lamp = panel([[-0.15, 0, 0.15], [0.15, 0, 0.15], [0.15, 0, -0.15], [-0.15, 0, -0.15]], { material: 'lamp.cool', thickness: 0.04 })
      thin.push(transformMesh(lamp, { translate: [8 * Math.sin(a), FLOOR + 0.02, 8 * Math.cos(a)], yaw: a }))
    }
    // Drain gratings at the foot of the first riser, on the four diagonals
    // (the axes are the ways out, and stay plain).
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2
      const drain = grating(2, 0.5, { material: 'metal.dark', spacing: 0.25, bar: 0.04 })
      thin.push(transformMesh(drain, { translate: [10.6 * Math.sin(a), FLOOR + 0.02, 10.6 * Math.cos(a)], yaw: a }))
      const slot = panel([[-1, 0, 0.25], [1, 0, 0.25], [1, 0, -0.25], [-1, 0, -0.25]], { material: 'void', doubleSided: false })
      thin.push(transformMesh(slot, { translate: [10.6 * Math.sin(a), FLOOR + LIFT, 10.6 * Math.cos(a)], yaw: a }))
    }
    // Moss creeping over the floor from the footing: seeded irregular quads.
    const inner = polygon(16, 4.5, FLOOR + LIFT)
    for (let i = 0; i < 16; i++) {
      if (rng.next() < 0.35) continue
      const a = inner[i]
      const b = inner[(i + 1) % 16]
      const reach = rng.range(0.75, 2.25)
      const out = (p, k) => [p[0] * k, FLOOR + LIFT, p[2] * k]
      const k = 1 + reach / 4.6
      thin.push(panel([a, out(a, k * rng.range(0.85, 1)), out(b, k * rng.range(0.85, 1)), b], {
        material: rng.pick(['moss', 'moss.dark', 'moss.wet']),
        doubleSided: false,
      }))
    }
    // Lichen on the treads in a few places, where feet do not go.
    for (let i = 0; i < 10; i++) {
      const a = rng.range(0, 2 * Math.PI)
      const step = Math.floor(rng.range(0, 3))
      const y = [-0.75, -0.5, -0.25][step] + LIFT
      const d = 11.5 + step
      const w = rng.range(0.5, 1.5)
      const p = panel([[-w, 0, 0.35], [w, 0, 0.35], [w, 0, -0.35], [-w, 0, -0.35]], { material: 'lichen', doubleSided: false })
      thin.push(transformMesh(p, { translate: [d * Math.sin(a), y, d * Math.cos(a)], yaw: a }))
    }
    return { tree, thin: mergeMeshes(thin) }
  },
}
