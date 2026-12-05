// A hanging basket on a wall bracket: flowers and trailing leaves at eye
// level and above, for the pocket yard, the alley and under the catwalk.
//
// The origin is where the bracket meets the wall: the wall is the plane
// z = 0, the arm sticks out toward +Z, and everything hangs below y = 0.
// Modelled at `size` 1 (arm 0.6 m, rim 0.6 m below the bracket, trailing
// strands to about 1.6 m below it) and scaled by `size`, 1.4 by default
// because a real basket is a speck from the camera. At 1.4 the strands
// reach 2.3 m below the bracket: fixed at 6.8 m it keeps the 4.5 m a lane
// keeps clear.
//
// All thin geometry: a bracket and three chains (tubes), an eight-sided
// bowl (quads and a fan), a mound of leaves over the rim, and strands of
// leaves and flowers falling over the edge. About 300 triangles. Nothing
// collides.

import { materialIndex } from '../../src/bake/palette.js'
import { mergeMeshes, panel, transformMesh, tube } from '../../src/bake/thin.js'
import { check, dome, leaf, stem, weighted } from './_plant.js'

const FLOWERS = ['flower.pink', 'flower.red', 'flower.purple', 'flower.white', 'flower.orange', 'flower.yellow', 'flower.blue']

export default {
  collision: false,

  build({ size = 1.4, trail = 1, bowl = 'wood.dark', bracket = 'metal.black' } = {}, rng) {
    check('hanging-basket', 'size', size, 0.5, 3)
    check('hanging-basket', 'trail', trail, 0.2, 3)
    const parts = []
    const reach = 0.6
    // The bracket: an arm and a strut to the wall; a hook at the end.
    parts.push(tube([[0, 0, 0], [0, 0, reach]], 0.025, { material: bracket, sides: 4 }))
    parts.push(tube([[0, -0.35, 0], [0, 0, reach * 0.7]], 0.02, { material: bracket, sides: 4 }))

    // The bowl: rim 0.32 m across at y = -0.6, base 0.18 at y = -0.85.
    const centre = [0, 0, reach]
    const rimY = -0.6
    const sides = 8
    const ring = (r, y) => Array.from({ length: sides }, (_, i) => {
      const a = (i / sides) * 2 * Math.PI
      return [centre[0] + Math.cos(a) * r, y, centre[2] + Math.sin(a) * r]
    })
    const rim = ring(0.32, rimY)
    const base = ring(0.18, -0.85)
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides
      // Corners counter-clockwise seen from outside the bowl.
      parts.push(panel([base[j], base[i], rim[i], rim[j]], { material: bowl, doubleSided: false }))
    }
    // The bottom, a fan facing down (the reverse of _plant.js dome's order).
    const bottom = []
    for (let i = 0; i < sides; i++) bottom.push(0, -0.85, reach, ...base[i], ...base[(i + 1) % sides])
    parts.push({ positions: Float32Array.from(bottom), materials: new Uint8Array(sides).fill(materialIndex(bowl)) })

    // Chains from three points of the rim to the hook.
    for (const k of [0, 3, 5]) parts.push(tube([rim[k], [0, -0.02, reach]], 0.008, { material: bracket, sides: 3 }))

    // Leaves mounded over the rim.
    const mound = dome(rng, { width: 0.8, depth: 0.8, base: 0, rise: 0.25, sides: 9, material: 'leaf', ragged: 0.15 })
    for (let i = 0; i < mound.positions.length; i += 3) {
      mound.positions[i + 1] += rimY - 0.02
      mound.positions[i + 2] += reach
    }
    parts.push(mound)

    // Strands falling over the edge, with leaves and flowers along them.
    for (let s = 0; s < 9; s++) {
      const a = (s / 9) * 2 * Math.PI + rng.range(-0.2, 0.2)
      const out = [Math.cos(a), Math.sin(a)]
      const len = trail * rng.range(0.4, 1)
      const r0 = 0.34
      const points = [0, 0.35, 0.7, 1].map((t) => [
        out[0] * (r0 + 0.12 * Math.sqrt(t)), rimY + 0.05 - len * t, reach + out[1] * (r0 + 0.12 * Math.sqrt(t)),
      ])
      parts.push(stem(points, 0.012, 'vine'))
      for (let k = 1; k <= Math.round(len / 0.18); k++) {
        const t = k / Math.round(len / 0.18)
        const p = [out[0] * (r0 + 0.12), rimY - len * t, reach + out[1] * (r0 + 0.12)]
        const flower = rng.next() < 0.3
        parts.push(leaf(p, {
          facing: [out[0], rng.range(-0.2, 0.4), out[1]],
          up: [rng.range(-0.5, 0.5), -1, rng.range(-0.5, 0.5)],
          length: flower ? 0.14 : rng.range(0.14, 0.22),
          width: flower ? 0.14 : rng.range(0.1, 0.16),
          material: flower ? rng.pick(FLOWERS) : weighted(rng, [['leaf', 2], ['leaf.lime', 1], ['vine', 1]]),
          doubleSided: true,
        }))
      }
    }
    // Flowers on top of the mound.
    for (let f = 0; f < 10; f++) {
      const a = rng.range(0, 2 * Math.PI)
      const r = rng.range(0.05, 0.32)
      parts.push(leaf([Math.cos(a) * r, rimY + 0.27 - r * 0.6, reach + Math.sin(a) * r], {
        facing: [Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5],
        up: [-Math.sin(a), 0, Math.cos(a)],
        length: 0.16,
        width: 0.16,
        material: rng.pick(FLOWERS),
      }))
    }
    // Modelled at size 1 (a real basket); scaled up whole so it reads from
    // the camera, 8 m back.
    return { thin: transformMesh(mergeMeshes(parts), { scale: size }) }
  },
}
