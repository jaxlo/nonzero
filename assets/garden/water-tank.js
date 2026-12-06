// The roof garden's rainwater tank (zone G): a ribbed drum on a steel stand,
// with a ladder, a downpipe in from the roof above and a hose out to the
// beds. A landmark at the top of the stairs from the yard.
//
//   { asset: 'garden/water-tank', at: [x, 9, z], yaw }
//
// Origin: the middle of the stand's footprint, on the roof. The ladder and
// the tap are on the FRONT (+Z). It collides as a plain box round the
// drum and its stand, whose flat top is where a climber of the ladder
// steps off (scenes/sump/G.js gives the ladder its climbable volume,
// design.md D28); the pipes and the ladder are drawn only.

import { box, cylinder, translate, union } from '../../src/bake/sdf.js'
import { cablePath, tube } from '../../src/bake/thin.js'

export default {
  cellSize: 0.125,
  collisionCellSize: 0.25,

  build({ radius = 0.875, height = 2.25, stand = 0.75, drum = 'plastic.green', steel = 'metal.dark' } = {}) {
    if (!(radius >= 0.5 && radius <= 2)) throw new Error(`garden/water-tank: radius must be 0.5 to 2 m, got ${radius}`)
    if (!(height >= 1 && stand >= 0.5)) throw new Error('garden/water-tank: height must be at least 1 m and stand at least 0.5 m')
    const top = stand + height
    const leg = radius * 0.7
    const parts = [
      // The stand: a deck plate on four legs, from the 0.5 m foundation.
      translate([0, stand - 0.125, 0], box([2 * radius + 0.25, 0.25, 2 * radius + 0.25], steel)),
      ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => translate([sx * leg, (stand - 0.5) / 2, sz * leg], box([0.25, stand + 0.5, 0.25], steel))),
      // The drum and its lid. (Ribs as SDF rings came out jagged on this
      // grid; they are thin hoops below.)
      translate([0, stand + height / 2, 0], cylinder(radius, height, drum)),
      translate([0, top + 0.125, 0], cylinder(radius * 0.6, 0.25, 'plastic.black')),
      // The tap box on the front.
      translate([0, stand + 0.375, radius + 0.0625], box([0.25, 0.25, 0.25], 'brass')),
    ]
    // Two hoops round the drum.
    const thin = []
    for (const f of [0.3, 0.7]) {
      const ring = []
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2
        ring.push([Math.cos(a) * (radius + 0.03), stand + height * f, Math.sin(a) * (radius + 0.03)])
      }
      thin.push(tube(ring, 0.05, { material: 'metal.galvanised', sides: 4 }))
    }
    // Ladder up the front, beside the tap.
    const lx = radius * 0.45
    const lz = Math.sqrt(radius * radius - lx * lx) + 0.15
    for (const x of [lx - 0.2, lx + 0.2]) thin.push(tube([[x, 0, lz], [x, top + 0.4, lz]], 0.025, { material: 'metal.galvanised', sides: 4 }))
    for (let y = 0.3; y < top; y += 0.3) thin.push(tube([[lx - 0.2, y, lz], [lx + 0.2, y, lz]], 0.02, { material: 'metal.galvanised', sides: 4 }))
    // The inflow: a pipe rising from the lid and bending back, as if fed
    // from the gutters above; the outflow, a hose from the tap to the beds.
    thin.push(tube([[0, top + 0.25, -radius * 0.3], [0, top + 0.9, -radius * 0.3], [0, top + 0.9, -radius - 0.5]], 0.06, { material: 'plastic.black', sides: 6 }))
    thin.push(tube(cablePath([0, stand + 0.375, radius + 0.2], [-1.5, 0.08, radius + 1.0], 0.2, 8), 0.035, { material: 'rubber', sides: 4 }))

    return {
      tree: union(...parts),
      thin,
      collisionTree: translate([0, (top - 0.5) / 2, 0], box([2 * radius + 0.25, top + 0.5, 2 * radius + 0.25])),
    }
  },
}
