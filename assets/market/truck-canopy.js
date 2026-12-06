// What turns the market's kei truck into a stall (scenes/sump.blockout.js,
// zone M, 'kei-truck': "converted to a stall and parked in the west row"):
// a striped canopy on four poles over the truck, a counter along its lane
// side, a lit menu board, a neon sign on the canopy's front edge and a string
// of lamps under it.
//
//   { asset: 'market/truck-canopy', at: [37.5, 0, 4], yaw: -90 * DEG }
//
// The truck itself is the prop 'props/kei-truck' (1.5 by 1.8 by 3.4 m, owned
// by the props fragment and placed by it at the same spot); this asset is
// built round that footprint and stands on its own. Its origin is the middle
// of its footprint on the ground, its front (+Z) is the side the customers
// stand on. The footprint is 4.5 m along X (between the stalls either side
// of the truck) by 3 m along Z, from the wall at z = -1.5 to the edge of the
// lane at z = +1.5: nothing here reaches into the lane.
//
// The canopy slopes from 3.25 m at the wall to 2.75 m at the front, over the
// stall and not over the lane, as design.md section 6 asks of awnings. The
// counter is a board at 1 m on two trestles along the truck's side, at z
// 0.8 to 1.2, standing on its own whatever shape the truck turns out to be.
//
// All thin geometry, which never collides, so the asset returns a
// `collisionTree` of its own: one plain box over the whole footprint, from
// below the ground to just above the canopy's high edge (3.3 m), as the
// other stalls have (props/stall). Without it only the truck (1.8 m) stopped
// anything, and the follow camera of a player in the lane facing east swung
// back through the canopy and the sign and ended under the awning, behind
// the counter. The box stops the camera's boom in the lane instead, and no
// player stands under the canopy anyway: the truck fills it.

import { box, translate } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'
import { bulbs, cuboid, glyphs } from './_parts.js'

export default {
  collisionCellSize: 0.5,

  build({ stripes = ['awning.orange', 'awning.yellow'], glow = 'neon.lime', menu = 'screen.amber' } = {}, rng) {
    if (!(Array.isArray(stripes) && stripes.length >= 1)) throw new Error('market/truck-canopy: stripes must be a list of materials')
    const half = 2.25
    const back = { z: -1.5, y: 3.25 }
    const front = { z: 1.5, y: 2.75 }
    const parts = []

    // Poles: two against the wall, two at the front corners.
    for (const x of [-2.1, 2.1]) {
      parts.push(tube([[x, -0.25, -1.4], [x, back.y, -1.4]], 0.05, { material: 'bamboo', sides: 6 }))
      parts.push(tube([[x, -0.25, 1.35], [x, front.y + 0.05, 1.35]], 0.05, { material: 'bamboo', sides: 6 }))
    }
    // The canopy: stripes along the slope, then a valance hanging off the front.
    const count = 6
    for (let i = 0; i < count; i++) {
      const x0 = -half + (i * 2 * half) / count
      const x1 = -half + ((i + 1) * 2 * half) / count
      const material = stripes[i % stripes.length]
      parts.push(panel([[x0, front.y, front.z], [x1, front.y, front.z], [x1, back.y, back.z], [x0, back.y, back.z]], { material, thickness: 0.04 }))
      parts.push(cuboid([(x0 + x1) / 2, front.y - 0.15, front.z - 0.01], [x1 - x0, 0.3, 0.02], material))
    }
    // Lamps along the valance and the neon sign standing on the front edge.
    parts.push(...bulbs([[-half, front.y - 0.32, front.z - 0.05], [half, front.y - 0.32, front.z - 0.05]], 0.45, 'lamp.warm'))
    parts.push(cuboid([0, front.y + 0.35, front.z - 0.1], [2.5, 0.6, 0.08], 'metal.black'))
    parts.push(cuboid([0, front.y + 0.35, front.z - 0.05], [2.36, 0.46, 0.02], glow))
    parts.push(...glyphs({ u: [-1.1, 1.1], v: [front.y + 0.16, front.y + 0.54], at: front.z - 0.04 }, rng, { material: 'neon.white' }))
    for (const x of [-1, 1]) parts.push(tube([[x, front.y, front.z - 0.1], [x, front.y + 0.05, front.z - 0.1]], 0.02, { material: 'metal.dark', sides: 4 }))

    // The counter: a board on two trestles along the truck's side.
    parts.push(cuboid([0, 1, 1], [2.5, 0.06, 0.4], 'wood.pale'))
    for (const x of [-1.1, 1.1]) parts.push(cuboid([x, 0.485, 1], [0.05, 0.97, 0.35], 'metal.dark'))
    // On it: a pot on a burner, bowls, bottles.
    parts.push(cuboid([-0.8, 1.08, 1], [0.35, 0.1, 0.3], 'metal.black'))
    parts.push(cuboid([-0.8, 1.25, 1], [0.3, 0.25, 0.3], 'metal.light'))
    for (let k = 0; k < 4; k++) parts.push(cuboid([0.05 + k * 0.2, 1.07, 1.05], [0.14, 0.08, 0.14], rng.pick(['plastic.white', 'plastic.red', 'plastic.blue'])))
    for (let k = 0; k < 3; k++) parts.push(cuboid([0.95 + k * 0.1, 1.15, 0.95], [0.06, 0.24, 0.06], rng.pick(['glass.green', 'plastic.red', 'plastic.yellow'])))

    // The menu board, hung from the canopy by the right-hand front pole.
    parts.push(cuboid([1.45, 2.05, 1.3], [0.8, 0.6, 0.05], 'metal.black'))
    parts.push(cuboid([1.45, 2.05, 1.33], [0.7, 0.5, 0.02], menu))
    parts.push(...glyphs({ u: [1.15, 1.75], v: [1.9, 2.2], at: 1.34 }, rng, { material: 'neon.white' }))
    for (const x of [1.15, 1.75]) parts.push(tube([[x, 2.35, 1.3], [x, front.y - 0.3, 1.3]], 0.01, { material: 'metal.dark', sides: 3 }))

    // The footprint (4.5 by 3 m) up to 3.3 m, from 0.5 m below the ground.
    return { thin: mergeMeshes(parts), collisionTree: translate([0, 1.4, 0], box([2 * half, 3.8, 3])) }
  },
}
