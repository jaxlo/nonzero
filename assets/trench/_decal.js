// Helper for the trench's assets (not an asset: the name starts with '_').
//
// A decal is a flat quad laid a few millimetres in front of a surface: a
// stain on a wall, moss or a puddle on the floor, a painted line. It is seen
// from one side only, so it is drawn single-sided: a double-sided panel puts
// two faces in the same plane, and the preview (and, at a distance, the
// game's depth buffer) cannot tell which is in front, so it flickers between
// the front and the magenta of a back face.
//
// decal(corners, facing, material) takes the four corners in either order
// round the quad and turns them so the quad's front faces along `facing`
// (an [x, y, z] direction: [0, 1, 0] for a floor, [0, 0, 1] for a wall
// facing +Z), so callers never have to work out a winding by hand.

import { panel } from '../../src/bake/thin.js'

export function decal(corners, facing, material) {
  const [a, b, c, d] = corners
  const sub = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]]
  const u = sub(c, a)
  const v = sub(d, b)
  // panel's front normal is the cross product of the diagonals (thin.js).
  const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
  const along = n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2]
  return panel(along >= 0 ? corners : [...corners].reverse(), { material, doubleSided: false })
}
