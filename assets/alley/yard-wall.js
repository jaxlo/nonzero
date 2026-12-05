// The pocket yard's free-standing wall (scenes/sump.blockout.js, zone P,
// 'yard-wall'): 8 m tall, 1 m thick, in two pieces, 11 m and 2 m long.
//
//   { asset: 'alley/yard-wall', at: [-19.5, 0, 28.5], params: { length: 11 } }
//
// The wall runs along X, centred on the origin, with its foot 0.5 m below
// the ground. Its front (+Z) faces into the yard, its back (-Z) faces out
// (for the south piece, onto the trench terrace). 8 m is the most it may
// be: any taller and the crown of the Root is lost from the yard.
//
// How it is dressed, at the three scales the brief asks for:
//
// - mass: one pale slab with a darker coping and a ledge at 5 m, so it
//   reads as a wall and not a box;
// - mid detail: recessed panels, two to a bay, cut into BOTH faces, and a
//   row of square breeze-block holes high up that the evening light comes
//   through. The back face stands on the edge of the terrace's lane, so
//   below 4.5 m it is cut into, never built out; the ledge and coping are
//   the only parts proud of it, and they are above the lane;
// - small detail (thin geometry): rust streaks under the ledge, a downpipe,
//   moss on the coping and wet moss along the foot.
//
// It collides as one plain box: nothing on it is reachable, and the
// recesses would only snag the camera.

import { box, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, tube } from '../../src/bake/thin.js'
import { groundPatch, thinBox } from './_parts.js'

const HEIGHT = 8 // the top of the coping
const THICK = 1
const LEDGE = 5 // the bottom of the ledge, above the 4.5 m lane
const BAY = 2.75 // pilaster to pilaster

export default {
  cellSize: 0.25,

  build({ length = 11 } = {}, rng) {
    if (!(length >= 2 && Math.abs(length * 4 - Math.round(length * 4)) < 1e-9)) throw new Error('alley/yard-wall: length must be 2 m or more, a multiple of 0.25')
    const half = length / 2
    const face = THICK / 2

    // Mass: the body (stained along the foot), the ledge and the coping.
    // Where the stain band and the body share a face the first child's
    // material shows, so the band is listed first.
    const stain = translate([0, 0.375, 0], box([length, 1.75, THICK], 'concrete.stained'))
    const body = translate([0, (HEIGHT - 0.5 - 0.5) / 2, 0], box([length, HEIGHT - 0.5 + 0.5, THICK], 'concrete.pale'))
    const ledge = translate([0, LEDGE + 0.25, 0], box([length, 0.5, THICK + 0.5], 'concrete.light'))
    const coping = translate([0, HEIGHT - 0.25, 0], box([length, 0.5, THICK + 0.5], 'concrete'))

    // Mid detail: recessed panels between pilasters, on both faces. A bay
    // is about 2.75 m; the 0.5 m left at each end and between bays is the
    // pilaster. Cutters overreach the face by 0.5 m.
    const bays = Math.max(1, Math.round(length / BAY))
    const bayWidth = length / bays
    const panelWidth = Math.max(0.5, Math.floor((bayWidth - 0.5) * 4) / 4)
    const cutters = []
    for (let i = 0; i < bays; i++) {
      const x = -half + bayWidth * (i + 0.5)
      // A cutter 1 m deep centred 0.25 m outside the face cuts 0.25 m in.
      for (const z of [face + 0.25, -face - 0.25]) {
        cutters.push(translate([x, 3, z], box([panelWidth, 2.5, 1]))) // 1.75 .. 4.25
        cutters.push(translate([x, 6.375, z], box([panelWidth, 1.25, 1]))) // 5.75 .. 7
      }
      // Breeze-block holes through the upper panel: 0.5 m squares, 1 m apart.
      const holes = Math.max(1, Math.floor(panelWidth / 1))
      for (let h = 0; h < holes; h++) {
        const hx = x + (h - (holes - 1) / 2) * 1
        cutters.push(translate([hx, 6.375, 0], box([0.5, 0.5, THICK + 1])))
      }
    }
    const tree = subtract(union(stain, body, ledge, coping), ...cutters)

    // Small detail.
    const thin = []
    // Rust streaks running down from the ledge on the pilasters, both faces.
    for (let i = 0; i <= bays; i++) {
      const x = -half + bayWidth * i + (i === 0 ? 0.25 : i === bays ? -0.25 : 0)
      for (const z of [face, -face]) {
        if (rng.next() < 0.35) continue
        const w = rng.range(0.1, 0.2)
        const drop = rng.range(1.5, 3.5)
        const s = Math.sign(z)
        thin.push(thinBox([x - w / 2, LEDGE - drop, z], [x + w / 2, LEDGE, z + s * 0.02], rng.pick(['rust.streak', 'rust.streak', 'algae'])))
      }
    }
    // Moss on the coping, bright where the sun reaches it.
    thin.push(groundPatch(-half, -face - 0.25, half, face + 0.25, HEIGHT + 0.01, 'moss.bright'))
    // Wet moss in a strip along the yard side's foot.
    thin.push(groundPatch(-half, face, half, face + 0.3, 0.02, 'moss.wet'))
    // A downpipe on the yard side, from the coping to a shoe at the ground.
    const px = half - 0.25
    const pz = face + 0.15
    thin.push(tube([[px, HEIGHT - 0.25, face + 0.3], [px, HEIGHT - 0.6, pz], [px, 0.3, pz], [px, 0.1, pz + 0.2]], 0.07, { material: 'metal.galvanised', sides: 6 }))

    return {
      tree,
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (HEIGHT - 0.5) / 2, 0], box([length, HEIGHT + 0.5, THICK])),
    }
  },
}
