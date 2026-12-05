// Cut a mesh down to a box: for looking at one corner of a big scene.
//
// A whole baked plaza on one preview sheet is a few pixels per prop. The
// preview sheet frames whatever mesh it is given, so the way to look at one
// corner is to give it only that corner. Keeping the triangles whose centre
// is in the box is not enough: once flat areas are merged, one triangle of a
// floor can span the whole plaza, and its centre is somewhere else. So every
// triangle is CLIPPED to the box: the part inside is kept, cut into new
// triangles where it crosses a side (Sutherland-Hodgman, one plane at a
// time), and the material goes with it.
//
// A clipped solid is open where the box cut it, so a preview of the result
// shows magenta there (the inside of a wall, seen through the cut). That is
// the cut, not a fault in the mesh.
//
// Pure: takes a mesh { positions, materials } (src/bake/preview.js has the
// contract) and returns a new one.

/**
 * The part of `mesh` inside the box from `min` to `max` ([x, y, z] each;
 * use -Infinity / Infinity for an open side).
 *
 * @param {{ positions: Float32Array, materials: Uint8Array }} mesh
 * @param {{ min: number[], max: number[] }} box
 * @returns {{ positions: Float32Array, materials: Uint8Array }}
 */
export function clipMesh({ positions, materials }, { min, max }) {
  // The six sides as (axis, sign, limit): a point is inside a side when
  // sign * (p[axis] - limit) <= 0. Open sides are skipped.
  const sides = []
  for (let axis = 0; axis < 3; axis++) {
    if (Number.isFinite(min[axis])) sides.push([axis, -1, min[axis]])
    if (Number.isFinite(max[axis])) sides.push([axis, 1, max[axis]])
  }
  const out = []
  const outMaterials = []
  for (let t = 0; t < materials.length; t++) {
    let polygon = [0, 1, 2].map((corner) => [...positions.subarray(t * 9 + corner * 3, t * 9 + corner * 3 + 3)])
    for (const [axis, sign, limit] of sides) {
      polygon = clipPolygon(polygon, (p) => sign * (p[axis] - limit))
      if (polygon.length < 3) break
    }
    // A fan over the convex polygon that is left keeps the triangle's winding.
    for (let i = 1; i + 1 < polygon.length; i++) {
      out.push(...polygon[0], ...polygon[i], ...polygon[i + 1])
      outMaterials.push(materials[t])
    }
  }
  return { positions: Float32Array.from(out), materials: Uint8Array.from(outMaterials) }
}

// One plane: keep the points where distance(p) <= 0, and add the point where
// each edge crosses the plane.
function clipPolygon(polygon, distance) {
  const kept = []
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i]
    const b = polygon[(i + 1) % polygon.length]
    const da = distance(a)
    const db = distance(b)
    if (da <= 0) kept.push(a)
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db)
      kept.push(a.map((v, axis) => v + (b[axis] - v) * t))
    }
  }
  return kept
}
