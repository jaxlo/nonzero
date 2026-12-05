// The market's overhead tangle: a sagging bundle of cables from the west wall
// to the catwalk railing, with a string of lamps hung along one of them
// (scenes/sump.blockout.js, zone M, 'cable-bundle': "sagging cables from the
// west wall to the catwalk railing, 7.5 m apart, strung 7 m up or higher").
//
//   { asset: 'market/festoon', at: [38.9, 9, z], params: { to: [-7.4, -1.8, 0] } }
//
// Like kit/cable it runs from the origin to `to` (an offset, so no yaw is
// needed). `count` cables of the bundle hang a little apart and sag about
// `sag` metres, seeded; the first carries a lamp every `spacing` metres in
// `lamp` (any emissive name; 'lamp.warm' by default), and when `lanterns` is
// set, a red paper lantern also hangs at every third point of it. The middle
// of a cable hangs up to sag * 1.25 below the straight line between its ends,
// and a lantern 0.8 m below its cable: keep the lot above 4.5 m over the lane.
// Thin geometry, nothing collides.

import { cablePath, mergeMeshes, tube } from '../../src/bake/thin.js'
import { bulbs, cuboid } from './_parts.js'

export default {
  collision: false,

  build({ to = [-7.5, -1.5, 0], sag = 0.9, count = 3, spacing = 0.6, lamp = 'lamp.warm', lanterns = false } = {}, rng) {
    if (!(Array.isArray(to) && to.length === 3 && to.every(Number.isFinite))) throw new Error('market/festoon: to must be [x, y, z]')
    if (!(Math.hypot(...to) > 1)) throw new Error('market/festoon: the two ends must be at least 1 m apart')
    if (!(Number.isInteger(count) && count >= 1)) throw new Error('market/festoon: count must be a whole number, 1 or more')
    if (!(spacing >= 0.2)) throw new Error('market/festoon: spacing must be at least 0.2 m')
    const parts = []
    for (let i = 0; i < count; i++) {
      const jitter = () => (i === 0 ? [0, 0, 0] : [0, rng.range(-0.2, 0.2), rng.range(-0.25, 0.25)])
      const start = jitter()
      const end = to.map((v, k) => v + jitter()[k])
      const path = cablePath(start, end, sag * (i === 0 ? 1 : rng.range(0.85, 1.25)), 12)
      parts.push(tube(path, i === 0 ? 0.015 : rng.range(0.02, 0.035), { material: rng.pick(['rubber', 'plastic.black', 'metal.dark']), sides: 4 }))
      if (i === 0) {
        parts.push(...bulbs(path, spacing, lamp))
        if (lanterns) {
          // A lit red lantern (it glows by day too, like every emitter) with a
          // dark cap and foot, on a wire from the cable.
          for (let k = 2; k < path.length - 1; k += 3) {
            const [x, y, z] = path[k]
            parts.push(cuboid([x, y - 0.55, z], [0.3, 0.4, 0.3], 'neon.red'))
            parts.push(cuboid([x, y - 0.32, z], [0.18, 0.06, 0.18], 'metal.black'))
            parts.push(cuboid([x, y - 0.775, z], [0.18, 0.05, 0.18], 'metal.black'))
            parts.push(tube([[x, y, z], [x, y - 0.29, z]], 0.01, { material: 'metal.dark', sides: 3 }))
          }
        }
      }
    }
    return { thin: mergeMeshes(parts) }
  },
}
