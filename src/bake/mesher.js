// The mesher: turn a signed distance field into triangles (design.md D6).
//
// The field (src/bake/sdf.js) says, for any point, how far it is from the
// surface and on which side. A renderer needs triangles. This module samples
// the field on a regular grid of cubes ("cells") and builds the surface from
// what it finds:
//
// 1. SAMPLE. Evaluate the field at every grid point. A point with a negative
//    value is inside the shape.
//
// 2. FIND THE CROSSINGS. A grid edge that joins an inside point to an outside
//    point is crossed by the surface somewhere along it. Find where, and
//    which way the surface faces there (its normal).
//
// 3. ONE VERTEX PER CELL. Every grid edge is shared by four cells. Each cell
//    that has crossed edges gets one vertex. A crossing and its normal
//    describe a plane, the surface as that edge sees it, and the vertex goes
//    where the planes of the cell's crossings meet: on a wall anywhere in
//    the wall, on a crease between two walls on the crease, at a corner on
//    the corner. This is "dual contouring", and src/bake/qef.js is the solve.
//
// 4. ONE QUAD PER CROSSED EDGE. Joining the vertices of the four cells around
//    a crossed edge gives a quad that straddles the edge. It is split into
//    two triangles and wound so that it faces the outside end of the edge.
//
// 5. SIMPLIFY. A flat wall is now thousands of small triangles that all lie
//    in one plane. src/bake/simplify-planar.js merges them: a box ends up as
//    12 triangles, the demo kiosk as 264 instead of 7120.
//
// The result is closed wherever the field is, because every crossed edge gets
// exactly one quad and neighbouring quads share the cell vertices between
// them. Steps 1, 2 and 4 never look at where a vertex is, so that holds
// wherever step 3 puts it.
//
// Soft meshes
// -----------
// With `soft: true` step 3 puts the vertex at the mean of the cell's
// crossings instead, and step 5 is skipped. That is the older method,
// "surface nets". A mean can never sit on a corner, so every edge comes out
// rounded by up to about half a cell, and every facet stays. It is the look
// for a boulder, a root or a mound, where an accidental crease in the noise
// should not be sharpened into a ridge and the facets are the point
// (design.md D6). An asset asks for it with `soft: true` in its module.
//
// Only the SIGN of the field is trusted
// -------------------------------------
// The textbook version of step 2 reads the two distances at the ends of the
// edge and interpolates: 1 cm inside at one end and 3 cm outside at the other
// puts the crossing a quarter of the way along. That is only right if the
// values are true distances, and inside a union they are not. Where two boxes
// are stacked, a point just inside one of them, next to the seam between
// them, reports the distance to the seam (millimetres) although the real
// surface is much further away. Interpolating with that number dents the
// wall along every seam, and stacking boxes is how most buildings are
// written.
//
// So step 2 searches instead: it halves the edge a number of times, each
// time keeping the half whose ends are on opposite sides, and interpolates
// only inside the last, tiny piece. The answer then depends on where the
// field changes sign and on nothing else, which also makes smooth blends,
// noise and custom() functions safe, whatever they do to the distances.
//
// Normals
// -------
// The normal at a crossing is the direction in which the field grows
// fastest, measured by reading the field a small step to either side of the
// crossing along each axis. The step is 1/4096 of a cell (0.06 mm at the
// default size), and both its limits come from the section above:
//
// - Too large, and a crossing near a crease reads the field on the far side
//   of the crease and reports a normal tilted by up to 45 degrees. The step
//   is therefore much smaller than the nudge that keeps grid points off
//   round numbers (1/1024 of a cell, see below), so a crease written at a
//   round number is never within a step of a crossing.
// - The crossing itself must be much closer to the surface than one step.
//   Otherwise all six readings can fall inside the shape, where a seam
//   bends the field toward itself, and the normal points at the seam. That
//   is why the search halves sixteen times (to 1/65536 of a cell) for a
//   sharp mesh, where six do for a soft one, which needs only the position.
//
// What is left: a face within one step (0.06 mm) of a row of grid points, so
// at a coordinate like 1.125244, gets stray normals along its edges. The
// mesh is still closed and its vertices stay within a millimetre of the
// shape, but the faces there no longer simplify fully (measured on a box
// with a pocket: 52 to 204 triangles where 28 would do).
//
// Sharp edges, and where they are not
// -----------------------------------
// The solve in step 3 is given the cell enlarged by half a cell on every
// side as the region the vertex may lie in. The reason is the corner the
// grid cannot see: the tip of a wall corner that is turned against the grid
// can poke into a cell without covering any of its grid points. That cell
// has no crossings from one of the two walls, and so learns nothing of the
// corner; its neighbour sees both walls, and its planes meet at the tip, up
// to half a cell outside it. Allowed there, the neighbour's vertex is the
// corner. Confined to its own cell, it stops at the cell wall and the corner
// comes out bevelled by up to 10 cm (measured on boxes turned about the
// vertical axis: with the half cell, 60 of 60 are exact and end as 12
// triangles).
//
// If the planes meet further away than that, they are not describing one
// corner near this cell (two walls that meet two cells on, or two separate
// sheets passing through one cell). The solve then stops at the limit of the
// region; step 3 recognises that and uses the mean of the crossings, the
// soft answer, which is always inside the cell. Finally the vertex is kept
// inside the tree's bounds: on a tight curve the planes meet a little
// outside the surface, and nothing of a shape lies outside its bounds.
//
// Two consequences are handled in step 4:
//
// - Vertices beside a crease sit ON the crease, so the four corners of a
//   quad are not always a convex outline, and three of them can be in one
//   line. Split along the wrong diagonal, such a quad gets a triangle that
//   faces into the wall, or one whose corners are in a line and which has
//   no area. The split is the shorter diagonal unless that happens and the
//   other diagonal avoids it; "faces into the wall" is judged against the
//   normal at the quad's crossing.
// - Two neighbouring cells can both find the same corner. The triangles
//   between two vertices in the same place have no area and are left out;
//   what remains is still closed.
//
// What stays imperfect, measured (test/mesher.test.js has a case of each):
//
// - Edges that are oblique to all three grid directions (a box turned about
//   two axes) are sharp along most of their length and bevelled by a few
//   centimetres where the grid misses them. Turning about one axis of the
//   grid, as a building or a ramp is turned, is exact.
// - Two creases that fall in the same cell share its vertex and come out as
//   one slant between them: a 12 cm jamb between a window and a wall
//   corner, for instance. A step of a full cell is always exact, a smaller
//   one only where the grid happens to separate its creases.
// - A point where the solid thins to nothing: the two ends of a ramp's toe,
//   where its slope, its side and the ground meet, or the tip where two
//   turned blocks cross at a narrow angle. The last cell that still sees
//   all the faces can be most of a cell away from the point, further than
//   a vertex may reach, so it keeps the mean of its crossings. A 30 degree
//   ramp on round numbers is exact; moved off them, about four placements
//   in ten bake with a bump beside the toe, a cell wide and up to 9 cm
//   high.
// - A crease that runs on past a corner (where a wall meets a taller block,
//   the line between them above the wall's top) can leave one triangle
//   without area: three vertices on that line, visited by their quad in an
//   order that doubles back, so that neither diagonal avoids it. Its
//   corners are three different places, so unlike the case above it cannot
//   be left out without opening the mesh. It is invisible, and the report
//   counts it under `degenerateTriangles`: 67 in 120 scenes of two to five
//   turned buildings on a slab.
// - One vertex per cell means two sheets of surface in one cell are joined
//   there (a wall thinner than a cell that is turned against the grid, or
//   two blocks meeting at a shallow angle). The mesh stays closed, but edges
//   there can be shared by four triangles (`pinchedEdges` in the report) and
//   a few small triangles can face inward. Soft meshes do the same. A wall
//   square to the grid is exact down to the thickness at which it still
//   contains a layer of grid points.
//
// Where the grid points are, and why
// ----------------------------------
// The grid is fixed to the asset's origin, not to the shape's bounding box,
// so growing one end of an asset leaves the triangles at the other end where
// they were, and the output depends only on the tree and the options.
//
// Its points do NOT sit on whole multiples of the cell size. People write
// round numbers (a wall from x = 2.5 to x = 3), so that is exactly where
// surfaces are, and a grid point exactly on a surface has distance 0: it is
// neither inside nor outside. Whichever way that tie is broken, something
// common breaks: either two boxes that touch come out with a slit between
// them, or a hole cut exactly flush with a wall comes out with a skin over
// it. So the points are put where surfaces are least likely to be:
//
// - half a cell off the multiples of the cell size. A face on a round number
//   then passes through the middle of a row of cells, two faces one cell
//   apart land in different cells (each keeps its own crease), and a wall
//   exactly one cell thick is certain to contain one layer of points instead
//   of none.
// - plus a nudge of a thousandth of a cell, for the faces that sit on the
//   half-multiples instead (a 1.25 m box centred on the origin). Those no
//   longer tie either. The price is a lopsidedness: such a face shares its
//   row of cells with whatever lies up to a cell away on ONE side of it.
//
// Faces are still placed exactly wherever they are, because step 2 finds the
// surface instead of assuming it lies on the grid.
//
// Materials
// ---------
// Each quad asks the field for the material at its crossing point, and both
// of its triangles get that answer. Asking per triangle (at its centre) looks
// more precise and is worse: a boundary between two materials on a flat wall
// then runs through the middle of a row of quads, the two halves of each quad
// land on opposite sides of it, and the boundary comes out as a row of saw
// teeth. Per quad, it comes out as a straight line along the grid. The
// crossing point is also on the true surface, where the centre of a triangle
// is not always. Step 5 never merges across a change of material.
//
// Limits and cost
// ---------------
// Anything thinner than a cell can fall between grid points and vanish or
// break into fragments (design.md D7); sdf.js `thinFeatures` warns about
// that.
//
// There is one field evaluation per grid point and 22 per crossed edge (16
// for the search, 6 for the normal; a soft mesh makes do with 6 in all), so
// halving the cell size costs about eight times as much. Measured on the
// development machine: the kiosk takes 24 ms for steps 1 to 4 and 8 ms for
// step 5; a 40 m x 40 m slab 1 m thick takes 150 ms and 200 ms, and goes
// from 107 520 triangles to 12. Soft, the slab takes about 70 ms and keeps
// all 107 520.

import { distanceAt, materialAt } from './sdf.js'
import { materialIndex } from './palette.js'
import { solveCellVertex } from './qef.js'
import { simplifyPlanar } from './simplify-planar.js'

/** Edge length of a grid cell in metres unless an asset asks for another (design.md D7). */
export const DEFAULT_CELL_SIZE = 0.25

// Where grid points sit between two whole multiples of the cell size, as a
// fraction of a cell: half-way, plus a nudge of about a thousandth (see the
// header). Both parts are powers of two, so adding them to a whole number is
// exact.
const GRID_OFFSET = 1 / 2 + 1 / 1024

// How many times step 2 halves an edge before interpolating. Six leave a
// piece 1/64 of a cell long (4 mm at the default size), which bounds the
// error in the worst case; on a flat or gently curved surface the final
// interpolation is far more accurate than that. A sharp mesh measures the
// normal around the crossing and needs sixteen, a piece of 1/65536 of a cell
// (0.004 mm); "Normals" in the header says why.
const HALVINGS_SOFT = 6
const HALVINGS_SHARP = 16

// How far to either side of a crossing the field is read to measure the
// normal, as a fraction of a cell. See "Normals" in the header.
const NORMAL_STEP = 1 / 4096

// How far outside its own cell a vertex may be placed, in cells. See "Sharp
// edges" in the header.
const REACH = 1 / 2

// A triangle with less area than this fraction of a cell's face counts as
// having none. It is the area of one half a cell long and a ten-thousandth
// of a cell high (25 micrometres at the default size): well above what
// three corners in a line come to once they are rounded to 32-bit floats
// (under a micrometre), well below any triangle the grid means to make.
// See "Sharp edges" in the header.
const SLIVER = 1 / 40000

/**
 * Mesh an SDF tree. Returns { positions, materials }: `positions` is a
 * Float32Array with nine numbers per triangle (three corners, x y z each, in
 * metres, counter-clockwise seen from outside), `materials` a Uint8Array
 * with one palette index per triangle.
 *
 * Options:
 *   cellSize  edge length of a grid cell in metres (default 0.25)
 *   soft      true rounds every edge and keeps every facet (surface nets,
 *             for organic shapes); the default, false, keeps corners and
 *             creases sharp
 *   simplify  merge flat areas into few triangles as the last step; the
 *             default is on for a sharp mesh and off for a soft one
 *
 * Throws if the tree has no finite bounds, uses an unknown material name, or
 * reaches outside its own bounds.
 */
export function meshTree(tree, { cellSize = DEFAULT_CELL_SIZE, soft = false, simplify = !soft } = {}) {
  if (!(cellSize > 0)) throw new Error(`cell size must be a positive number, got ${cellSize}`)
  const { min, max } = tree.bounds
  if (![...min, ...max].every(Number.isFinite)) {
    throw new Error('this shape is infinite (a halfSpace that nothing limits?) and cannot be meshed')
  }

  // Grid point (i, j, k) is at (first + [i, j, k] + GRID_OFFSET) * cellSize,
  // and `count` is the number of points on each axis. The range is chosen so
  // that the first and last point on every axis lie beyond the bounds, about
  // half a cell out: the outermost points are then all outside the shape, and
  // every crossed edge has four cells around it.
  const first = min.map((v) => Math.floor(v / cellSize) - 1)
  const count = max.map((v, axis) => Math.ceil(v / cellSize) - first[axis] + 1)
  const [nx, ny, nz] = count
  const coordinate = (axis, index) => (first[axis] + index + GRID_OFFSET) * cellSize
  const pointIndex = (i, j, k) => (k * ny + j) * nx + i

  // 1. Sample.
  const field = new Float32Array(nx * ny * nz)
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const d = distanceAt(tree, coordinate(0, i), coordinate(1, j), coordinate(2, k))
        const outermost = i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1
        if (outermost && d < 0) {
          throw new Error('the shape reaches outside its bounds (are the bounds given to custom() too small?)')
        }
        field[pointIndex(i, j, k)] = d
      }
    }
  }

  // 2. Walk every grid edge; for each crossed one, find the crossing and the
  // normal there, and hand both to the four cells around the edge.
  //
  // Cell (i, j, k) has its low corner at grid point (i, j, k). `cellVertex`
  // maps a cell to its vertex number, or -1 while it has none. Per vertex,
  // `vertexCell` is its cell's [i, j, k], and `vertexPoints` and
  // `vertexNormals` are flat lists (x, y, z, x, y, z, ...) of the crossings
  // on the cell's edges and the normals there.
  //
  // For the edge leaving point p along `axis`, the four cells are the ones at
  // p and one step back along each of the other two axes (call them u and v).
  // Taken in the order (-u -v), (-v), (here), (-u) they go counter-clockwise
  // seen from the +axis side, because u, v, axis is a right-handed triple.
  //
  // Step 1 made sure the outermost points are all outside, so a crossed edge
  // never lies in the outermost layer and its four cells always exist.
  const cellIndex = (i, j, k) => (k * (ny - 1) + j) * (nx - 1) + i
  const cellVertex = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1)
  const pointStride = [1, nx, nx * ny]
  const vertexCell = []
  const vertexPoints = []
  const vertexNormals = []
  const quads = [] // four vertex numbers per quad, counter-clockwise seen from outside
  const quadMaterials = [] // one palette index per quad
  const quadNormals = [] // x, y, z per quad: the normal at its crossing (empty for a soft mesh)

  const p = [0, 0, 0]
  for (p[2] = 0; p[2] < nz; p[2]++) {
    for (p[1] = 0; p[1] < ny; p[1]++) {
      for (p[0] = 0; p[0] < nx; p[0]++) {
        const point = pointIndex(p[0], p[1], p[2])
        const here = field[point]
        for (let axis = 0; axis < 3; axis++) {
          if (p[axis] === count[axis] - 1) continue // no edge leaves the last point
          const there = field[point + pointStride[axis]]
          if ((here < 0) === (there < 0)) continue

          const at = [coordinate(0, p[0]), coordinate(1, p[1]), coordinate(2, p[2])]
          at[axis] += findCrossing(tree, at, axis, cellSize, here, there, soft ? HALVINGS_SOFT : HALVINGS_SHARP) * cellSize
          quadMaterials.push(materialIndex(materialAt(tree, at[0], at[1], at[2])))
          // A soft mesh does not use normals, so it does not pay for them.
          const normal = soft ? [] : normalAt(tree, at, cellSize * NORMAL_STEP)
          quadNormals.push(...normal)

          const u = (axis + 1) % 3
          const v = (axis + 2) % 3
          const quad = [[1, 1], [0, 1], [0, 0], [1, 0]].map(([backU, backV]) => {
            const cell = [p[0], p[1], p[2]]
            cell[u] -= backU
            cell[v] -= backV
            const index = cellIndex(cell[0], cell[1], cell[2])
            if (cellVertex[index] === -1) {
              cellVertex[index] = vertexCell.length
              vertexCell.push(cell)
              vertexPoints.push([])
              vertexNormals.push([])
            }
            const vertex = cellVertex[index]
            vertexPoints[vertex].push(...at)
            vertexNormals[vertex].push(...normal)
            return vertex
          })
          // The quad must face the outside end of the edge. If the low end
          // is the inside one, that is +axis and the order is already right;
          // otherwise go round the other way.
          if (here >= 0) quad.reverse()
          quads.push(...quad)
        }
      }
    }
  }

  // 3. One vertex per cell. They are kept as 32-bit floats, which is what
  // the output holds, so that "in the same place" in step 4 means the same
  // here as it does to whoever reads the mesh.
  const vertices = new Float32Array(vertexCell.length * 3)
  vertexCell.forEach((cell, vertex) => {
    const points = vertexPoints[vertex]
    let position = mean(points)
    if (!soft) {
      const low = cell.map((index, axis) => coordinate(axis, index - REACH))
      const high = cell.map((index, axis) => coordinate(axis, index + 1 + REACH))
      const solved = solveCellVertex(points, vertexNormals[vertex], low, high)
      // A solution that was stopped at the limit is not a corner near this
      // cell: keep the mean. Otherwise take it, but not beyond the bounds.
      if (!solved.some((value, axis) => value === low[axis] || value === high[axis])) {
        position = solved.map((value, axis) => Math.min(Math.max(value, min[axis]), max[axis]))
      }
    }
    vertices.set(position, vertex * 3)
  })

  // 4. Two triangles per quad, in the contract's layout: every triangle owns
  // its three corners (flat shading needs that, design.md D16).
  const quadCount = quadMaterials.length
  const sliver = SLIVER * cellSize * cellSize
  const positions = new Float32Array(quadCount * 18)
  const materials = new Uint8Array(quadCount * 2)
  let triangleCount = 0
  for (let q = 0; q < quadCount; q++) {
    const [a, b, c, d] = quads.slice(q * 4, q * 4 + 4)
    // Split along the shorter diagonal: it gives the less stretched pair.
    let split = [a, b, c, a, c, d]
    let other = [a, b, d, b, c, d]
    if (distanceSquared(vertices, a, c) > distanceSquared(vertices, b, d)) [split, other] = [other, split]
    // Unless that gives a triangle that faces inward or has no area, and
    // the other diagonal does not.
    const outward = quadNormals.slice(q * 3, q * 3 + 3)
    if (!soft && isSpoiled(vertices, split, outward, sliver) && !isSpoiled(vertices, other, outward, sliver)) split = other

    for (let t = 0; t < 6; t += 3) {
      const [i, j, k] = split.slice(t, t + 3)
      // A triangle with two corners in the same place has no area. Its two
      // other sides are one edge, walked there and back, so leaving it out
      // opens nothing.
      if (samePlace(vertices, i, j) || samePlace(vertices, j, k) || samePlace(vertices, k, i)) continue
      for (const [n, vertex] of [i, j, k].entries()) {
        positions.set(vertices.subarray(vertex * 3, vertex * 3 + 3), triangleCount * 9 + n * 3)
      }
      materials[triangleCount++] = quadMaterials[q]
    }
  }
  const mesh = { positions: positions.slice(0, triangleCount * 9), materials: materials.slice(0, triangleCount) }

  // 5. Flat areas become few triangles.
  return simplify ? simplifyPlanar(mesh) : mesh
}

// Where the surface crosses the grid edge that starts at `start` and runs one
// cell along `axis`, as a fraction 0..1 of the edge. `a` and `b` are the
// field's values at the two ends, which are on opposite sides of the surface.
function findCrossing(tree, start, axis, cellSize, a, b, halvings) {
  let low = 0
  let high = 1
  const at = [start[0], start[1], start[2]]
  for (let n = 0; n < halvings; n++) {
    const middle = (low + high) / 2
    at[axis] = start[axis] + middle * cellSize
    const d = distanceAt(tree, at[0], at[1], at[2])
    // Keep the half whose ends are on opposite sides.
    if ((d < 0) === (a < 0)) {
      low = middle
      a = d
    } else {
      high = middle
      b = d
    }
  }
  // Within this last piece the two values are trustworthy: interpolate.
  return low + ((high - low) * a) / (a - b)
}

// The unit normal of the surface at a point on it: the direction in which
// the field grows fastest, measured by reading the field `step` to either
// side of the point along each axis. [0, 0, 0] if the field is flat there,
// which the vertex solve takes as "this crossing says nothing".
function normalAt(tree, [x, y, z], step) {
  const nx = distanceAt(tree, x + step, y, z) - distanceAt(tree, x - step, y, z)
  const ny = distanceAt(tree, x, y + step, z) - distanceAt(tree, x, y - step, z)
  const nz = distanceAt(tree, x, y, z + step) - distanceAt(tree, x, y, z - step)
  const length = Math.hypot(nx, ny, nz)
  return length > 0 ? [nx / length, ny / length, nz / length] : [0, 0, 0]
}

// The mean of a flat list of points (x, y, z, x, y, z, ...).
function mean(points) {
  const sum = [0, 0, 0]
  for (let n = 0; n < points.length; n++) sum[n % 3] += points[n]
  return sum.map((s) => s / (points.length / 3))
}

// Whether one of the two triangles in `corners` (six vertex numbers) is no
// good: it faces away from the direction `outward`, or its three corners
// are in a line, so that it has no area (less than `sliver`, in square
// metres, counts as none).
function isSpoiled(vertices, corners, outward, sliver) {
  for (let t = 0; t < 6; t += 3) {
    const [ax, ay, az] = vertices.subarray(corners[t] * 3, corners[t] * 3 + 3)
    const [bx, by, bz] = vertices.subarray(corners[t + 1] * 3, corners[t + 1] * 3 + 3)
    const [cx, cy, cz] = vertices.subarray(corners[t + 2] * 3, corners[t + 2] * 3 + 3)
    // (b - a) x (c - a) points the way the triangle faces, and is twice its
    // area long.
    const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay)
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az)
    const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (nx * outward[0] + ny * outward[1] + nz * outward[2] < 0) return true
    if (Math.hypot(nx, ny, nz) < 2 * sliver) return true
  }
  return false
}

function samePlace(vertices, a, b) {
  return distanceSquared(vertices, a, b) === 0
}

function distanceSquared(vertices, a, b) {
  const dx = vertices[a * 3] - vertices[b * 3]
  const dy = vertices[a * 3 + 1] - vertices[b * 3 + 1]
  const dz = vertices[a * 3 + 2] - vertices[b * 3 + 2]
  return dx * dx + dy * dy + dz * dz
}
