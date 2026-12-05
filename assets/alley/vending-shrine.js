// The vending-machine shrine of the pocket yard (scenes/sump.blockout.js,
// zone P, 'vending-shrine'): what is built AROUND the three vending
// machines that stand against the podium wall. The machines themselves are
// props/vending-machine, placed by the props fragment; this asset leaves
// room for them.
//
//   { asset: 'alley/vending-shrine', at: [-23.4, 0, 34.2], yaw: 90 * DEG }
//
// Footprint 4 m wide (X) by 1.2 m deep (Z), 3 m tall, the origin in the
// middle of it on the ground and the front (+Z) facing into the yard. The
// back (z = -0.6) is the wall. The three machines (1 m wide, 0.8 m deep,
// 1.9 m tall, 0.2 m apart) fill x -1.7..1.7 and z -0.6..0.2, so nothing
// solid is built there.
//
// The parts, read like a gate:
//
// - two red posts and a lintel framing the machines, a dark beam on top and
//   a small copper canopy sloping forward (all inside 3 m, over the shrine
//   only: it roofs no walkway);
// - a low step in front, 0.125 m high so it is walked onto, never tripped on,
//   covered in offerings: candles, cans, fruit, cups of flowers, an incense
//   bowl (thin geometry, seeded, so each shrine is a little different);
// - a straw rope across the posts with paper streamers, white tile on the
//   wall above the machines, and wooden prayer boards on the posts;
// - the single strong light of the yard: a warm lantern hanging from the
//   canopy's edge, and a thin red neon line round the inside of the frame.
//
// It collides as itself (the step, the posts and the beams); the offerings,
// rope and lantern are thin and do not.

import { box, translate, union } from '../../src/bake/sdf.js'
import { cablePath, mergeMeshes, panel, tube } from '../../src/bake/thin.js'
import { thinBox } from './_parts.js'

const W = 2 // half the width
const BACK = -0.6
const FRONT = 0.6
const MACHINES_FRONT = 0.2
const STEP = 0.125

export default {
  cellSize: 0.125,

  build(params, rng) {
    // The frame: posts, lintel, top beam and the step (each reaching 0.5 m
    // below the ground where it stands on it).
    const post = (x) => translate([x, 1.125, 0], box([0.25, 3.25, FRONT - BACK], 'paint.red'))
    const lintel = translate([0, 2.625, 0], box([2 * W + 0.25, 0.25, FRONT - BACK], 'paint.red'))
    const beam = translate([0, 2.875, 0], box([2 * W + 0.75, 0.25, FRONT - BACK], 'wood.dark'))
    const step = translate([0, (STEP - 0.5) / 2, (MACHINES_FRONT + FRONT) / 2], box([2 * W, STEP + 0.5, FRONT - MACHINES_FRONT], 'stone'))
    const tree = union(post(-W + 0.125), post(W - 0.125), lintel, beam, step)

    const thin = []
    // The canopy: a copper sheet from the top beam sloping forward and down.
    thin.push(panel([[-W - 0.5, 3.0, BACK], [W + 0.5, 3.0, BACK], [W + 0.5, 2.75, 1.0], [-W - 0.5, 2.75, 1.0]], { material: 'copper.patina', thickness: 0.05 }))
    // White tile on the wall above the machines, inside the frame.
    thin.push(panel([[-W + 0.25, 1.9, BACK + 0.01], [W - 0.25, 1.9, BACK + 0.01], [W - 0.25, 2.5, BACK + 0.01], [-W + 0.25, 2.5, BACK + 0.01]], { material: 'tile.white', doubleSided: false }))
    // A red neon line round the inside of the frame, on its front edge.
    const n = W - 0.3
    thin.push(tube([[-n, 0.3, FRONT - 0.05], [-n, 2.45, FRONT - 0.05], [n, 2.45, FRONT - 0.05], [n, 0.3, FRONT - 0.05]], 0.025, { material: 'neon.red', sides: 4 }))
    // The straw rope, sagging between the posts, and paper streamers on it.
    const rope = cablePath([-W + 0.125, 2.35, FRONT + 0.1], [W - 0.125, 2.35, FRONT + 0.1], 0.2, 8)
    thin.push(tube(rope, 0.06, { material: 'grass.dry', sides: 6 }))
    for (const x of [-1.2, -0.4, 0.4, 1.2]) {
      const y = 2.35 - 0.2 * (1 - (x / (W - 0.125)) ** 2) - 0.05
      thin.push(thinBox([x - 0.06, y - 0.35, FRONT + 0.09], [x + 0.06, y, FRONT + 0.11], 'paint.white'))
    }
    // The lantern: a fat paper lantern hung from the canopy's front edge,
    // the yard's one strong light. The world has no lights, only surfaces
    // that glow, so "strong" means big: two crossed boxes give it a
    // rounded, barrel-like outline 0.6 m across. Its bottom stays at 2.2 m,
    // just over the head of a player on the step.
    const lz = 0.85
    thin.push(tube([[0, 2.78, lz], [0, 2.74, lz]], 0.015, { material: 'metal.black', sides: 4 }))
    thin.push(thinBox([-0.3, 2.3, lz - 0.3], [0.3, 2.64, lz + 0.3], 'lamp.warm'))
    thin.push(thinBox([-0.22, 2.24, lz - 0.22], [0.22, 2.7, lz + 0.22], 'lamp.warm'))
    thin.push(thinBox([-0.16, 2.7, lz - 0.16], [0.16, 2.74, lz + 0.16], 'metal.black'))
    thin.push(thinBox([-0.16, 2.2, lz - 0.16], [0.16, 2.24, lz + 0.16], 'metal.black'))
    // A red tassel under it.
    thin.push(tube([[0, 2.2, lz], [0, 2.05, lz]], 0.03, { material: 'awning.red', sides: 4 }))
    // Prayer boards hung on the front of each post.
    for (const x of [-W + 0.125, W - 0.125]) {
      for (let i = 0; i < 4; i++) {
        const y = 1.2 + i * 0.22 + rng.range(-0.03, 0.03)
        thin.push(thinBox([x - 0.1, y, FRONT], [x + 0.1, y + 0.15, FRONT + 0.02], 'wood.pale'))
      }
    }

    // The offerings, seeded, along the step and spilling onto the ground in
    // front of it.
    const top = STEP
    const candle = (x, y, z) => {
      const h = rng.range(0.12, 0.35)
      thin.push(tube([[x, y, z], [x, y + h, z]], rng.range(0.02, 0.035), { material: 'candle', sides: 5 }))
    }
    const can = (x, y, z) => thin.push(tube([[x, y, z], [x, y + 0.12, z]], 0.035, { material: rng.pick(['plastic.red', 'plastic.blue', 'metal.light', 'plastic.yellow']), sides: 6 }))
    const fruit = (x, y, z) => {
      const s = 0.05
      thin.push(thinBox([x - s, y, z - s], [x + s, y + 2 * s, z + s], rng.pick(['flower.orange', 'flower.yellow', 'flower.red', 'leaf.lime'])))
    }
    const flowers = (x, y, z) => {
      thin.push(tube([[x, y, z], [x, y + 0.12, z]], 0.045, { material: 'plastic.white', sides: 6 }))
      for (let k = 0; k < 3; k++) {
        const dx = rng.range(-0.06, 0.06)
        const dz = rng.range(-0.06, 0.06)
        thin.push(tube([[x, y + 0.1, z], [x + dx, y + 0.32, z + dz]], 0.03, { material: rng.pick(['flower.pink', 'flower.white', 'flower.yellow', 'flower.purple']), sides: 4 }))
      }
    }
    const makers = [candle, candle, candle, can, fruit, flowers]
    for (let x = -W + 0.4; x <= W - 0.4; x += rng.range(0.18, 0.3)) {
      if (Math.abs(x) < 0.25) continue // the incense bowl's place
      rng.pick(makers)(x, top, rng.range(MACHINES_FRONT + 0.1, FRONT - 0.08))
    }
    for (let i = 0; i < 12; i++) candle(rng.range(-1.6, 1.6), 0, rng.range(FRONT + 0.08, FRONT + 0.45))
    // The incense bowl in the middle of the step, with three sticks.
    thin.push(thinBox([-0.15, top, 0.3], [0.15, top + 0.12, 0.5], 'brass'))
    for (const dx of [-0.05, 0, 0.05]) thin.push(tube([[dx, top + 0.12, 0.4], [dx * 1.6, top + 0.4, 0.4]], 0.008, { material: 'neon.orange', sides: 3 }))

    return { tree, thin: mergeMeshes(thin) }
  },
}
