// The tower of the hab block (B3): the newest, cleanest building on the
// plaza, and the one with something growing on it.
// scenes/sump.blockout.js, volume 'b3-tower': 25 by 7 m, 32 m tall, x -49
// to -24 and z 41 to 48 in the Sump, behind the podium whose roof is the
// garden. Its front (+Z here) is the face that is seen, so it is placed
// turned to face south:
//
//   { asset: 'hab/tower', at: [-36.5, 0, 44.5], yaw: Math.PI }
//
// It is the kit's shell (assets/kit/shell.js: nine storeys of 3.5 m and a
// 0.5 m parapet, 32 m) in white render, dressed on its front:
//   - below the garden floor (+9 m) the front is filled flush, since the
//     podium stands against it there; at the garden floor a door opens onto
//     the garden, with a lamp over it;
//   - green climbs the wall between the windows from the garden up;
//   - from the fifth floor up (+17.5 m, so well over 6 m above the garden
//     walk) seeded windows have a balcony with a planter and a railing;
//   - on the roof, for the skyline: a lift house, a water tank on legs
//     and a mast with a red light.
// The big sign on this face is its own asset (hab/sign) and placed by the
// fragment.
//
// Collides as the shell does: one plain box.

import shell from '../kit/shell.js'
import { box, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, railing, tube } from '../../src/bake/thin.js'

const WIDTH = 25
const DEPTH = 7
const FLOORS = 9
const STOREY = 3.5
const FRONT = DEPTH / 2 // the front face, z
const GARDEN = 9 // the garden floor against the front
const WINDOW_X = [-9, -6, -3, 0, 3, 6, 9] // the shell's window columns on this face (spacing 3)
const DOOR = { x: 1.5, width: 2, height: 2.5 }
// The window column the big sign (hab/sign) covers: no balconies there. The
// fragment hangs the sign over it, at world x = tower x - SIGN_X (yaw 180).
export const SIGN_X = -9

export default {
  collisionCellSize: 0.5,

  build(params, rng) {
    const { tree: shellTree, thin: lights, collisionTree } = shell.build({
      width: WIDTH, depth: DEPTH, floors: FLOORS, parapet: 0.5,
      windows: 'grid', ground: 'blank', lit: 0.3,
      walls: 'plaster.white', trim: 'concrete.cool',
    }, rng)

    // Flush below the garden floor (the windows there would look into the
    // podium), then the garden door cut back into it.
    const fill = translate([0, (GARDEN + 0.75 - 0.5) / 2, FRONT - 0.375], box([WIDTH, GARDEN + 0.75 + 0.5, 0.75], 'plaster.white'))
    const doorCut = translate([DOOR.x, GARDEN + DOOR.height / 2, FRONT], box([DOOR.width, DOOR.height, 1.5]))
    const doorLeaf = translate([DOOR.x, GARDEN + DOOR.height / 2, FRONT - 0.75], box([DOOR.width, DOOR.height, 0.5], 'glass.dark'))
    const lamp = translate([DOOR.x, GARDEN + DOOR.height + 0.5, FRONT + 0.25], box([1, 0.5, 0.5], 'lamp.warm'))

    // Balconies: from the fifth floor up, under about a third of the windows.
    const balconies = []
    const balconyThin = []
    for (let floor = 5; floor < FLOORS; floor++) {
      const y = floor * STOREY
      for (const x of WINDOW_X) {
        if (rng.next() > 0.3 || x === SIGN_X) continue
        balconies.push(
          translate([x, y - 0.25, FRONT + 0.625], box([2.5, 0.5, 1.25], 'concrete.pale')),
          // A planter along the balcony's front edge, and the plants in it.
          translate([x, y + 0.375, FRONT + 1], box([2.5, 0.75, 0.5], 'concrete.light')),
          translate([x + rng.range(-0.5, 0.5), y + 1, FRONT + 1], box([1.5, 0.5, 0.5], rng.pick(['leaf', 'leaf.sun', 'fern']))),
          translate([x + rng.range(-0.5, 0.5), y + 1.25, FRONT + 0.875], box([0.75, 0.5, 0.5], rng.pick(['leaf.lime', 'flower.pink', 'leaf.light']))),
        )
        balconyThin.push(railing([[x - 1.25, y, FRONT + 1.25], [x + 1.25, y, FRONT + 1.25]], { material: 'metal.galvanised', height: 1.1, spacing: 0.625, rails: 2, radius: 0.025 }))
        // Something trailing over the planter's edge.
        const hang = rng.range(0.5, 1.75)
        const from = x + rng.range(-1, 0.25)
        balconyThin.push(panel([[from, y - hang, FRONT + 1.3], [from + 0.75, y - hang, FRONT + 1.3], [from + 0.75, y + 0.75, FRONT + 1.3], [from, y + 0.75, FRONT + 1.3]], { material: 'vine', thickness: 0.04 }))
      }
    }

    // Green climbing the wall between the window columns, from the garden.
    const climbers = []
    for (const x of [-7.5, -4.5, 4.5, 10.75]) {
      const top = GARDEN + rng.range(5, 13)
      climbers.push(panel([[x - 0.5, GARDEN, FRONT + 0.06], [x + 0.5, GARDEN, FRONT + 0.06], [x + 0.5, top, FRONT + 0.06], [x - 0.5, top, FRONT + 0.06]], { material: rng.pick(['vine', 'leaf', 'vine.dark']), thickness: 0.04 }))
      // A brighter tuft at the top of each.
      climbers.push(panel([[x - 0.625, top - 1, FRONT + 0.11], [x + 0.625, top - 1, FRONT + 0.11], [x + 0.375, top + 0.5, FRONT + 0.11], [x - 0.375, top + 0.5, FRONT + 0.11]], { material: 'leaf.lime', thickness: 0.04 }))
    }

    // The roof: a lift house, a water tank up on legs and a mast with a
    // warning light, so the skyline the whole plaza sees is not one flat
    // line (the tank alone hid behind the parapet from the court).
    const roof = FLOORS * STOREY
    const liftHouse = translate([2, roof + 1.5, 0.5], box([4, 3.5, 4], 'plaster.white'))
    const tank = translate([-7, roof + 3.75, -0.5], box([3, 2.5, 2.5], 'metal.galvanised'))
    const legs = [[-8.25, -1.5], [-5.75, -1.5], [-8.25, 0.5], [-5.75, 0.5]].map(([x, z]) =>
      tube([[x, roof - 0.25, z], [x, roof + 2.5, z]], 0.1, { material: 'metal.dark' }))
    const mast = [
      tube([[8, roof - 0.5, 0], [8, roof + 7, 0]], 0.1, { material: 'metal.dark' }),
      tube([[8, roof + 7, 0], [8, roof + 7.25, 0]], 0.18, { material: 'led.red' }),
    ]

    const tree = union(lamp, doorLeaf, subtract(union(shellTree, fill), doorCut), ...balconies, liftHouse, tank)
    return {
      tree,
      thin: mergeMeshes([...(lights ?? []), ...balconyThin, ...climbers, ...legs, ...mast]),
      collisionTree,
    }
  },
}
