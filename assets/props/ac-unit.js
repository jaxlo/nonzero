// An air-conditioner's outdoor unit: the blockout's prop kind 'ac-unit',
// nominal box 1 x 0.9 x 0.5 m (propKinds in scenes/sump.blockout.js), front
// +Z, back against a wall in the plane z = -0.25. The alley has them on the
// ground and hung 7 m up its walls.
//
// A pale box with the fan's round well cut into its front (a cylinder turned
// about X, the one rotation the mesher keeps exact), a grille of thin bars
// across the well, a louvred side, and copper pipes leaving the side for the
// wall. `mount` says what holds it up:
//   'ground'  a concrete pad from the foundation to 0.15 m;
//   'wall'    two steel brackets from the wall, and nothing under it
//             (the props fragment picks this for every unit above the ground).
//
// Seeded: the body colour, a rust streak, and how dirty the grille is.
// It collides as its nominal box; the hung ones are out of reach anyway.

import { box, cylinder, rotateX, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const W = 1
const H = 0.9
const D = 0.5
const BASE = 0.15 // the body's underside: a pad or the brackets below it
const FAN = { x: 0.15, y: BASE + 0.375, r: 0.28 }

export default {
  cellSize: 0.05,
  collisionCellSize: 0.1,

  build({ mount = 'ground' } = {}, rng) {
    if (mount !== 'ground' && mount !== 'wall') throw new Error(`props/ac-unit: mount must be 'ground' or 'wall', got '${mount}'`)
    const shell = rng.pick(['plastic.white', 'metal.light', 'metal.galvanised', 'paint.cream'])

    const body = translate([0, BASE + (H - BASE) / 2, 0], box([W, H - BASE, D], shell))
    // The fan well, 15 cm deep, with a dark hub at its back.
    const well = translate([FAN.x, FAN.y, D / 2], rotateX(Math.PI / 2, cylinder(FAN.r, 0.3)))
    const hub = translate([FAN.x, FAN.y, D / 2 - 0.15], rotateX(Math.PI / 2, cylinder(0.08, 0.1, 'metal.black')))
    // The louvres on the right (-X) end of the front: three slots.
    const louvres = translate([-0.3, BASE + 0.15, D / 2], union(...[0, 1, 2].map((i) => translate([0, i * 0.2, 0], box([0.3, 0.1, 0.1])))))
    const parts = [subtract(body, well, louvres), hub]
    if (mount === 'ground') parts.push(translate([0, (BASE - 0.5) / 2, 0], box([W, BASE + 0.5, D], 'concrete.dark')))

    const thin = []
    // The grille: horizontal bars across the well.
    const z = D / 2 - 0.01
    for (let i = -2; i <= 2; i++) {
      const y = FAN.y + i * 0.11
      const half = Math.sqrt(FAN.r * FAN.r - (i * 0.11) ** 2)
      thin.push(tube([[FAN.x - half, y, z], [FAN.x + half, y, z]], 0.008, { material: 'metal.dark', sides: 4 }))
    }
    // Two fan blades, dark, behind the grille.
    thin.push(panel([[FAN.x - 0.24, FAN.y - 0.04, D / 2 - 0.1], [FAN.x + 0.24, FAN.y - 0.04, D / 2 - 0.1], [FAN.x + 0.24, FAN.y + 0.04, D / 2 - 0.1], [FAN.x - 0.24, FAN.y + 0.04, D / 2 - 0.1]], { material: 'metal.black', thickness: 0.01 }))
    thin.push(panel([[FAN.x - 0.04, FAN.y - 0.24, D / 2 - 0.1], [FAN.x + 0.04, FAN.y - 0.24, D / 2 - 0.1], [FAN.x + 0.04, FAN.y + 0.24, D / 2 - 0.1], [FAN.x - 0.04, FAN.y + 0.24, D / 2 - 0.1]], { material: 'metal.black', thickness: 0.01 }))
    // Copper pipes out of the right end, bending back into the wall.
    for (const [dy, r] of [[0.15, 0.02], [0.27, 0.014]]) {
      const y = BASE + dy
      thin.push(tube([[-W / 2, y, 0.05], [-W / 2 - 0.08, y, 0.05], [-W / 2 - 0.08, y, -D / 2 + 0.01]], r, { material: 'copper', sides: 5 }))
    }
    // A rust streak down the front from under the grille.
    if (rng.next() < 0.5) {
      const x = FAN.x + rng.range(-0.15, 0.15)
      const zf = D / 2 + 0.004
      thin.push(panel([[x - 0.05, BASE + 0.02, zf], [x + 0.05, BASE + 0.02, zf], [x + 0.03, FAN.y - FAN.r, zf], [x - 0.03, FAN.y - FAN.r, zf]], { material: 'rust.streak', doubleSided: false }))
    }
    if (mount === 'wall') {
      // Two angle brackets: a rail under the body and a strut to the wall.
      for (const x of [-0.35, 0.35]) {
        thin.push(tube([[x, BASE - 0.03, -D / 2], [x, BASE - 0.03, D / 2]], 0.03, { material: 'metal.dark', sides: 4 }))
        thin.push(tube([[x, BASE - 0.4, -D / 2], [x, BASE - 0.05, D / 2 - 0.05]], 0.025, { material: 'metal.dark', sides: 4 }))
      }
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, mount === 'ground' ? (H - 0.5) / 2 : H / 2, 0], box([W, mount === 'ground' ? H + 0.5 : H, D])),
    }
  },
}
