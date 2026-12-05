// Vertex placement for dual contouring (design.md D6).
//
// The mesher walks a grid of cells and puts ONE vertex in every cell the
// surface passes through. Where that vertex goes decides the look:
//
// - Surface nets put it at the mean of the points where the surface crosses
//   the cell's edges (the "mass point"). That is always safe, but a mean can
//   never sit on a corner, so every building edge comes out bevelled.
// - Dual contouring also knows the surface normal at each crossing. A crossing
//   p with unit normal n describes a plane, the surface as seen from that
//   edge, and the vertex goes where all those planes agree best: the x that
//   minimises
//
//       E(x) = sum over crossings of (n . (x - p))^2
//
//   the summed squared distance to the planes. This is the "quadratic error
//   function" (QEF). For three walls meeting in a cell its minimum is the
//   corner itself, for two it is a point on the crease, so sharp features
//   survive meshing.
//
// Minimising E is a 3x3 least-squares problem, A x = b with A = sum(n n^T),
// and solving it naively is where dual contouring earns its reputation:
//
// 1. A is often singular. On a flat wall every normal is the same, so the
//    planes pin the vertex down along one direction only (rank 1); along a
//    crease, two (rank 2). Inverting such a matrix divides by (nearly) zero
//    and flings the vertex kilometres away along the directions the data says
//    nothing about. So we split A into its eigenvectors with Jacobi rotations
//    and solve only along the directions whose eigenvalue is big enough to
//    mean something (a truncated pseudo-inverse). Along the others the vertex
//    does not move at all.
// 2. "Does not move" needs a starting point, and the origin of the world is a
//    bad one. We solve for the offset from the mass point instead: the
//    numbers stay small (good for precision), and in the directions that were
//    cut off the answer is the mass point, the best guess available. On a
//    crease this yields the point of the crease nearest the mass point.
// 3. The best-fit point can lie outside the cell (two walls that would meet
//    two cells further on). A vertex outside its cell tangles the mesh, so
//    the result is clamped to the cell, and if the clamped point fits the
//    planes worse than the mass point did, the mass point is returned.
//
// Whatever the input, the result is a finite point inside the cell; the worst
// case is the surface-nets answer. The function is pure and deterministic
// (fixed rotation order, no randomness), so a bake is reproducible. It runs
// once per surface cell, so the two 3x3 work matrices are module-level
// scratch and, for flat input, the only allocation is the returned array.

/**
 * Eigenvalues of A smaller than this fraction of the largest count as zero.
 * For two planes the ratio of the eigenvalues is tan^2(angle / 2), so 0.01
 * treats creases shallower than about 11 degrees as flat. That is far above
 * the noise in sampled normals and far below any corner worth keeping. It is
 * the usual dual-contouring choice: 0.1 on the singular values, squared.
 */
const RANK_TOLERANCE = 0.01

/**
 * Jacobi converges quadratically; a 3x3 matrix needs about four sweeps. The
 * cap only guarantees that the loop ends.
 */
const MAX_SWEEPS = 8

// Scratch, row-major 3x3. A starts as the normal matrix and ends up diagonal
// (the eigenvalues); V collects the rotations and ends up holding the
// eigenvectors in its columns.
const A = new Float64Array(9)
const V = new Float64Array(9)

/**
 * One Jacobi rotation: turn the (p, q) plane by the angle that makes
 * A[p][q] zero. A becomes J^T A J (same eigenvalues), V becomes V J.
 */
function rotate(p, q) {
  const apq = A[3 * p + q]
  if (apq === 0) return
  // t is the tangent of the rotation angle: the smaller root of
  // t^2 + 2 t theta - 1 = 0, which is the numerically stable one.
  const theta = (A[4 * q] - A[4 * p]) / (2 * apq)
  const t = (theta < 0 ? -1 : 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
  const c = 1 / Math.sqrt(t * t + 1)
  const s = t * c
  for (let k = 0; k < 3; k++) {
    const akp = A[3 * k + p]
    const akq = A[3 * k + q]
    A[3 * k + p] = c * akp - s * akq
    A[3 * k + q] = s * akp + c * akq
    const vkp = V[3 * k + p]
    const vkq = V[3 * k + q]
    V[3 * k + p] = c * vkp - s * vkq
    V[3 * k + q] = s * vkp + c * vkq
  }
  for (let k = 0; k < 3; k++) {
    const apk = A[3 * p + k]
    const aqk = A[3 * q + k]
    A[3 * p + k] = c * apk - s * aqk
    A[3 * q + k] = s * apk + c * aqk
  }
}

function clamp(value, low, high) {
  return Math.min(Math.max(value, low), high)
}

/** The value moved into [low, high]; the middle of the range if it is not a number. */
function intoCell(value, low, high) {
  return Number.isFinite(value) ? clamp(value, low, high) : (low + high) / 2
}

/**
 * A list of triples as one flat list of numbers; a list that is flat already
 * is returned as it is. A triple may be a plain or a typed array, which is why
 * this is not Array.prototype.flat: that leaves typed arrays unopened.
 */
function flatten(list) {
  const isTriple = Array.isArray(list[0]) || ArrayBuffer.isView(list[0])
  return isTriple ? list.flatMap((triple) => [triple[0], triple[1], triple[2]]) : list
}

/**
 * Where to put the vertex of one grid cell.
 *
 * @param points  the edge crossings: a flat array or typed array
 *                [x0, y0, z0, x1, ...], or an array of [x, y, z] triples
 *                (each a plain or a typed array)
 * @param normals the unit surface normal at each crossing, in either layout
 * @param cellMin [x, y, z] of the cell's minimum corner
 * @param cellMax [x, y, z] of the cell's maximum corner
 * @returns [x, y, z], always finite and inside the cell
 */
export function solveCellVertex(points, normals, cellMin, cellMax) {
  points = flatten(points)
  normals = flatten(normals)
  const count = points.length / 3

  // Mass point. With no crossings this is 0 / 0 = NaN, which the fallback
  // below turns into the cell centre.
  let mx = 0
  let my = 0
  let mz = 0
  for (let i = 0; i < points.length; i += 3) {
    mx += points[i]
    my += points[i + 1]
    mz += points[i + 2]
  }
  mx /= count
  my /= count
  mz /= count

  // The answer of last resort: the mass point, pulled into the cell in case
  // the caller's crossings were not, or the cell centre if it is not a number.
  const fx = intoCell(mx, cellMin[0], cellMax[0])
  const fy = intoCell(my, cellMin[1], cellMax[1])
  const fz = intoCell(mz, cellMin[2], cellMax[2])

  // A = sum(n n^T) (symmetric, six numbers) and b = sum(n (n . (p - mass))).
  let axx = 0
  let axy = 0
  let axz = 0
  let ayy = 0
  let ayz = 0
  let azz = 0
  let bx = 0
  let by = 0
  let bz = 0
  for (let i = 0; i < points.length; i += 3) {
    const nx = normals[i]
    const ny = normals[i + 1]
    const nz = normals[i + 2]
    const d = nx * (points[i] - mx) + ny * (points[i + 1] - my) + nz * (points[i + 2] - mz)
    axx += nx * nx
    axy += nx * ny
    axz += nx * nz
    ayy += ny * ny
    ayz += ny * nz
    azz += nz * nz
    bx += nx * d
    by += ny * d
    bz += nz * d
  }

  // The trace is the sum of the eigenvalues. Zero means no normal carried any
  // information; NaN means the input was broken. Neither can be solved.
  const trace = axx + ayy + azz
  if (!(trace > 0)) return [fx, fy, fz]

  // Diagonalise A. The three rotations are applied in a fixed order until the
  // off-diagonal part is negligible next to the eigenvalues.
  A[0] = axx
  A[1] = A[3] = axy
  A[2] = A[6] = axz
  A[4] = ayy
  A[5] = A[7] = ayz
  A[8] = azz
  V.fill(0)
  V[0] = V[4] = V[8] = 1
  for (let sweep = 0; sweep < MAX_SWEEPS; sweep++) {
    const offDiagonal = A[1] * A[1] + A[2] * A[2] + A[5] * A[5]
    if (offDiagonal <= 1e-24 * trace * trace) break
    rotate(0, 1)
    rotate(0, 2)
    rotate(1, 2)
  }

  // Truncated pseudo-inverse: start at the mass point and move only along
  // the eigenvectors the data constrains.
  const cutoff = RANK_TOLERANCE * Math.max(A[0], A[4], A[8])
  let x = mx
  let y = my
  let z = mz
  for (let k = 0; k < 3; k++) {
    const eigenvalue = A[4 * k]
    if (eigenvalue <= cutoff) continue
    const vx = V[k]
    const vy = V[3 + k]
    const vz = V[6 + k]
    const step = (vx * bx + vy * by + vz * bz) / eigenvalue
    x += vx * step
    y += vy * step
    z += vz * step
  }

  // Keep the vertex in its cell, then check the clamp did not cost more than
  // it was worth. With d = clamped - mass, E(clamped) - E(mass) is
  // d^T A d - 2 d . b. (An unclamped solution never fits worse than the mass
  // point. A NaN that got this far fails the comparison and falls back too.)
  x = clamp(x, cellMin[0], cellMax[0])
  y = clamp(y, cellMin[1], cellMax[1])
  z = clamp(z, cellMin[2], cellMax[2])
  const dx = x - mx
  const dy = y - my
  const dz = z - mz
  const errorChange =
    dx * (axx * dx + axy * dy + axz * dz) +
    dy * (axy * dx + ayy * dy + ayz * dz) +
    dz * (axz * dx + ayz * dy + azz * dz) -
    2 * (dx * bx + dy * by + dz * bz)
  return errorChange <= 0 ? [x, y, z] : [fx, fy, fz]
}
