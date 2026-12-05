// Hand-built meshes for the bake tests, in the shared mesh shape:
// { positions: Float32Array (9 floats per triangle), materials: Uint8Array
// (one palette index per triangle) }, wound counter-clockwise from outside.

// The material index of each face of a box, so a test can tell which side of
// the box a picture shows.
export const FACE = { PLUS_X: 0, MINUS_X: 1, PLUS_Y: 2, MINUS_Y: 3, PLUS_Z: 4, MINUS_Z: 5 }

/**
 * An axis-aligned box from corner `min` to corner `max` ([x, y, z] each),
 * two triangles per face, each face with its FACE index as material.
 *   insideOut  wind every triangle the wrong way round
 *   skipFace   leave one face out (a FACE index), which opens the box
 */
export function boxMesh(min, max, { insideOut = false, skipFace = -1 } = {}) {
  const positions = []
  const materials = []
  for (let face = 0; face < 6; face++) {
    if (face === skipFace) continue
    const axis = face >> 1 // 0 = x, 1 = y, 2 = z
    const positive = face % 2 === 0
    // u and v are the other two axes, in the order that makes u x v point
    // along +axis. Walking the corners u-first is then counter-clockwise when
    // seen from the +axis side.
    const u = (axis + 1) % 3
    const v = (axis + 2) % 3
    const corner = (highU, highV) => {
      const p = [0, 0, 0]
      p[axis] = positive ? max[axis] : min[axis]
      p[u] = highU ? max[u] : min[u]
      p[v] = highV ? max[v] : min[v]
      return p
    }
    const quad = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)]
    if (positive === insideOut) quad.reverse()
    positions.push(...quad[0], ...quad[1], ...quad[2], ...quad[0], ...quad[2], ...quad[3])
    materials.push(face, face)
  }
  return { positions: new Float32Array(positions), materials: new Uint8Array(materials) }
}

/** Several meshes as one. */
export function joinMeshes(...meshes) {
  return {
    positions: new Float32Array(meshes.flatMap((m) => [...m.positions])),
    materials: new Uint8Array(meshes.flatMap((m) => [...m.materials])),
  }
}
