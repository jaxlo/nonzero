// A culvert outfall in a trench wall: the round mouth of a drain that empties
// into the trench, with a grille over it and the stain of everything that
// has run out of it. The trench's mid-scale landmark: something to walk
// toward between the lamps (scenes/sump.blockout.js, zone T).
//
//   { asset: 'trench/culvert', at: [x, -3, 24], yaw: Math.PI }   // in the north wall
//
// The wall is the plane z = 0 and the culvert stands off it toward +Z; the
// origin is on the trench floor at the foot of the wall, under the mouth,
// whose centre is `centre` above the floor (high enough to clear the pipe
// run along the foot). Asset convention: front +Z, origin on the ground.
//
// What it is made of:
//   - a concrete ring 0.375 m proud of the wall on a square headwall plate,
//     turned to face +Z (one turn about X: exact, see docs/authoring.md 8);
//   - the dark inside of the pipe, set back from the lip;
//   - a grille of rusted bars across the mouth (thin);
//   - a fan of algae and rust down the wall from the lip to the floor, and
//     a dark wet tongue on the floor in front (thin).
// It is high on the wall and behind the pipes, so nothing collides.

import { box, cylinder, rotateX, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, tube } from '../../src/bake/thin.js'
import { decal } from './_decal.js'

const PROUD = 0.375

export default {
  cellSize: 0.0625,
  collision: false,

  build({ radius = 0.6, centre = 1.75 } = {}) {
    if (!(radius >= 0.3 && centre - radius - 0.25 >= 0.75)) throw new Error('trench/culvert: radius must be 0.3 m or more, and the mouth must clear the pipes (its bottom 1 m or more above the floor)')
    const inner = radius - 0.125
    // An upright cylinder turned a quarter about X lies along Z.
    const along = (r, length, z0, material) => translate([0, centre, z0 + length / 2], rotateX(Math.PI / 2, cylinder(r, length, material)))
    const plate = translate([0, centre, 0.125], box([2 * radius + 0.5, 2 * radius + 0.5, 0.25], 'concrete.pale'))
    const ring = subtract(along(radius, PROUD, 0, 'concrete.light'), along(inner, PROUD + 0.5, -0.25))
    const dark = along(inner + 0.01, 0.125, -0.0625, 'void')
    const tree = union(ring, plate, dark)

    const thin = []
    for (let x = -inner + 0.15; x < inner - 0.1; x += 0.15) {
      const h = Math.sqrt(inner * inner - x * x) - 0.02
      thin.push(tube([[x, centre - h, PROUD - 0.1], [x, centre + h, PROUD - 0.1]], 0.018, { material: 'rust', sides: 4 }))
    }
    thin.push(tube([[-inner, centre, PROUD - 0.1], [inner, centre, PROUD - 0.1]], 0.025, { material: 'rust.dark', sides: 4 }))
    // The stain: from under the lip, on the wall, out to the floor.
    const lip = centre - radius - 0.25 // the bottom of the headwall plate
    const z = 0.131 // in front of the wall dressing's plinth (0.125 proud)
    thin.push(decal([[-radius * 0.9, 0.02, z], [radius * 0.9, 0.02, z], [radius * 0.5, lip, z], [-radius * 0.5, lip, z]], [0, 0, 1], 'algae'))
    thin.push(decal([[-0.2, 0.025, z + 0.005], [0.25, 0.025, z + 0.005], [0.15, lip, z + 0.005], [-0.12, lip, z + 0.005]], [0, 0, 1], 'rust.streak'))
    thin.push(decal([[-radius, 0.022, 0.6], [-0.4, 0.022, 2.4], [0.5, 0.022, 2.2], [radius, 0.022, 0.6]], [0, 1, 0], 'soil.wet'))
    return { tree, thin: mergeMeshes(thin) }
  },
}
