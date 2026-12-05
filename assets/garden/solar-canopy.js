// The roof garden's solar canopy (zone G, 'solar-canopy' in
// scenes/sump.blockout.js): rows of panels on slim posts, high over the walk.
//
//   { asset: 'garden/solar-canopy', at: [x, 9, z], yaw, params: { width: 10, depth: 5 } }
//
// Origin: the middle of the footprint, on the roof. Four posts rise to a
// frame whose UNDERSIDE is `clearance` metres up (6 by default: the camera
// rule of docs/authoring.md, section 9, so the canopy never roofs the walk
// below 6 m). On the frame, `rows` rows of panels run along X, each tilted
// toward -Z (south, the sun, when placed with yaw 0 in the Sump).
//
// What else hangs off it, for the three scales of detail:
//   - cross braces between the posts' tops;
//   - a strip of cool LED light under each long beam, so the garden is lit
//     at night;
//   - festoon lights sagging between the posts, warm bulbs on a black cable;
//   - an inverter box on one post with a green LED and a conduit down;
//   - a seeded climber winding up every post.
//
// Everything above the posts is out of reach, so only the posts collide.

import { box, translate, union } from '../../src/bake/sdf.js'
import { cablePath, panel, tube } from '../../src/bake/thin.js'

const POST = 0.25 // posts are 0.25 m square: slim, but two cells of 0.125
const BEAM = 0.25

export default {
  cellSize: 0.125,
  collisionCellSize: 0.25,

  build({ width = 10, depth = 5, clearance = 6, rows = 3, tilt = 15, panels = 'glass.blue', steel = 'metal.light' } = {}, rng) {
    for (const [name, value] of Object.entries({ width, depth })) {
      if (!(value >= 2 && Number.isInteger(value * 4))) throw new Error(`garden/solar-canopy: ${name} must be a multiple of 0.25 m, at least 2, got ${value}`)
    }
    if (!(clearance >= 6)) throw new Error(`garden/solar-canopy: clearance is the height of the frame's underside and must be at least 6 m (the camera rule), got ${clearance}`)
    if (!(Number.isInteger(rows) && rows >= 1)) throw new Error(`garden/solar-canopy: rows must be a whole number, at least 1, got ${rows}`)

    const hx = width / 2 - POST / 2 - 0.125
    const hz = depth / 2 - POST / 2 - 0.125
    const top = clearance + BEAM // the top of the frame
    const corners = [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]]

    // Posts from the 0.5 m foundation to the frame, with a plinth at the foot
    // so each meets the roof with a footing instead of a pin.
    const posts = corners.map(([x, z]) => translate([x, (top - 0.5) / 2, z], box([POST, top + 0.5, POST], steel)))
    const footings = corners.map(([x, z]) => translate([x, 0, z], box([0.5, 0.5, 0.5], 'concrete.pale')))
    // The frame: a beam along each long side and across each end, its
    // underside at `clearance`.
    const y = clearance + BEAM / 2
    const beams = [
      ...[-hz, hz].map((z) => translate([0, y, z], box([width, BEAM, BEAM], steel))),
      ...[-hx, hx].map((x) => translate([x, y, 0], box([BEAM, BEAM, depth], steel))),
    ]
    const inverter = union(
      translate([hx, 2.25, hz - 0.3], box([0.5, 0.75, 0.375], 'plastic.white')),
      translate([hx, 2.5, hz - 0.5], box([0.25, 0.25, 0.25], 'led.green')),
    )
    const tree = union(...posts, ...footings, ...beams, inverter)

    // The panels: `rows` tilted strips across the frame, a light frame round
    // each, split into cells by thin bars.
    const thin = []
    const rowDepth = depth / rows
    const slope = Math.tan((tilt * Math.PI) / 180)
    for (let r = 0; r < rows; r++) {
      const z0 = -depth / 2 + r * rowDepth + 0.1
      const z1 = z0 + rowDepth - 0.2
      const y0 = top + 0.05 // the low (south) edge sits on the frame
      const y1 = y0 + (z1 - z0) * slope
      const w = width / 2
      thin.push(panel([[w, y0, z0], [-w, y0, z0], [-w, y1, z1], [w, y1, z1]], { material: panels, thickness: 0.04 }))
      // Cell bars across the panel, every metre, and a rail on the high edge.
      for (let x = -w + 1; x < w - 0.5; x += 1) {
        thin.push(tube([[x, y0 + 0.04, z0], [x, y1 + 0.04, z1]], 0.02, { material: steel, sides: 4 }))
      }
      thin.push(tube([[-w, y1 + 0.02, z1], [w, y1 + 0.02, z1]], 0.04, { material: steel, sides: 4 }))
      // A strut under the high edge, down to the frame.
      for (const x of [-hx, 0, hx]) thin.push(tube([[x, top, z1], [x, y1, z1]], 0.04, { material: steel, sides: 4 }))
    }
    // Cross braces in the two long faces, and the LED strips under the beams.
    for (const z of [-hz, hz]) {
      thin.push(tube([[-hx, clearance - 1.5, z], [0, clearance, z], [hx, clearance - 1.5, z]], 0.04, { material: steel, sides: 4 }))
      thin.push(tube([[-hx + 0.25, clearance - 0.03, z], [hx - 0.25, clearance - 0.03, z]], 0.03, { material: 'lamp.cool', sides: 4 }))
    }
    // Festoon lights: a black cable sagging between the posts at 4.5 to
    // 5.25 m, with a warm bulb every 0.6 m or so.
    for (const [a, b] of [[corners[0], corners[3]], [corners[1], corners[2]]]) {
      const path = cablePath([a[0], clearance - 0.75, a[1]], [b[0], clearance - 0.75, b[1]], 0.75, 16)
      thin.push(tube(path, 0.015, { material: 'rubber', sides: 4 }))
      for (let i = 1; i < path.length - 1; i++) {
        const [px, py, pz] = path[i]
        thin.push(tube([[px, py - 0.02, pz], [px, py - 0.16, pz]], 0.045, { material: 'lamp.warm', sides: 4 }))
      }
    }
    // A climber up each post: a vine winding round it with leaves on it,
    // seeded, thinning out toward the frame.
    corners.forEach(([x, z], i) => {
      const path = []
      const turns = 3 + rng.next() * 2
      for (let t = 0; t <= 1.0001; t += 1 / 40) {
        const a = t * turns * Math.PI * 2 + i
        path.push([x + Math.cos(a) * 0.2, 0.2 + t * (clearance - 0.4), z + Math.sin(a) * 0.2])
      }
      thin.push(tube(path, 0.03, { material: 'vine', sides: 4 }))
      for (let k = 2; k < path.length; k += 2) {
        if (rng.next() < k / path.length * 0.6) continue // fewer leaves higher up
        const [px, py, pz] = path[k]
        const out = [px - x, pz - z]
        const s = rng.range(0.2, 0.35)
        const m = rng.pick(['leaf.lime', 'leaf.sun', 'vine', 'moss.bright'])
        thin.push(panel([[px, py, pz], [px + out[0] * 1.5, py, pz + out[1] * 1.5], [px + out[0] * 1.5, py + s, pz + out[1] * 1.5], [px, py + s, pz]], { material: m, thickness: 0.02 }))
      }
    })
    // The conduit from the inverter up the post to the frame.
    thin.push(tube([[hx - 0.2, 2.6, hz - 0.2], [hx - 0.2, clearance, hz - 0.2]], 0.03, { material: 'plastic.black', sides: 4 }))

    return {
      tree,
      thin,
      collisionTree: union(...corners.map(([x, z]) => translate([x, top / 2, z], box([0.5, top, 0.5])))),
    }
  },
}
