// From a baked mesh to the vertex data the world shader draws (design.md
// D16). Pure arithmetic on typed arrays, no Three.js and no WebGL, so it can
// be tested in Node; client/world.js wraps the result in a BufferGeometry.
//
// A baked mesh (shared/mesh-format.js) is as small as it can be: three
// corners per triangle and one palette index per triangle. The shader lights
// a whole face at once, in the vertex stage (D1), so every one of a face's
// three vertices must carry everything about the FACE. That is why the
// geometry is not indexed: a vertex shared by two faces could hold only one
// face's normal. What this module adds per vertex:
//
//   normal   the face's unit normal, as three signed bytes (127 = 1.0).
//            Computed here from the corners (counter-clockwise seen from
//            outside, so the cross product points outward); the file does
//            not store it. A byte per axis is far finer than the 32 light
//            levels it ends up choosing between.
//   face     two bytes: the palette index, and a "random" byte that gives
//            each facet a slightly different light so that a surface of
//            many facets does not look airbrushed (D2).
//
// The random byte is a hash of the face's PLANE (its normal and its distance
// from the origin, both rounded), not of the triangle's number. Triangles
// that lie in one plane are one facet to the eye: the two halves of a quad,
// or a wall that the bake has cut into a few large triangles. With a value
// per triangle those would show as a patchwork of triangles on a flat wall;
// with a value per plane the wall is one tone and the next wall another.
// Nothing here uses Math.random, so the same mesh always looks the same.
//
// A triangle without area (two corners in the same place) has no normal. It
// gets (0, 0, 0), is lit as "facing away", and covers no pixels anyway.

// How finely the plane is rounded before hashing: the normal to 1/64 (about
// a degree), the distance to 1/16 m. Two faces closer than that count as one
// plane. Coarser and neighbouring facets of a boulder would share a tone;
// finer and float32 rounding could split a wall.
const NORMAL_STEPS = 64
const DISTANCE_STEPS = 16

/** One byte from four integers: three rounds of multiply-and-xor, enough to look random. */
function hashByte(a, b, c, d) {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77) ^ Math.imul(c, 0xc2b2ae3d) ^ Math.imul(d, 0x27d4eb2f)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return (h ^ (h >>> 15)) >>> 24
}

/**
 * @param {{positions: Float32Array, materials: Uint8Array}} mesh  a baked mesh
 * @returns {{position: Float32Array, normal: Int8Array, face: Uint8Array, vertices: number}}
 *   `position` is the mesh's own array (3 per vertex), `normal` has 3 and
 *   `face` has 2 numbers per vertex, as described in the header.
 */
export function buildWorldAttributes({ positions, materials }) {
  const triangles = materials.length
  if (positions.length !== triangles * 9) {
    throw new Error(`mesh has ${positions.length} position numbers for ${triangles} triangles; expected ${triangles * 9}`)
  }
  const normal = new Int8Array(triangles * 9)
  const face = new Uint8Array(triangles * 6)

  for (let t = 0; t < triangles; t++) {
    const p = t * 9
    const ax = positions[p], ay = positions[p + 1], az = positions[p + 2]
    const ux = positions[p + 3] - ax, uy = positions[p + 4] - ay, uz = positions[p + 5] - az
    const vx = positions[p + 6] - ax, vy = positions[p + 7] - ay, vz = positions[p + 8] - az
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const length = Math.hypot(nx, ny, nz)
    if (length > 0) {
      nx /= length
      ny /= length
      nz /= length
    }
    const distance = nx * ax + ny * ay + nz * az
    const random = hashByte(
      Math.round(nx * NORMAL_STEPS), Math.round(ny * NORMAL_STEPS), Math.round(nz * NORMAL_STEPS),
      Math.round(distance * DISTANCE_STEPS),
    )
    for (let corner = 0; corner < 3; corner++) {
      const n = p + corner * 3
      normal[n] = Math.round(nx * 127)
      normal[n + 1] = Math.round(ny * 127)
      normal[n + 2] = Math.round(nz * 127)
      const f = t * 6 + corner * 2
      face[f] = materials[t]
      face[f + 1] = random
    }
  }
  return { position: positions, normal, face, vertices: triangles * 3 }
}
