// The fig's crown (scenes/sump.blockout.js, zone C, 'root-tree', inside the
// air volume root-canopy): broad, flat, layered pads of leaves, held up by
// the limbs of assets/root/fig.js, with aerial roots and a few paper
// lanterns hanging from them.
//
//   { asset: 'root/canopy', at: [0, -1, 0] }     the court floor is at y = -1
//
// The pads are listed in assets/root/_plan.js. Each is a cluster of lumps
// melted together (smoothUnion) and sliced flat underneath, the cloud-pruned
// look of an old fig: sunlit lumps on top, the darkest green on the flat
// underside, which is what a player in the court looks up at. They sit at
// different heights and leave the stack's south face and its broken rim in
// sight, because the stack is what the plaza steers by.
//
// Aerial roots (thin tubes) hang from the pads that are not over the balcony
// or the catwalk spur, and end at least 3.5 m above the court floor, so they
// never brush a player's head. Lanterns (lamp.warm) hang under the low pads.
// Leaves and roots collide with nothing (`collision: false`).
//
// One-metre cells: the pads are several metres across and a soft mesh keeps
// every facet, so the coarse grid is both the look (big low-poly clumps)
// and the budget.

import { displace, halfSpace, intersect, smoothUnion, sphere, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, transformMesh, tube } from '../../src/bake/thin.js'
import { PADS } from './_plan.js'

const TOPS = ['leaf.sun', 'leaf', 'leaf.light', 'leaf.sun', 'leaf.lime']

export default {
  cellSize: 1,
  soft: true,
  collision: false,

  build(params, rng) {
    const pads = PADS.map((pad) => {
      const lumps = []
      const count = Math.round(pad.r * 2.2)
      for (let i = 0; i < count; i++) {
        const a = rng.range(0, 2 * Math.PI)
        const radius = pad.h * rng.range(0.6, 0.85)
        const d = (pad.r - radius) * Math.sqrt(rng.next())
        const y = pad.y + pad.h * rng.range(0.35, 0.7)
        // Lumps near the middle sit higher and catch the sun.
        const material = d < pad.r * 0.5 ? rng.pick(TOPS) : rng.pick(['leaf', 'leaf.dark', 'leaf.light'])
        lumps.push(translate([pad.x + d * Math.sin(a), y + (d < pad.r * 0.5 ? 0.4 : 0), pad.z + d * Math.cos(a)], sphere(radius, material)))
      }
      lumps.push(translate([pad.x, pad.y + pad.h * 0.6, pad.z], sphere(pad.h * 0.75, 'leaf.sun')))
      const cloud = smoothUnion(1, ...lumps)
      return intersect(cloud, halfSpace([0, -1, 0], -pad.y, 'leaf.deep'))
    })
    const tree = displace({ amplitude: 0.25, wavelength: 2.5, seed: 3 }, union(...pads))

    const thin = []
    const clearOf = (x, z) => {
      const d = Math.hypot(x, z)
      // Not over the balcony ring (out to 6.5) and not over the spur
      // (x > 4, |z| < 1.25), with a metre to spare.
      return d > 7.5 && !(x > 3 && Math.abs(z) < 2.5)
    }
    for (const pad of PADS) {
      for (let i = 0; i < 5; i++) {
        const a = rng.range(0, 2 * Math.PI)
        const d = pad.r * rng.range(0.4, 0.9)
        const x = pad.x + d * Math.sin(a)
        const z = pad.z + d * Math.cos(a)
        if (!clearOf(x, z)) continue
        const bottom = Math.max(4.5, pad.y - rng.range(5, 11))
        const sway = rng.range(-0.3, 0.3)
        thin.push(tube([[x, pad.y + 0.25, z], [x + sway, (pad.y + bottom) / 2, z - sway], [x + sway * 0.5, bottom, z]], rng.range(0.03, 0.06), { material: rng.pick(['root', 'bark.dark', 'root']), sides: 4 }))
      }
    }
    // Paper lanterns: a cord and a glowing box, two under each low pad that
    // is clear of the balcony and the spur. They are the tree's light at
    // night, 10 to 15 m up, so they are big (0.6 x 0.9 m): smaller ones were
    // specks from the plaza.
    for (const pad of PADS) {
      if (pad.y > 20 || !clearOf(pad.x, pad.z)) continue
      for (const k of [0.85, 1.15]) {
        const x = pad.x * k
        const z = pad.z * k
        if (!clearOf(x, z)) continue
        const y = pad.y - rng.range(2, 3.5)
        thin.push(tube([[x, pad.y + 0.25, z], [x, y + 0.9, z]], 0.02, { material: 'rubber', sides: 3 }))
        const box = panel([[-0.3, 0, 0], [0.3, 0, 0], [0.3, 0.9, 0], [-0.3, 0.9, 0]], { material: 'lamp.warm', thickness: 0.6 })
        thin.push(transformMesh(box, { translate: [x, y, z], yaw: rng.range(0, 1) }))
      }
    }

    return { tree, thin: mergeMeshes(thin) }
  },
}
