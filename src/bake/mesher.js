// Surface nets: turn a signed distance field into triangles.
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
//    point is crossed by the surface somewhere along it. Find where.
//
// 3. ONE VERTEX PER CELL. Every grid edge is shared by four cells. Each cell
//    that has crossed edges gets one vertex, at the average of the crossings
//    on its edges.
//
// 4. ONE QUAD PER CROSSED EDGE. Joining the vertices of the four cells around
//    a crossed edge gives a quad that straddles the edge. It is split into
//    two triangles and wound so that it faces the outside end of the edge.
//
// The result is closed wherever the field is, because every crossed edge gets
// exactly one quad and neighbouring quads share the cell vertices between
// them. Averaging rounds off sharp corners and creases by up to about half a
// cell; that is the known cost of surface nets. The design (D6) replaces step
// 3's average with a corner-preserving solve ("dual contouring") later, and
// nothing else in this file has to change for that.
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
// So step 2 searches instead: it halves the edge a few times, each time
// keeping the half whose ends are on opposite sides, and interpolates only
// inside the last, tiny piece. The answer then depends on where the field
// changes sign and on nothing else, which also makes smooth blends, noise
// and custom() functions safe, whatever they do to the distances.
//
// Where the grid points are, and why
// ----------------------------------
// The grid is fixed to the asset's origin, not to the shape's bounding box,
// so growing one end of an asset leaves the triangles at the other end where
// they were, and the output depends only on the tree and the cell size.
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
//   then passes through the middle of a row of cells. Every such edge of a
//   box gets the same amount of rounding, and a wall exactly one cell thick
//   is certain to contain one layer of points instead of none.
// - plus a nudge of a thousandth of a cell, for the faces that sit on the
//   half-multiples instead (a 1.25 m box centred on the origin). Those no
//   longer tie either; the price is that their two opposite edges are
//   rounded by different amounts.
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
// on a rounded-off corner is not.
//
// Limits and cost
// ---------------
// Anything thinner than a cell can fall between grid points and vanish or
// break into fragments (design.md D7); sdf.js `thinFeatures` warns about
// that. Where two surfaces pass within a cell of each other the mesh can
// pinch together, and a few edges there may be shared by four triangles
// instead of two.
//
// There is one field evaluation per grid point plus a handful per crossed
// edge, so halving the cell size costs about eight times as much. Flat walls
// get as many triangles as curved ones; the planar simplification pass in
// the design (D6) is what fixes that, later.

import { distanceAt, materialAt } from './sdf.js'
import { materialIndex } from './palette.js'

/** Edge length of a grid cell in metres unless an asset asks for another (design.md D7). */
export const DEFAULT_CELL_SIZE = 0.25

// Where grid points sit between two whole multiples of the cell size, as a
// fraction of a cell: half-way, plus a nudge of about a thousandth (see the
// header). Both parts are powers of two, so adding them to a whole number is
// exact.
const GRID_OFFSET = 1 / 2 + 1 / 1024

// How many times step 2 halves an edge before interpolating. Six leaves a
// piece 1/64 of a cell long (4 mm at the default size), which bounds the
// error in the worst case; on a flat or gently curved surface the final
// interpolation is far more accurate than that.
const HALVINGS = 6

/**
 * Mesh an SDF tree. Returns { positions, materials }: `positions` is a
 * Float32Array with nine numbers per triangle (three corners, x y z each, in
 * metres, counter-clockwise seen from outside), `materials` a Uint8Array
 * with one palette index per triangle.
 *
 * Throws if the tree has no finite bounds, uses an unknown material name, or
 * reaches outside its own bounds.
 */
export function meshTree(tree, { cellSize = DEFAULT_CELL_SIZE } = {}) {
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

  // 2 and 3. Walk every grid edge; for each crossed one, find the crossing
  // and hand it to the four cells around the edge.
  //
  // Cell (i, j, k) has its low corner at grid point (i, j, k). `cellVertex`
  // maps a cell to its vertex number, or -1 while it has none. `vertices`
  // holds x, y, z per vertex: first the sum of the cell's crossings, then
  // (after this loop) their average.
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
  const cellStride = [1, nx - 1, (nx - 1) * (ny - 1)]
  const vertices = []
  const crossingsPerVertex = []
  const quads = [] // four vertex numbers per quad, counter-clockwise seen from outside
  const quadMaterials = [] // one palette index per quad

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
          at[axis] += findCrossing(tree, at, axis, cellSize, here, there) * cellSize
          quadMaterials.push(materialIndex(materialAt(tree, at[0], at[1], at[2])))

          const cell = cellIndex(p[0], p[1], p[2])
          const backU = cellStride[(axis + 1) % 3]
          const backV = cellStride[(axis + 2) % 3]
          const quad = [cell - backU - backV, cell - backV, cell, cell - backU].map((c) => {
            if (cellVertex[c] === -1) {
              cellVertex[c] = crossingsPerVertex.length
              crossingsPerVertex.push(0)
              vertices.push(0, 0, 0)
            }
            const vertex = cellVertex[c]
            crossingsPerVertex[vertex]++
            vertices[vertex * 3] += at[0]
            vertices[vertex * 3 + 1] += at[1]
            vertices[vertex * 3 + 2] += at[2]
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
  for (let vertex = 0; vertex < crossingsPerVertex.length; vertex++) {
    for (let n = 0; n < 3; n++) vertices[vertex * 3 + n] /= crossingsPerVertex[vertex]
  }

  // 4. Two triangles per quad, in the contract's layout: every triangle owns
  // its three corners (flat shading needs that, design.md D16).
  const quadCount = quadMaterials.length
  const positions = new Float32Array(quadCount * 18)
  const materials = new Uint8Array(quadCount * 2)
  for (let q = 0; q < quadCount; q++) {
    const [a, b, c, d] = quads.slice(q * 4, q * 4 + 4)
    // Split along the shorter diagonal: it gives the less stretched pair.
    const corners = distanceSquared(vertices, a, c) <= distanceSquared(vertices, b, d) ? [a, b, c, a, c, d] : [a, b, d, b, c, d]
    corners.forEach((vertex, n) => {
      positions[q * 18 + n * 3] = vertices[vertex * 3]
      positions[q * 18 + n * 3 + 1] = vertices[vertex * 3 + 1]
      positions[q * 18 + n * 3 + 2] = vertices[vertex * 3 + 2]
    })
    materials[q * 2] = materials[q * 2 + 1] = quadMaterials[q]
  }
  return { positions, materials }
}

// Where the surface crosses the grid edge that starts at `start` and runs one
// cell along `axis`, as a fraction 0..1 of the edge. `a` and `b` are the
// field's values at the two ends, which are on opposite sides of the surface.
function findCrossing(tree, start, axis, cellSize, a, b) {
  let low = 0
  let high = 1
  const at = [start[0], start[1], start[2]]
  for (let n = 0; n < HALVINGS; n++) {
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

function distanceSquared(vertices, a, b) {
  const dx = vertices[a * 3] - vertices[b * 3]
  const dy = vertices[a * 3 + 1] - vertices[b * 3 + 1]
  const dz = vertices[a * 3 + 2] - vertices[b * 3 + 2]
  return dx * dx + dy * dy + dz * dz
}
