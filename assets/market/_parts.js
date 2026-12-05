// Shared pieces for the market's assets (zone M of the Sump). Not an asset:
// the "_" in the file name tells the bake to skip it.
//
// Almost everything in the market hangs above the stalls, out of reach, so
// it is written as thin geometry (src/bake/thin.js): exact boxes and quads at
// a fixed cost of 12 triangles a box, with no grid to round them off and no
// bake time to speak of. Three helpers cover it:
//
//   cuboid(centre, size, material)   an axis-aligned box, 12 triangles
//   glyphs(rect, rng, options)       neon "lettering": a row or column of
//                                    made-up characters, each two to four
//                                    strokes, flat on a plane
//   bulbs(path, spacing, material)   small lamps hung along a polyline, for
//                                    festoon strings
//
// The lettering is not text. Each character is a square cell (0.3 m unless
// told otherwise) with a stroke across, one down and up to two more, which
// at the distance a player reads a sign looks like dense shop lettering in a
// script the player does not know, and costs 2 triangles a stroke.

import { panel } from '../../src/bake/thin.js'

/**
 * An axis-aligned box of thin geometry.
 * @param {number[]} centre  [x, y, z]
 * @param {number[]} size    [w, h, d], full sizes
 * @param {string} material
 */
export function cuboid([x, y, z], [w, h, d], material) {
  const a = w / 2
  const b = h / 2
  // A quad in the plane z = centre, extruded by d: panel() makes it a closed box.
  return panel([[x - a, y - b, z], [x + a, y - b, z], [x + a, y + b, z], [x - a, y + b, z]], { material, thickness: d })
}

/**
 * Made-up lettering on a flat face. The face is the rectangle `rect` in a
 * plane of constant `axis` (the plane the strokes lie in), seen from the side
 * `facing` (+1 or -1 along that axis). Characters run along the rectangle's
 * longer side.
 *
 * @param {{ u: [number, number], v: [number, number], at: number }} rect
 *   u and v are the [min, max] of the two in-plane coordinates: for axis 'z'
 *   u is x and v is y; for axis 'x' u is z and v is y.
 * @param {{ next: () => number }} rng
 * @param {{ axis?: 'x' | 'z', facing?: 1 | -1, material?: string, maxCell?: number }} options
 * @returns {object[]} meshes
 */
export function glyphs({ u, v, at }, rng, { axis = 'z', facing = 1, material = 'neon.white', maxCell = 0.3 } = {}) {
  const width = u[1] - u[0]
  const height = v[1] - v[0]
  const along = width >= height ? 'u' : 'v' // characters follow the long side
  const length = along === 'u' ? width : height
  // Square cells no bigger than maxCell (or the short side), in one line
  // centred across the short side.
  const cell = Math.min(width, height, maxCell)
  const count = Math.max(1, Math.floor(length / cell))
  const offset = length / count
  const size = cell * 0.76
  const bar = Math.max(0.025, cell * 0.1)
  const meshes = []
  // A point in the sign's plane, from in-plane (s, t), lifted 1 cm off it.
  const point = (s, t) => (axis === 'z' ? [s, t, at + facing * 0.01] : [at + facing * 0.01, t, s])
  // A rectangle of the plane, wound so its front faces `facing`.
  const rect = (s0, t0, s1, t1) => {
    const corners = [point(s0, t0), point(s1, t0), point(s1, t1), point(s0, t1)]
    // The order above faces +Z in the 'z' plane but -X in the 'x' plane
    // (z cross y is -x), so 'x' flips it, and facing -1 flips it again.
    const flip = (axis === 'x') !== (facing < 0)
    return panel(flip ? corners.reverse() : corners, { material, doubleSided: false })
  }
  for (let i = 0; i < count; i++) {
    // The character's square, by its lower-left corner (s0, t0).
    const s0 = along === 'u' ? u[0] + i * offset + (offset - size) / 2 : (u[0] + u[1] - size) / 2
    const t0 = along === 'u' ? (v[0] + v[1] - size) / 2 : v[1] - (i + 1) * offset + (offset - size) / 2
    // A stroke across and one down in every character, and up to two more
    // of any kind, so that none is a lone bar.
    const kinds = [0, 1]
    for (let extra = Math.floor(rng.next() * 3); extra > 0; extra--) kinds.push(Math.floor(rng.next() * 3))
    for (const kind of kinds) {
      const r = rng.next()
      if (kind === 0) meshes.push(rect(s0, t0 + r * (size - bar), s0 + size, t0 + r * (size - bar) + bar)) // across
      else if (kind === 1) meshes.push(rect(s0 + r * (size - bar), t0, s0 + r * (size - bar) + bar, t0 + size)) // down
      else meshes.push(rect(s0 + r * size * 0.4, t0 + size * 0.5, s0 + r * size * 0.4 + size * 0.5, t0 + size * 0.5 + bar)) // short dash
    }
  }
  return meshes
}

/**
 * Little lamps hung below a polyline (a cable), one every `spacing` metres
 * along it, each a 10 cm cube 12 cm under the cable on a short drop.
 * @param {number[][]} path
 * @param {number} spacing
 * @param {string} material  an emissive name
 */
export function bulbs(path, spacing, material = 'lamp.warm') {
  const meshes = []
  let carried = spacing / 2
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    let s = carried
    while (s < length) {
      const f = s / length
      const p = a.map((value, k) => value + (b[k] - value) * f)
      meshes.push(cuboid([p[0], p[1] - 0.12, p[2]], [0.1, 0.1, 0.1], material))
      meshes.push(cuboid([p[0], p[1] - 0.04, p[2]], [0.02, 0.08, 0.02], 'plastic.black'))
      s += spacing
    }
    carried = s - length
  }
  return meshes
}
