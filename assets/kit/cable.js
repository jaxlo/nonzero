// The kit's hanging cable: one cable or a sagging bundle between two
// points, for the market's overhead tangle and the alley.
//
//   { asset: 'kit/cable', at: [x, 7, z], params: { to: [7.5, 0.5, 0], count: 4 } }
//
// The cables run from the origin to `to` (an offset from it, in metres, so
// no yaw is needed), each sagging about `sag` metres in the middle, seeded:
// every cable in a bundle starts and ends up to `spread` metres from the
// others and sags a little more or less. Thin tubes (src/bake/thin.js),
// nothing collides. Strung across a walkway, a cable's lowest point should
// stay above 4.5 m (the lane's clear height in the blockout).

import { cablePath, mergeMeshes, tube } from '../../src/bake/thin.js'

export default {
  collision: false,

  build({ to = [8, 0, 0], sag = 0.8, count = 1, spread = 0.15, radius = 0.025, materials = ['rubber', 'plastic.black', 'metal.dark'] } = {}, rng) {
    if (!(Array.isArray(to) && to.length === 3 && to.every(Number.isFinite))) throw new Error('kit/cable: to must be [x, y, z]')
    if (!(Math.hypot(...to) > 0.5)) throw new Error('kit/cable: the two ends must be at least 0.5 m apart')
    const cables = []
    for (let i = 0; i < count; i++) {
      const jitter = () => (i === 0 ? [0, 0, 0] : [rng.range(-spread, spread), rng.range(-spread, spread), rng.range(-spread, spread)])
      const start = jitter()
      const endOffset = jitter()
      const end = to.map((v, axis) => v + endOffset[axis])
      cables.push(tube(cablePath(start, end, sag * rng.range(0.85, 1.25), 10), radius * rng.range(0.8, 1.3), { material: rng.pick(materials), sides: 5 }))
    }
    return { thin: mergeMeshes(cables) }
  },
}
