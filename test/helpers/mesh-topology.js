// Checks on a triangle mesh ({ positions, materials }, see
// src/shared/mesh-format.js) that the mesher tests share.

/**
 * How many edges break the rule of a closed, consistently wound surface: every
 * edge is used by exactly two triangles, once in each direction. 0 means the
 * mesh has no holes, no fins and no flipped triangles.
 *
 * Corners are matched by their exact coordinates, which works because the
 * mesher copies each shared vertex bit for bit into every triangle using it.
 */
export function countOpenEdges({ positions }) {
  const uses = new Map() // "from>to" -> number of triangles that walk the edge in that direction
  const corner = (i) => `${positions[i]},${positions[i + 1]},${positions[i + 2]}`
  for (let t = 0; t < positions.length; t += 9) {
    const corners = [corner(t), corner(t + 3), corner(t + 6)]
    for (let n = 0; n < 3; n++) {
      const edge = `${corners[n]}>${corners[(n + 1) % 3]}`
      uses.set(edge, (uses.get(edge) ?? 0) + 1)
    }
  }
  let open = 0
  for (const [edge, count] of uses) {
    const [from, to] = edge.split('>')
    if (count !== 1 || uses.get(`${to}>${from}`) !== 1) open++
  }
  return open
}

/**
 * The volume enclosed by the mesh, in cubic metres. It is positive when the
 * triangles are wound counter-clockwise seen from outside and negative when
 * they are inside out, which makes it a test of the winding as a whole.
 *
 * (Each triangle and the origin span a tetrahedron; their signed volumes
 * add up to the volume of the solid.)
 */
export function signedVolume({ positions: p }) {
  let volume = 0
  for (let t = 0; t < p.length; t += 9) {
    volume +=
      (p[t] * (p[t + 4] * p[t + 8] - p[t + 5] * p[t + 7]) -
        p[t + 1] * (p[t + 3] * p[t + 8] - p[t + 5] * p[t + 6]) +
        p[t + 2] * (p[t + 3] * p[t + 7] - p[t + 4] * p[t + 6])) /
      6
  }
  return volume
}
