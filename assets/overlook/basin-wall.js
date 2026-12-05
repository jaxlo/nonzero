// A side wall of the basin: the 12 m concrete wall down the west and the east
// side of the plaza (scenes/sump.blockout.js, zone site, 'basin-wall'; the
// greybox volumes wall-west and wall-east).
//
//   { asset: 'overlook/basin-wall', at: [-49.5, 0, 13], yaw: 90 * DEG, params: { length: 70 } }
//
// The wall runs along X, centred on the origin, `thickness` thick and
// `height` tall, standing on y = 0 with the usual 0.5 m foundation. Its
// front (+Z) is the inner face, the only one a player sees, so it is placed
// with yaw +90 degrees on the east side (facing west, +X) and -90 on the west
// side. It is the container, so it stays plain enough for what stands in
// front of it to read: everything on its face is cut INTO the wall, never
// built out of it, because the market's stalls and the depot's shed stand
// with their backs against it.
//
//   - pale concrete, darker and water-stained along the bottom 1.5 m, with a
//     moss-green coping band along the top
//   - vertical expansion joints every 6 m and one horizontal joint at half
//     height, grooves 0.5 m wide and 0.25 m deep
//   - a weep hole (a dark slot) in seeded bays at 3 m, with a rust streak
//     under it, and seeded curtains of vine down from the coping
//
// It collides as one plain box, the same box as the greybox wall it stands
// in for. The streaks and vines are thin geometry, a hair in front of the
// face; nothing is in front of the face by more than 3 cm.

import { box, paint, repeat, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel } from '../../src/bake/thin.js'

const FOUNDATION = 0.5
const JOINT = 6 // metres between expansion joints

// A flat strip on the face (the plane z = front), single-sided toward +Z.
function strip(x, top, width, height, z, material) {
  return panel([[x - width / 2, top - height, z], [x + width / 2, top - height, z], [x + width / 2, top, z], [x - width / 2, top, z]], { material, doubleSided: false })
}

export default {
  cellSize: 0.25,
  collisionCellSize: 0.5,

  build({ length = 50, height = 12, thickness = 1, material = 'concrete.light' } = {}, rng) {
    if (!(length >= JOINT && Number.isInteger(length * 2))) throw new Error(`overlook/basin-wall: length must be a multiple of 0.5 m, at least ${JOINT}, got ${length}`)
    if (!(height >= 3 && thickness >= 0.5)) throw new Error('overlook/basin-wall: height must be at least 3 m and thickness at least 0.5 m')
    const L = length / 2
    const front = thickness / 2
    const plain = translate([0, (height - FOUNDATION) / 2, 0], box([length, height + FOUNDATION, thickness]))

    // Bands of colour on the one face, made by boxes sharing the wall's
    // faces: where they tie, the child listed first wins, so the stain and
    // the coping are listed before the wall.
    const stain = translate([0, (1.5 - FOUNDATION) / 2, 0], box([length, 1.5 + FOUNDATION, thickness], 'concrete.stained'))
    const coping = translate([0, height - 0.25, 0], box([length, 0.5, thickness], 'moss.bright'))
    const wall = union(stain, coping, paint(material, plain))

    // Grooves: vertical joints every JOINT metres, and one along the middle.
    const joints = Math.floor(length / JOINT)
    const vertical = translate([-(joints - 1) * JOINT / 2, height / 2, front], repeat('x', JOINT, joints, box([0.5, height + 2, 0.5])))
    const horizontal = translate([0, Math.round(height / 2), front], box([length + 2, 0.5, 0.5]))
    // Weep holes, one in some bays, 3 m up: a dark slot behind the cut.
    const holes = []
    const thin = []
    for (let i = 0; i < joints; i++) {
      const x = -L + JOINT * (i + 0.5) + (length - joints * JOINT) / 2
      if (rng.next() < 0.5) {
        holes.push(x)
        thin.push(strip(x, 2.75, rng.range(0.25, 0.75), rng.range(1, 2.5), front + 0.02, 'rust.streak'))
      }
      if (rng.next() < 0.6) {
        thin.push(strip(x + rng.range(-2, 2), height - 0.5, rng.range(0.75, 2), rng.range(2, 6), front + 0.03, rng.pick(['vine', 'vine.dark', 'leaf.dark'])))
      }
    }
    const cutters = [vertical, horizontal, ...holes.map((x) => translate([x, 3, front], box([0.5, 0.5, 0.5])))]
    const tree = union(
      subtract(wall, ...cutters),
      ...holes.map((x) => translate([x, 3, front - 0.5], box([0.5, 0.5, 0.5], 'void'))),
    )
    return { tree, thin: mergeMeshes(thin), collisionTree: plain }
  },
}
