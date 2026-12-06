// From a baked mesh to the vertex data the world shader draws (design.md
// D16, D25). Pure arithmetic on typed arrays (Three.js only for its
// half-float conversion), no WebGL, so it can be tested in Node;
// client/world.js wraps the result in a BufferGeometry.
//
// A baked mesh (shared/mesh-format.js) is as small as it can be: three
// corners per triangle and one palette index per triangle. The shader lights
// a whole face at once, in the vertex stage (D1), so every one of a face's
// three vertices must carry everything about the FACE. That is why the
// geometry is not indexed: a vertex shared by two faces could hold only one
// face's normal. What this module adds per vertex (buildWorldAttributes, and
// buildCreases for `edge`):
//
//   normal   the face's unit normal, as three signed bytes (127 = 1.0).
//            Computed here from the corners (counter-clockwise seen from
//            outside, so the cross product points outward); the file does
//            not store it. A byte per axis is far finer than the 32 light
//            levels it ends up choosing between.
//   face     two bytes: the palette index, and a "random" byte that gives
//            each facet a slightly different light so that a surface of
//            many facets does not look airbrushed (D2).
//   edge     three half floats: how far this vertex is, in metres, from each
//            of its triangle's three edges that is a CREASE (D25, the edge
//            grime). See "Creases" below. Separate, because only the level
//            needs it and only while the edge grime is on: it takes the
//            Sump's load from about 70 ms to about 420 ms and adds 5.3 MB
//            of vertex data (client/world.js adds it when the switch is on).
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
//
// Creases
// -------
// The edge grime (world-material.js) darkens a noisy band along the real
// edges of the world: where a wall meets the floor, round a window, along a
// kerb. A pixel finds its distance to them without any search, because the
// distance from a point of a triangle to the line through one of its edges
// changes LINEARLY across the triangle. So component k of `edge` is the
// distance to the edge opposite corner k: at corner k that is the height of
// the triangle over that edge, at the two corners ON the edge it is 0, and
// the rasteriser's interpolation gives every pixel its exact distance. The
// smallest of the three components is the distance to the nearest crease.
//
// Not every edge of a triangle is a crease: a flat wall is several
// triangles, and the lines between them are not edges anyone can see. An
// edge is a crease unless another triangle that it folds into by less than
// CREASE_ANGLE has exactly the same two corners. A non-crease edge gets
// NO_CREASE at all three corners, which interpolates to NO_CREASE
// everywhere: never near.
//
// design.md D25 asked for "no triangle in the same plane": any fold at all.
// On the Sump that drew every facet of the soft-meshed shapes (bushes,
// boulders, the fig's roots), whose neighbouring facets meet at a few
// degrees: they read as wireframes (screenshots of 2026-12-06). A fold of
// CREASE_ANGLE or more is an edge the eye sees as one: the corner of a
// box, a kerb, a bevel of 45 degrees.
//
// "Exactly the same corners" means that a T-junction (an edge that meets
// two shorter edges of its neighbours, which planar simplification leaves
// behind) counts as a crease, and a faint false line of grime can cross a
// flat wall there. The maintainer accepted that as part of the look (D25)
// rather than pay for finding them.
//
// Half floats: two bytes a number, so six a vertex. A half float has 11
// bits of precision, about 1 mm at a distance of 1 m, far finer than any
// band of grime; it can hold up to 65504, so NO_CREASE fits.

import { DataUtils } from 'three'

const { toHalfFloat } = DataUtils

// How finely the plane is rounded before hashing: the normal to 1/64 (about
// a degree), the distance to 1/16 m. Two faces closer than that count as one
// plane. Coarser and neighbouring facets of a boulder would share a tone;
// finer and float32 rounding could split a wall.
const NORMAL_STEPS = 64
const DISTANCE_STEPS = 16

// The smallest fold, between the normals of two triangles that share an
// edge, that makes the edge a crease. Two triangles that share an edge and
// whose normals agree lie in one plane, so the normals are all it takes.
const CREASE_ANGLE = 30 // degrees
const CREASE_COS = Math.cos(CREASE_ANGLE * Math.PI / 180)

// The distance of an edge that is not a crease, in metres: further than any
// band of grime will ever be wide.
const NO_CREASE = 1000

/** One byte from four integers: three rounds of multiply-and-xor, enough to look random. */
function hashByte(a, b, c, d) {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77) ^ Math.imul(c, 0xc2b2ae3d) ^ Math.imul(d, 0x27d4eb2f)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return (h ^ (h >>> 15)) >>> 24
}

/** Every triangle's unit normal (three numbers each; 0, 0, 0 without area). */
function faceNormals(positions) {
  const normals = new Float64Array(positions.length / 3)
  for (let t = 0; t < positions.length / 9; t++) {
    const p = t * 9
    const ux = positions[p + 3] - positions[p], uy = positions[p + 4] - positions[p + 1], uz = positions[p + 5] - positions[p + 2]
    const vx = positions[p + 6] - positions[p], vy = positions[p + 7] - positions[p + 1], vz = positions[p + 8] - positions[p + 2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const length = Math.hypot(nx, ny, nz) || 1
    normals[t * 3] = nx / length
    normals[t * 3 + 1] = ny / length
    normals[t * 3 + 2] = nz / length
  }
  return normals
}

/**
 * @param {{positions: Float32Array, materials: Uint8Array}} mesh  a baked mesh
 * @returns {{position: Float32Array, normal: Int8Array, face: Uint8Array}}
 *   `position` is the mesh's own array (3 per vertex), `normal` has 3 and
 *   `face` 2 numbers per vertex, as described in the header.
 */
export function buildWorldAttributes({ positions, materials }) {
  const triangles = materials.length
  if (positions.length !== triangles * 9) {
    throw new Error(`mesh has ${positions.length} position numbers for ${triangles} triangles; expected ${triangles * 9}`)
  }
  const normal = new Int8Array(triangles * 9)
  const face = new Uint8Array(triangles * 6)
  const normals = faceNormals(positions)

  for (let t = 0; t < triangles; t++) {
    const p = t * 9
    const nx = normals[t * 3], ny = normals[t * 3 + 1], nz = normals[t * 3 + 2]
    const distance = nx * positions[p] + ny * positions[p + 1] + nz * positions[p + 2]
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
  return { position: positions, normal, face }
}

/**
 * The `edge` attribute of a baked mesh (see "Creases" in the header): three
 * half floats per vertex.
 * @param {{positions: Float32Array}} mesh
 * @returns {Uint16Array}
 */
export function buildCreases({ positions }) {
  return creaseDistances(positions, faceNormals(positions))
}

/** An open-addressing hash table for `count` keys: at most half full, -1 = empty. */
function hashTable(count) {
  const size = 2 ** Math.ceil(Math.log2(Math.max(2, count * 2)))
  return { slots: new Int32Array(size).fill(-1), mask: size - 1 }
}

/** Three integers to a well-spread 32-bit integer (the mixing of hashByte()). */
function mix(a, b, c) {
  let h = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca77) ^ Math.imul(c, 0xc2b2ae3d)
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d)
  return (h ^ (h >>> 13)) >>> 0
}

/**
 * The crease distances (see "Creases" in the header).
 * @param {Float32Array} positions  nine numbers per triangle
 * @param {Float64Array} normals    three numbers per triangle: its unit normal
 * @returns {Uint16Array} three half floats per vertex
 */
function creaseDistances(positions, normals) {
  const triangles = positions.length / 9

  // Corners with the same coordinates get the same number: the number of
  // the first corner with those coordinates. Equal means the same 32-bit
  // pattern, with -0 counted as 0 (the rule of weldTriangles() in
  // shared/level.js, which cannot be used here: it drops triangles without
  // area, and this needs one entry per triangle). Maps keyed by strings, as
  // there, took 2 s on the Sump's 292 000 triangles; these open-addressing
  // tables of plain integers take a tenth of that.
  const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length)
  const bitsAt = (i) => (bits[i] === 0x80000000 ? 0 : bits[i])
  const cornerCount = triangles * 3
  const corners = new Int32Array(cornerCount)
  const vertexTable = hashTable(cornerCount)
  for (let c = 0; c < cornerCount; c++) {
    const x = bitsAt(c * 3), y = bitsAt(c * 3 + 1), z = bitsAt(c * 3 + 2)
    let at = mix(x, y, z) & vertexTable.mask
    for (;;) {
      const first = vertexTable.slots[at]
      if (first === -1) {
        vertexTable.slots[at] = corners[c] = c
        break
      }
      if (bitsAt(first * 3) === x && bitsAt(first * 3 + 1) === y && bitsAt(first * 3 + 2) === z) {
        corners[c] = first
        break
      }
      at = (at + 1) & vertexTable.mask
    }
  }

  // Every edge, found by its two corner numbers (the smaller first, so both
  // directions meet). Edge k of triangle t is slot t * 3 + k, opposite
  // corner k. The table holds the last slot seen of each edge and
  // `previous` chains it to the ones before, so an edge shared by more than
  // two triangles is still compared with all of them.
  const endA = (slot) => corners[slot - (slot % 3) + (slot + 1) % 3]
  const endB = (slot) => corners[slot - (slot % 3) + (slot + 2) % 3]
  const low = (slot) => Math.min(endA(slot), endB(slot))
  const high = (slot) => Math.max(endA(slot), endB(slot))
  const crease = new Uint8Array(cornerCount).fill(1)
  const previous = new Int32Array(cornerCount).fill(-1)
  const edgeTable = hashTable(cornerCount)
  const gentle = (s, t) => (
    normals[s * 3] * normals[t * 3] + normals[s * 3 + 1] * normals[t * 3 + 1] + normals[s * 3 + 2] * normals[t * 3 + 2] > CREASE_COS
  )
  for (let slot = 0; slot < cornerCount; slot++) {
    const a = low(slot), b = high(slot)
    let at = mix(a, b, 0) & edgeTable.mask
    for (;;) {
      const last = edgeTable.slots[at]
      if (last === -1) break
      if (a === low(last) && b === high(last)) {
        previous[slot] = last
        for (let other = last; other !== -1; other = previous[other]) {
          if (gentle((slot / 3) | 0, (other / 3) | 0)) crease[slot] = crease[other] = 0
        }
        break
      }
      at = (at + 1) & edgeTable.mask
    }
    edgeTable.slots[at] = slot
  }

  // The heights. Twice the triangle's area is the length of the cross
  // product of two of its edges; the height over edge k is that divided by
  // the length of edge k.
  const edge = new Uint16Array(triangles * 9)
  const zero = toHalfFloat(0), none = toHalfFloat(NO_CREASE)
  const p = (t, corner, axis) => positions[t * 9 + corner * 3 + axis]
  for (let t = 0; t < triangles; t++) {
    const ux = p(t, 1, 0) - p(t, 0, 0), uy = p(t, 1, 1) - p(t, 0, 1), uz = p(t, 1, 2) - p(t, 0, 2)
    const vx = p(t, 2, 0) - p(t, 0, 0), vy = p(t, 2, 1) - p(t, 0, 1), vz = p(t, 2, 2) - p(t, 0, 2)
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx
    const doubleArea = Math.sqrt(cx * cx + cy * cy + cz * cz)
    for (let k = 0; k < 3; k++) {
      const from = (k + 1) % 3, to = (k + 2) % 3
      const ex = p(t, to, 0) - p(t, from, 0), ey = p(t, to, 1) - p(t, from, 1), ez = p(t, to, 2) - p(t, from, 2)
      const length = Math.sqrt(ex * ex + ey * ey + ez * ez)
      for (let corner = 0; corner < 3; corner++) {
        edge[t * 9 + corner * 3 + k] = !crease[t * 3 + k]
          ? none
          : corner === k && length > 0 ? toHalfFloat(doubleArea / length) : zero
      }
    }
  }
  return edge
}
