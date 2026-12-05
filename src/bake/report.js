// Mesh analysis: the numbers half of the feedback loop for generated assets
// (design.md A6). An asset is written as code by a model that cannot see the
// result, so the bake hands back facts that reveal the usual mistakes:
//
//   components > 1        a part floats free of the rest
//   closed === false      the surface has holes or stray sheets
//   signedVolume < 0      the triangles are wound inside-out
//   touchesGround false   the asset hovers above, or is buried below, y = 0
//   bounds                the asset is the wrong size or off-centre
//
// A mesh is { positions, materials }: positions holds 9 floats per triangle
// (three corners, not indexed), in metres, +Y up, wound counter-clockwise
// when seen from outside; materials holds one palette index per triangle.
//
// Because the triangles are not indexed, "these two triangles share a corner"
// has to be rediscovered from coordinates. Corners are welded by rounding
// their coordinates to WELD metres; everything about connectivity (edges,
// components) is then computed on the welded corner numbers.

// Corners closer together than about a tenth of a millimetre are the same
// corner. Far below any feature an asset can have, far above float32 noise
// at world sizes (about 0.00001 m at 100 m from the origin).
const WELD = 1e-4

// How far from y = 0 the lowest point may be and still count as standing on
// the ground. A mesher places corners inside grid cells, not exactly on the
// surface, so a hard "=== 0" would never be true.
const GROUND_TOLERANCE = 0.05

// Triangles smaller than this (square metres) are counted as degenerate:
// 0.01 mm by 0.01 mm, which is nothing but a collapsed triangle.
const MIN_AREA = 1e-10

/**
 * Measure a mesh. Returns a plain object:
 *   triangles            number of triangles
 *   bounds               { min: [x, y, z], max: [x, y, z] }, or null when empty
 *   surfaceArea          square metres
 *   components           groups of triangles connected through shared corners
 *   degenerateTriangles  triangles with (almost) no area
 *   closed               true when every edge is shared by exactly two triangles
 *   openEdges            number of edges that are not (0 when closed)
 *   signedVolume         cubic metres; negative means inside-out. Only
 *                        meaningful when closed.
 *   touchesGround        the lowest point is within GROUND_TOLERANCE of y = 0
 */
export function analyseMesh(mesh) {
  const { positions, materials } = mesh
  if (positions.length % 9 !== 0 || materials.length !== positions.length / 9) {
    throw new Error(
      `analyseMesh: ${positions.length} position floats and ${materials.length} materials do not describe whole triangles`,
    )
  }
  const triangles = positions.length / 9

  // Pass 1 over corners: weld them and find the bounding box.
  const cornerIds = new Map() // rounded coordinates -> welded corner number
  const cornerOf = new Uint32Array(triangles * 3)
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let c = 0; c < triangles * 3; c++) {
    const p = positions.subarray(c * 3, c * 3 + 3)
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], p[axis])
      max[axis] = Math.max(max[axis], p[axis])
    }
    const key = `${Math.round(p[0] / WELD)},${Math.round(p[1] / WELD)},${Math.round(p[2] / WELD)}`
    if (!cornerIds.has(key)) cornerIds.set(key, cornerIds.size)
    cornerOf[c] = cornerIds.get(key)
  }
  const cornerCount = cornerIds.size

  // Union-find over welded corners: every triangle ties its three corners
  // into one group, so two triangles end up in the same group exactly when a
  // chain of shared corners links them.
  const parent = Uint32Array.from({ length: cornerCount }, (_, i) => i)
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]] // shorten the path as we walk it
      i = parent[i]
    }
    return i
  }

  // Pass 2 over triangles: area, volume, edges, groups.
  const edgeUses = new Map() // edge (pair of corner numbers) -> triangles using it
  let surfaceArea = 0
  let signedVolume = 0
  let degenerateTriangles = 0
  for (let t = 0; t < triangles; t++) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.subarray(t * 9, t * 9 + 9)

    // Half the length of (b - a) x (c - a) is the triangle's area.
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    const area = Math.hypot(nx, ny, nz) / 2
    surfaceArea += area
    if (area < MIN_AREA) degenerateTriangles++

    // The tetrahedron from the origin to this triangle has volume
    // a . (b x c) / 6, positive when the triangle faces away from the origin.
    // Summed over a closed, outward-wound surface the parts outside the solid
    // cancel and the solid's volume remains.
    signedVolume +=
      (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6

    const i = cornerOf[t * 3]
    const j = cornerOf[t * 3 + 1]
    const k = cornerOf[t * 3 + 2]
    parent[find(i)] = find(j)
    parent[find(j)] = find(k)
    // A triangle collapsed onto two corners has no edges worth counting; it
    // would only make its healthy neighbours look like they share an edge
    // three ways.
    if (i === j || j === k || k === i) continue
    for (const [p, q] of [[i, j], [j, k], [k, i]]) {
      const key = Math.min(p, q) * cornerCount + Math.max(p, q)
      edgeUses.set(key, (edgeUses.get(key) ?? 0) + 1)
    }
  }

  const groups = new Set()
  for (let t = 0; t < triangles; t++) groups.add(find(cornerOf[t * 3]))

  let openEdges = 0
  for (const uses of edgeUses.values()) if (uses !== 2) openEdges++

  return {
    triangles,
    bounds: triangles > 0 ? { min, max } : null,
    surfaceArea,
    components: groups.size,
    degenerateTriangles,
    closed: triangles > 0 && openEdges === 0,
    openEdges,
    signedVolume,
    touchesGround: triangles > 0 && Math.abs(min[1]) <= GROUND_TOLERANCE,
  }
}
