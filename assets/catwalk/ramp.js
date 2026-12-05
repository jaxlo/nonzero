// Ramp R1 (scenes/sump.blockout.js, zone R1): the obvious way up to the
// catwalk, 6 m in 15 m (21.8 degrees) along the overlook edge, 3 m wide.
//
//   { asset: 'catwalk/ramp', at: [13, 0, -20.5], yaw: Math.PI / 2 }
//
// The origin is the middle of the ramp's foot on the ground; it climbs `rise`
// over `run` toward +Z, so the placement's yaw turns it toward the top.
//
// A solid concrete wedge (nobody may walk under a ramp: docs/authoring.md
// section 9), its toe buried half a metre like the greybox ramp's, so it
// meets the plaza in a clean line. What keeps it from being a blank grey
// wedge seen from the plaza:
//   - recessed panels down both flanks, cut 0.125 m deep between piers
//     every 2.5 m, under a coping 0.5 m deep that follows the slope;
//   - steel anti-slip strips across the walking surface every 0.5 m (thin,
//     2 cm proud, so the feet ride over them);
//   - an open railing up each side with a kick plate, and a neon line under
//     the coping on the +X flank (the void side when placed as R1).
//
// What a player collides with: the wedge, and a wall 1.1 m tall up each
// side where the railings are.

import { box, halfSpace, intersect, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, railing, tube } from '../../src/bake/thin.js'

const RAIL_HEIGHT = 1.1
const FOUNDATION = 0.5
const BAY = 2.5 // pier spacing along the flanks
const RECESS = 0.125 // depth of the flank panels: one cell

export default {
  cellSize: 0.125,

  build({ rise = 6, run = 15, width = 3, material = 'concrete.pale', panels = 'concrete.stained', strip = 'metal.galvanised', rail = 'paint.yellow', neon = 'neon.cyan' } = {}) {
    if (!(rise > 0 && run > 0 && width >= 1.5)) throw new Error('catwalk/ramp: rise and run must be positive and width at least 1.5 m')
    if (rise / run > Math.tan(Math.PI / 6) + 1e-9) throw new Error(`catwalk/ramp: ${(Math.atan(rise / run) * 180 / Math.PI).toFixed(1)} degrees is steeper than the 30 the layout allows`)
    const tan = rise / run
    const buried = FOUNDATION / tan
    const half = width / 2
    // Everything below the walking slope, raised by `offset`.
    const under = (offset, m) => halfSpace([0, 1, -tan], offset, m)
    const block = (w, extra, m) => translate([0, (rise + extra - FOUNDATION) / 2, (run - buried) / 2], box([w, rise + extra + FOUNDATION, run + buried], m))

    const body = intersect(block(width, 0, material), under(0, material))
    // Flank panels: a box per bay, cut into both sides below a 0.5 m coping
    // and above a 0.25 m plinth. Each cutter is cut by the slope itself, so
    // the panels' tops run parallel to the walking surface.
    const cutters = []
    for (let z = BAY / 2; z < run - 0.5; z += BAY) {
      const depthTop = z * tan - 0.5 // the coping's underside at the bay's middle
      if (depthTop < 0.5) continue // too low at the foot for a panel
      for (const side of [-1, 1]) {
        const cutter = translate([side * half, 0.25 + 50, z], box([2 * RECESS, 100, BAY - 0.5], panels))
        cutters.push(intersect(cutter, under(-0.5, panels)))
      }
    }
    // A cut face keeps the material of what it cut, so the panels' colour
    // comes from a core one recess narrower and a little lower, which shows
    // only in the cuts. It is listed first: where two surfaces meet, the
    // first child's colour wins.
    const core = intersect(block(width - 2 * RECESS, 0, panels), under(-0.25, panels), halfSpace([0, 0, 1], run - 0.25, panels))
    const tree = cutters.length > 0 ? union(core, subtract(body, ...cutters)) : body

    const thin = []
    for (let z = 0.5; z < run; z += 0.5) {
      const y = z * tan + 0.02
      thin.push(panel([[-half + 0.25, y, z - 0.05], [half - 0.25, y, z - 0.05], [half - 0.25, y, z + 0.05], [-half + 0.25, y, z + 0.05]], { material: strip, thickness: 0.02 }))
    }
    for (const side of [-1, 1]) {
      const x = side * (half - 0.05)
      thin.push(railing([[x, 0, 0], [x, rise, run]], { material: rail, height: RAIL_HEIGHT, spacing: 1.5 }))
      const k = side * (half - 0.02)
      thin.push(panel([[k, 0, 0], [k, rise, run], [k, rise + 0.15, run], [k, 0.15, 0]], { material: rail, thickness: 0.03 }))
    }
    if (neon) thin.push(tube([[half + 0.04, -0.25, 0.5], [half + 0.04, rise - 0.2 - 0.5 * tan, run - 0.5]], 0.025, { material: neon, sides: 4 }))

    const fences = [-1, 1].map((side) => translate([side * (half - 0.125), 0, 0], intersect(block(0.25, RAIL_HEIGHT), under(RAIL_HEIGHT))))
    return { tree, thin: mergeMeshes(thin), collisionTree: union(intersect(block(width, 0), under(0)), ...fences) }
  },
}
