// A gondola pylon in the void south of the overlook, with its two cables
// running off east and west into the fog and one cabin hanging on them: the
// one thing that moves in the long view, if only in the mind (it is still).
//
//   { asset: 'overlook/gondola', at: [-25, 0, -80], yaw: 0, seed: 1 }
//
// The origin is the foot of the pylon's axis at plaza height (y = 0); the
// lattice runs on down to `foot` metres, lost in the fog, and up to `height`.
// The cables run along X, `span` metres each way, on the two ends of a
// crossarm along Z. Everything is thin geometry (tubes and boxes written as
// triangles) and nothing collides: it stands 60 m out over the void.
//
// The lattice is four legs leaning in from a 12 m square to a 3 m one, with
// one diagonal per face per 10 m bay, zigzagging, and only above y = -40: the
// fog hides everything lower, so bracing there would be triangles for
// nobody. Red lamps on the crossarm's ends, a lit cabin window.

import { cablePath, mergeMeshes, panel, tube } from '../../src/bake/thin.js'

function block(x0, x1, y0, y1, z0, z1, material) {
  const z = (z0 + z1) / 2
  return panel([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], { material, thickness: z1 - z0 })
}

export default {
  collision: false,

  build({ height = 38, foot = -100, span = 260, sag = 14, cabinAt = 0.3, steel = 'metal.galvanised' } = {}) {
    if (!(height > 10 && foot < -20)) throw new Error('overlook/gondola: height must be over 10 m and foot below -20 m')
    if (!(cabinAt > 0 && cabinAt < 1)) throw new Error('overlook/gondola: cabinAt is a fraction of the west span, between 0 and 1')
    const parts = []

    // The leg's half-width at height y: 6 m at the foot, 1.5 m at the top.
    const half = (y) => 6 + (1.5 - 6) * (y - foot) / (height - foot)
    const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]]
    for (const [sx, sz] of corners) {
      parts.push(tube([[sx * half(foot), foot, sz * half(foot)], [sx * half(height), height, sz * half(height)]], 0.6, { material: steel, sides: 4 }))
    }
    // Bracing: a zigzag on each face, one diagonal per 10 m bay.
    for (let y = -40; y < height - 1; y += 10) {
      const y1 = Math.min(y + 10, height)
      const flip = Math.round((y + 40) / 10) % 2 === 0
      for (let i = 0; i < 4; i++) {
        const [ax, az] = corners[i]
        const [bx, bz] = corners[(i + 1) % 4]
        const [p, q] = flip ? [[ax, az], [bx, bz]] : [[bx, bz], [ax, az]]
        parts.push(tube([[p[0] * half(y), y, p[1] * half(y)], [q[0] * half(y1), y1, q[1] * half(y1)]], 0.3, { material: steel, sides: 3 }))
      }
    }

    // The head: a crossarm along Z, the cable saddles at its ends, red lamps.
    const top = height
    const arm = 5
    parts.push(block(-1, 1, top, top + 1.5, -arm - 0.5, arm + 0.5, 'metal.dark'))
    for (const z of [-arm, arm]) {
      parts.push(block(-1.5, 1.5, top + 1.5, top + 2.25, z - 0.5, z + 0.5, 'metal.black'))
      parts.push(block(-0.3, 0.3, top + 2.25, top + 2.85, z - 0.3, z + 0.3, 'led.red'))
    }

    // Cables: from far east to the saddle and on to far west, sagging, two of
    // them. The far ends hang in mid-air, out where the fog is total.
    const saddle = top + 2.4
    const far = saddle - 6
    for (const z of [-arm, arm]) {
      for (const dir of [-1, 1]) {
        parts.push(tube(cablePath([0, saddle, z], [dir * span, far, z], sag, 10), 0.2, { material: 'metal.black', sides: 3, closedEnds: false }))
      }
    }

    // One cabin on the north cable, out on the west (+X) span: where the
    // parabola of cablePath puts the cable at that fraction of the span.
    const s = cabinAt
    const cx = s * span
    const cy = saddle + (far - saddle) * s - 4 * sag * s * (1 - s)
    const cz = arm
    parts.push(tube([[cx, cy, cz], [cx, cy - 4, cz]], 0.12, { material: 'metal.dark', sides: 4 }))
    parts.push(block(cx - 1.5, cx + 1.5, cy - 4.5, cy - 4, cz - 0.6, cz + 0.6, 'metal.dark'))
    parts.push(block(cx - 1.75, cx + 1.75, cy - 7.5, cy - 4.5, cz - 1.25, cz + 1.25, 'paint.red'))
    parts.push(block(cx - 1.8, cx + 1.8, cy - 6.4, cy - 5.2, cz - 1.3, cz + 1.3, 'window.warm'))
    return { thin: mergeMeshes(parts) }
  },
}
