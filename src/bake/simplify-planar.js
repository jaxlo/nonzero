// Planar simplification of baked meshes (design.md D6).
//
// Meshing a signed distance function on a grid turns a flat wall into
// thousands of small triangles: at 25 cm cells one square metre is 32 of them.
// simplifyPlanar(mesh) removes the vertices a flat area does not need and
// returns a mesh that looks the same with far fewer triangles.
//
//   mesh in, mesh out:  { positions: Float32Array, materials: Uint8Array }
//   positions: 9 floats per triangle (non-indexed), metres, +Y up, wound
//              counter-clockwise seen from outside
//   materials: one palette index per triangle
//
// HOW IT WORKS
//
// 1. Weld. The input is a triangle soup, so corners that sit at exactly the
//    same position are given one vertex id. Everything after this works on
//    ids, which is what makes "these two triangles share an edge" answerable.
//
// 2. Regions. Triangles are grouped into flat regions by flood fill from a
//    seed triangle across shared edges. A triangle joins when it has the
//    seed's material, its normal is within the angle tolerance of the region's
//    plane, and its three vertices are within half the distance tolerance of
//    that plane. Every vertex of a region therefore lies in a slab that is one
//    tolerance thick, so however the region is re-triangulated later, its
//    surface cannot move by more than the tolerance. The plane starts as the
//    seed triangle's and is then refitted to everything the fill found,
//    because one small triangle is a poor measurement of a large wall.
//
// 3. Decide, for the whole mesh at once, which vertices may go:
//    - a vertex whose triangles all belong to one region is not needed;
//    - a vertex on the border between exactly two regions is not needed if
//      the border is straight there. Borders are cut into chains that run from
//      one corner (a vertex where three or more regions meet) to the next,
//      and each chain is thinned with the Douglas-Peucker rule: keep the two
//      ends, find the vertex farthest from the straight line between them,
//      and if it is farther than half the tolerance keep it and repeat on both
//      halves. Deciding per chain, not per vertex, is what stops a gently
//      curving border from being straightened a little at a time;
//    - every other vertex stays.
//
// 4. Remove those vertices one at a time. Removing a vertex deletes the fan of
//    triangles around it, which leaves a polygonal hole bounded by the
//    vertex's neighbours; the hole is filled by ear clipping. For a border
//    vertex the fan is two half-fans, one per region, each filled separately,
//    and both end up using the same new border edge. Vertices with small fans
//    go first, which keeps the holes small (see the loop at the end).
//
// WHY ONE VERTEX AT A TIME
//
// The textbook alternative extracts each region's outline, bridges its holes
// into one polygon and ear-clips that. It needs outline tracing, hole
// bridging, and a way to keep neighbours consistent when one region fails.
// Removing single vertices needs none of that:
//
// - the mesh is valid after every step. Each step replaces a patch by another
//   patch with the same outline, so a closed mesh stays closed and no
//   T-junction can appear, by construction instead of by a final check;
// - holes and non-convex regions need no special case, because the polygon
//   being filled is only ever the small neighbourhood of one vertex;
// - failure is local. If a hole cannot be filled with sound triangles, that
//   one vertex stays and its original triangles are kept untouched.
//
// The result has the same number of triangles as the textbook method whenever
// every unneeded vertex could be removed, because any triangulation of a
// region over the same vertices has the same triangle count.
//
// WHAT IS LEFT ALONE
//
// - A vertex whose triangles do not form one closed fan (an open border, an
//   edge shared by three or more triangles, two fans touching at a point) is
//   never removed, and regions do not grow across such edges.
// - A new triangle is only accepted if it is "sound": its own normal is
//   within the angle tolerance of the region's plane, so flat shading does not
//   change, and it is thicker than half the distance tolerance, so no
//   degenerate triangle is ever written.
// - Welding is exact. Two corners that differ in the last bit are different
//   vertices, and the crack between them is treated as an open border.
//
// Everything is processed in input order with no randomness, so the same
// input always gives the same output. Triangles that are not touched keep
// their place in the output.

// A wall is flat to within floating-point noise (around 0.01 mm at plaza
// coordinates in 32-bit floats), and the smallest feature the grid can produce
// is a cell of 250 mm, so 1 mm separates the two cleanly.
const DISTANCE_TOLERANCE = 0.001 // metres

// One degree. Neighbouring 25 cm facets on a curve of 14 m radius differ by
// this much, so anything visibly round keeps its facets.
const ANGLE_TOLERANCE = Math.PI / 180 // radians

/**
 * Merge flat, same-material areas of a mesh into few triangles.
 *
 * @param {{ positions: Float32Array, materials: Uint8Array }} mesh  not modified
 * @param {{ distanceTolerance?: number, angleTolerance?: number }} [options]
 *   distanceTolerance: how far the surface may move, in metres (default 0.001)
 *   angleTolerance: how far a face normal may turn, in radians (default 1 degree)
 * @returns {{ positions: Float32Array, materials: Uint8Array }} a new mesh
 */
export function simplifyPlanar(mesh, options = {}) {
  const { positions, materials } = mesh
  const triangleCount = materials.length
  if (positions.length !== triangleCount * 9) {
    throw new Error('simplifyPlanar: positions must hold 9 floats for each entry of materials')
  }
  // Half the tolerance is the one length used for every "is it on this plane /
  // on this line" question. Two things within half a tolerance of the same
  // plane or line are within one tolerance of each other.
  const half = (options.distanceTolerance ?? DISTANCE_TOLERANCE) / 2
  const cosAngle = Math.cos(options.angleTolerance ?? ANGLE_TOLERANCE)

  // ---- 1. Weld -----------------------------------------------------------

  // pos: 3 numbers per vertex. tri: 3 vertex ids per triangle.
  const { pos, tri, vertexCount } = weld(positions)

  // fans[v] lists the triangles that use vertex v. It is the only adjacency
  // structure: an edge's triangles are found by scanning one endpoint's fan.
  const fans = Array.from({ length: vertexCount }, () => [])
  for (let t = 0; t < triangleCount; t++) {
    for (let c = 0; c < 3; c++) fans[tri[3 * t + c]].push(t)
  }

  // The triangle on the other side of edge a-b of triangle t, or -1 unless
  // exactly one other triangle uses that edge.
  function across(t, a, b) {
    let other = -1
    for (const s of fans[a]) {
      if (s === t || !uses(s, b)) continue
      if (other !== -1) return -1
      other = s
    }
    return other
  }

  function uses(t, v) {
    return tri[3 * t] === v || tri[3 * t + 1] === v || tri[3 * t + 2] === v
  }

  // ---- 2. Regions ----------------------------------------------------------

  // Unit normal and twice the area of every triangle. A triangle with no area
  // gets the normal (0, 0, 0), fails every angle test, and so stays a region
  // of its own.
  const normal = new Float64Array(3 * triangleCount)
  const doubleArea = new Float64Array(triangleCount)
  for (let t = 0; t < triangleCount; t++) {
    const a = 3 * tri[3 * t], b = 3 * tri[3 * t + 1], c = 3 * tri[3 * t + 2]
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2]
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2]
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const length = Math.hypot(nx, ny, nz)
    if (length > 0) {
      normal[3 * t] = nx / length
      normal[3 * t + 1] = ny / length
      normal[3 * t + 2] = nz / length
      doubleArea[t] = length
    }
  }

  // Does triangle t lie in the plane with unit normal (nx, ny, nz) that sits
  // `offset` along that normal from the origin?
  function fits(t, nx, ny, nz, offset) {
    if (!(normal[3 * t] * nx + normal[3 * t + 1] * ny + normal[3 * t + 2] * nz >= cosAngle)) return false
    for (let c = 0; c < 3; c++) {
      const p = 3 * tri[3 * t + c]
      if (!(Math.abs(pos[p] * nx + pos[p + 1] * ny + pos[p + 2] * nz - offset) <= half)) return false
    }
    return true
  }

  const region = new Int32Array(triangleCount).fill(-1) // region id per triangle
  const regionNormal = [] // 3 numbers per region
  const regionMaterial = [] // 1 number per region
  const queue = new Int32Array(triangleCount)

  // Flood fill from seed across shared edges, labelling every triangle of the
  // seed's material that fits the plane as region r. Returns how many
  // triangles that was; they are queue[0] to queue[count - 1].
  function grow(seed, r, nx, ny, nz, offset) {
    region[seed] = r
    queue[0] = seed
    let tail = 1
    for (let head = 0; head < tail; head++) {
      const t = queue[head]
      for (let c = 0; c < 3; c++) {
        const s = across(t, tri[3 * t + c], tri[3 * t + (c + 1) % 3])
        if (s === -1 || region[s] !== -1 || materials[s] !== materials[seed]) continue
        if (!fits(s, nx, ny, nz, offset)) continue
        region[s] = r
        queue[tail++] = s
      }
    }
    return tail
  }

  for (let seed = 0; seed < triangleCount; seed++) {
    if (region[seed] !== -1) continue
    const r = regionMaterial.length
    // First guess: the seed triangle's own plane.
    let nx = normal[3 * seed], ny = normal[3 * seed + 1], nz = normal[3 * seed + 2]
    const p = 3 * tri[3 * seed]
    let count = grow(seed, r, nx, ny, nz, pos[p] * nx + pos[p + 1] * ny + pos[p + 2] * nz)
    // One 25 cm triangle is a poor measurement of a 40 m wall: 32-bit rounding
    // tilts its normal by about a hundred-thousandth of a radian, which is
    // half a millimetre at the far end of the wall, and the fill stops there
    // with a ragged edge. So fit a plane to everything found so far
    // (area-weighted mean normal, through the mean corner), fill again with
    // that plane, and repeat for as long as the region keeps growing. Each
    // fill uses one fixed plane from start to finish, so "every vertex within
    // half a tolerance of the region's plane" holds exactly for the last one.
    for (let before = 1; count > before; ) {
      before = count
      let sx = 0, sy = 0, sz = 0, cx = 0, cy = 0, cz = 0
      for (let i = 0; i < count; i++) {
        const t = queue[i]
        sx += normal[3 * t] * doubleArea[t]
        sy += normal[3 * t + 1] * doubleArea[t]
        sz += normal[3 * t + 2] * doubleArea[t]
        for (let c = 0; c < 3; c++) {
          const q = 3 * tri[3 * t + c]
          cx += pos[q]
          cy += pos[q + 1]
          cz += pos[q + 2]
        }
      }
      const length = Math.hypot(sx, sy, sz)
      const fx = sx / length, fy = sy / length, fz = sz / length
      const offset = (cx * fx + cy * fy + cz * fz) / (3 * count)
      // On a gently curved surface the fitted plane can miss the seed itself.
      // Then the fill just done, which is already labelled, is the region.
      if (!fits(seed, fx, fy, fz, offset)) break
      for (let i = 0; i < count; i++) region[queue[i]] = -1
      count = grow(seed, r, fx, fy, fz, offset)
      nx = fx
      ny = fy
      nz = fz
    }
    regionNormal.push(nx, ny, nz)
    regionMaterial.push(materials[seed])
  }

  // ---- The fan around a vertex --------------------------------------------

  // ring(v) puts the triangles around v in order, counter-clockwise seen from
  // outside, into three parallel scratch arrays:
  //   ringTri[i]   the i-th triangle, which is (v, ringFrom[i], ringTo[i])
  //   ringFrom[i]  the i-th neighbour of v
  //   ringTo[i]    the next neighbour, equal to ringFrom[i + 1]
  // It returns the number of triangles, or 0 when they do not form exactly one
  // closed fan with distinct neighbours. Only a vertex with such a fan can be
  // reasoned about, so a 0 always means "leave this vertex alone".
  const ringTri = []
  const ringFrom = []
  const ringTo = []
  function ring(v) {
    const count = fans[v].length
    if (count < 3) return 0
    for (let i = 0; i < count; i++) {
      const t = fans[v][i]
      const c = tri[3 * t] === v ? 0 : tri[3 * t + 1] === v ? 1 : 2
      ringTri[i] = t
      ringFrom[i] = tri[3 * t + (c + 1) % 3]
      ringTo[i] = tri[3 * t + (c + 2) % 3]
      if (ringFrom[i] === v || ringTo[i] === v) return 0 // a triangle that uses v twice
    }
    // Selection sort into fan order: the successor of triangle i is the one
    // that starts where i ends. More than one candidate means an edge with
    // too many triangles; none, or coming back to the start early, means the
    // fan is open or is really several fans.
    for (let i = 0; i < count - 1; i++) {
      if (ringTo[i] === ringFrom[0]) return 0
      let next = -1
      for (let j = i + 1; j < count; j++) {
        if (ringFrom[j] !== ringTo[i]) continue
        if (next !== -1) return 0
        next = j
      }
      if (next === -1) return 0
      swap(ringTri, i + 1, next)
      swap(ringFrom, i + 1, next)
      swap(ringTo, i + 1, next)
    }
    return ringTo[count - 1] === ringFrom[0] ? count : 0
  }

  // Going once round the ring, where does the region change? Returns how many
  // times, and the ring indices of the first two changes. Index i means the
  // spoke from v to ringFrom[i] separates two regions.
  function regionChanges(count) {
    let changes = 0, first = 0, second = 0
    for (let i = 0; i < count; i++) {
      if (region[ringTri[i]] === region[ringTri[(i + count - 1) % count]]) continue
      if (changes === 0) first = i
      if (changes === 1) second = i
      changes++
    }
    return { changes, first, second }
  }

  // ---- 3. Which vertices may go ----------------------------------------------

  // unneeded[v] is 1 for a vertex inside one region, and (set further down)
  // for a vertex on a straight stretch of border.
  //
  // A "chain vertex" sits on the border between exactly two regions. Its two
  // neighbours along that border are recorded in chainA and chainB; -1 marks
  // every other vertex. The relation is mutual: if u is the border neighbour
  // of chain vertex v and u is itself a chain vertex, then v is a border
  // neighbour of u, because both see the same edge with the same two regions
  // beside it.
  const unneeded = new Uint8Array(vertexCount)
  const chainA = new Int32Array(vertexCount).fill(-1)
  const chainB = new Int32Array(vertexCount).fill(-1)
  for (let v = 0; v < vertexCount; v++) {
    const count = ring(v)
    if (count === 0) continue
    const { changes, first, second } = regionChanges(count)
    if (changes === 0) unneeded[v] = 1
    if (changes !== 2) continue
    chainA[v] = ringFrom[first]
    chainB[v] = ringFrom[second]
  }
  const isChain = (v) => chainA[v] !== -1
  const onward = (from, v) => (chainA[v] === from ? chainB[v] : chainA[v])

  const visited = new Uint8Array(vertexCount)
  for (let v = 0; v < vertexCount; v++) {
    if (!isChain(v) || visited[v]) continue
    // Walk from v to one end of its chain: a vertex that is not a chain
    // vertex, or v again if the border is a closed loop without corners.
    let previous = v, end = chainA[v]
    while (end !== v && isChain(end)) {
      const next = onward(previous, end)
      previous = end
      end = next
    }
    // Walk back from that end, collecting the whole chain, ends included.
    let line = [end]
    for (let from = end, at = previous; ; ) {
      line.push(at)
      if (at === end || !isChain(at)) break
      visited[at] = 1
      const next = onward(from, at)
      from = at
      at = next
    }
    if (isChain(end)) {
      // A closed loop (say, a doormat of another material lying in a floor)
      // has no corner to start from. Start at the vertex farthest from an
      // arbitrary one: it is an extreme point of the loop, so a true corner.
      visited[end] = 1
      const loop = line.slice(0, -1)
      let far = 0, farthest = 0
      for (let i = 1; i < loop.length; i++) {
        const d = distanceToSegmentSquared(pos, loop[i], loop[0], loop[0])
        if (d > farthest) { farthest = d; far = i }
      }
      line = [...loop.slice(far), ...loop.slice(0, far), loop[far]]
    }
    // Douglas-Peucker. spans holds pairs of indices into line still to check.
    const kept = new Uint8Array(line.length)
    const spans = [0, line.length - 1]
    while (spans.length > 0) {
      const j = spans.pop(), i = spans.pop()
      let far = -1, farthest = half * half
      for (let k = i + 1; k < j; k++) {
        const d = distanceToSegmentSquared(pos, line[k], line[i], line[j])
        if (d > farthest) { farthest = d; far = k }
      }
      if (far === -1) continue
      kept[far] = 1
      spans.push(i, far, far, j)
    }
    for (let k = 1; k < line.length - 1; k++) {
      if (!kept[k]) unneeded[line[k]] = 1
    }
  }

  // ---- 4. Remove vertices ---------------------------------------------------

  const cos2 = cosAngle * cosAngle

  // A triangle worth writing: it faces the way region r faces, to within the
  // angle tolerance, and its height over its longest side is more than half
  // the distance tolerance.
  function sound(a, b, c, r) {
    a *= 3; b *= 3; c *= 3; r *= 3
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2]
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2]
    const wx = vx - ux, wy = vy - uy, wz = vz - uz
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx
    const facing = nx * regionNormal[r] + ny * regionNormal[r + 1] + nz * regionNormal[r + 2]
    const doubleArea2 = nx * nx + ny * ny + nz * nz
    if (!(facing > 0 && facing * facing >= cos2 * doubleArea2)) return false
    const longest2 = Math.max(ux * ux + uy * uy + uz * uz, vx * vx + vy * vy + vz * vz, wx * wx + wy * wy + wz * wz)
    return doubleArea2 > half * half * longest2 // height = double area / longest side
  }

  // How far p is to the left of the line a -> b, looking down on region r's
  // plane from outside. Positive is the inside of a counter-clockwise polygon.
  function leftOf(a, b, p, r) {
    a *= 3; b *= 3; p *= 3; r *= 3
    const ex = pos[b] - pos[a], ey = pos[b + 1] - pos[a + 1], ez = pos[b + 2] - pos[a + 2]
    const px = pos[p] - pos[a], py = pos[p + 1] - pos[a + 1], pz = pos[p + 2] - pos[a + 2]
    const nx = regionNormal[r], ny = regionNormal[r + 1], nz = regionNormal[r + 2]
    // (normal x edge) points left of the edge, in the plane.
    const lx = ny * ez - nz * ey, ly = nz * ex - nx * ez, lz = nx * ey - ny * ex
    return (lx * px + ly * py + lz * pz) / Math.hypot(ex, ey, ez)
  }

  // Is edge a-b already used by a triangle that is not part of the fan around
  // v? Filling a hole with such an edge would give that edge three or four
  // triangles. It cannot happen on a truly flat patch, but meshers do produce
  // overlapping geometry, and this check is what makes "the mesh stays valid"
  // unconditional.
  function edgeElsewhere(a, b, v) {
    for (const t of fans[a]) {
      if (uses(t, b) && !uses(t, v)) return true
    }
    return false
  }

  // Ear clipping. polygon is a list of vertex ids, counter-clockwise in region
  // r's plane; it is consumed. Triangles are appended to `filled` as
  // (a, b, c, r). Returns false if it gets stuck, which the caller treats as
  // "do not remove this vertex".
  //
  // An ear is a corner b with neighbours a and c whose triangle is sound and
  // has no other polygon vertex inside it or within half a tolerance of it.
  // A simple polygon always has such a corner, so on clean input this cannot
  // get stuck; a vertex lying exactly on the line a-c blocks the ear, which is
  // what prevents a zero-area triangle later on.
  const filled = []
  function fill(polygon, r, v) {
    if (polygon.length < 3) return false
    let i = 0, misses = 0
    while (polygon.length > 3) {
      const n = polygon.length
      if (misses === n) return false // been all the way round: no ear
      i %= n
      const a = polygon[(i + n - 1) % n], b = polygon[i], c = polygon[(i + 1) % n]
      let ear = sound(a, b, c, r)
      for (let k = 0; ear && k < n; k++) {
        const p = polygon[k]
        if (p === a || p === b || p === c) continue
        if (leftOf(a, b, p, r) >= -half && leftOf(b, c, p, r) >= -half && leftOf(c, a, p, r) >= -half) ear = false
      }
      if (ear && !edgeElsewhere(a, c, v)) {
        filled.push(a, b, c, r)
        polygon.splice(i, 1)
        misses = 0
        // c now sits at index i. Skip it, so that ears are taken all round
        // the polygon instead of fanning every triangle out of vertex a.
        i++
      } else {
        misses++
        i++
      }
    }
    if (!sound(polygon[0], polygon[1], polygon[2], r)) return false
    filled.push(polygon[0], polygon[1], polygon[2], r)
    return true
  }

  // Remove vertex v and fill the hole. Returns false, having changed nothing,
  // if the hole cannot be filled with sound triangles.
  const alive = new Uint8Array(triangleCount).fill(1)
  function remove(v) {
    const count = ring(v)
    if (count === 0) return false
    const { changes, first, second } = regionChanges(count)
    filled.length = 0
    if (changes === 0) {
      // All one region: fill the whole ring.
      if (!fill(ringFrom.slice(0, count), region[ringTri[0]], v)) return false
    } else if (changes === 2) {
      // A straight border between two regions. The ring splits at the two
      // border neighbours into one polygon per region; the edge joining the
      // two neighbours closes both and becomes the new border.
      const sideA = ringFrom.slice(first, second + 1)
      const sideB = [...ringFrom.slice(second, count), ...ringFrom.slice(0, first + 1)]
      const ok =
        !edgeElsewhere(ringFrom[first], ringFrom[second], v) &&
        fill(sideA, region[ringTri[first]], v) &&
        fill(sideB, region[ringTri[second]], v)
      if (!ok) return false
    } else {
      return false
    }
    // Swap the old fan for the new triangles. Filling a hole always takes
    // fewer triangles than the fan had, so the new ones reuse the old slots
    // and the arrays never grow.
    for (let i = 0; i < count; i++) {
      const t = ringTri[i]
      alive[t] = 0
      unlist(fans[ringFrom[i]], t)
      unlist(fans[ringTo[i]], t)
    }
    fans[v].length = 0
    for (let i = 0; i < filled.length; i += 4) {
      const t = ringTri[i / 4]
      alive[t] = 1
      region[t] = filled[i + 3]
      for (let c = 0; c < 3; c++) {
        tri[3 * t + c] = filled[i + c]
        fans[filled[i + c]].push(t)
      }
    }
    return true
  }

  // Order matters for speed, not for the result's size. Removing vertices
  // strictly in id order sweeps across a wall like a wiper, and the vertices
  // just ahead of the sweep collect ever larger fans, which makes each removal
  // cost as much as the wall is wide. So the work is done in passes that only
  // touch vertices with a small fan (in a flat triangulation the average fan
  // has fewer than six triangles, so there are always plenty). The limit is
  // doubled only when a pass gets nothing done, which is how the last few
  // vertices of a big face, whose fans span the whole face, are reached.
  // A vertex whose removal failed is tried again in later passes, because its
  // surroundings may have changed.
  for (let limit = 8; ; ) {
    let removed = 0, waiting = 0
    for (let v = 0; v < vertexCount; v++) {
      if (!unneeded[v]) continue
      if (fans[v].length > limit) {
        waiting++
      } else if (remove(v)) {
        unneeded[v] = 0
        removed++
      }
    }
    if (removed > 0) continue
    if (waiting === 0) break
    limit *= 2
  }

  // ---- Write the surviving triangles back out as a soup --------------------

  let survivors = 0
  for (let t = 0; t < triangleCount; t++) survivors += alive[t]
  const out = { positions: new Float32Array(9 * survivors), materials: new Uint8Array(survivors) }
  for (let t = 0, n = 0; t < triangleCount; t++) {
    if (!alive[t]) continue
    for (let c = 0; c < 3; c++) {
      const p = 3 * tri[3 * t + c]
      out.positions[9 * n + 3 * c] = pos[p]
      out.positions[9 * n + 3 * c + 1] = pos[p + 1]
      out.positions[9 * n + 3 * c + 2] = pos[p + 2]
    }
    out.materials[n++] = regionMaterial[region[t]]
  }
  return out
}

// Give every distinct position one vertex id, in order of first appearance.
// Returns pos (3 numbers per vertex), tri (3 ids per triangle) and the count.
//
// This is a hash table with linear probing, written out by hand because a Map
// keyed by "x,y,z" strings costs a string per corner, and a world mesh has
// millions of corners. `table` holds vertex ids, -1 for an empty slot. The
// hash only has to spread positions out; equality is always the exact
// comparison of the three numbers.
function weld(positions) {
  const corners = positions.length / 3
  let size = 16
  while (size < corners * 2) size *= 2 // at most half full, so probes stay short
  const table = new Int32Array(size).fill(-1)
  const pos = new Float64Array(positions.length)
  const tri = new Int32Array(corners)
  let vertexCount = 0
  for (let c = 0; c < corners; c++) {
    const x = positions[3 * c], y = positions[3 * c + 1], z = positions[3 * c + 2]
    // 4096 steps per metre, so neighbouring grid vertices get different
    // hashes. The three primes are the usual ones for spatial hashing.
    const hash =
      Math.imul(x * 4096, 73856093) ^ Math.imul(y * 4096, 19349663) ^ Math.imul(z * 4096, 83492791)
    // Round coordinates leave the low bits of the hash at zero (a multiple of
    // 25 cm times 4096 is a multiple of 1024, and stays one when multiplied),
    // and the slot is taken from the low bits. Folding the high half onto the
    // low half first keeps such vertices from piling into a few slots.
    let slot = (hash ^ (hash >>> 16)) & (size - 1)
    for (;;) {
      const v = table[slot]
      if (v === -1) {
        table[slot] = vertexCount
        pos[3 * vertexCount] = x
        pos[3 * vertexCount + 1] = y
        pos[3 * vertexCount + 2] = z
        tri[c] = vertexCount++
        break
      }
      if (pos[3 * v] === x && pos[3 * v + 1] === y && pos[3 * v + 2] === z) {
        tri[c] = v
        break
      }
      slot = (slot + 1) & (size - 1)
    }
  }
  return { pos, tri, vertexCount }
}

// Squared distance from vertex p to the segment a-b (to the point a when a
// and b are the same vertex).
function distanceToSegmentSquared(pos, p, a, b) {
  p *= 3; a *= 3; b *= 3
  const ex = pos[b] - pos[a], ey = pos[b + 1] - pos[a + 1], ez = pos[b + 2] - pos[a + 2]
  const px = pos[p] - pos[a], py = pos[p + 1] - pos[a + 1], pz = pos[p + 2] - pos[a + 2]
  const length2 = ex * ex + ey * ey + ez * ez
  // t is how far along the segment the closest point is, clamped to its ends.
  const t = length2 > 0 ? Math.min(1, Math.max(0, (px * ex + py * ey + pz * ez) / length2)) : 0
  const dx = px - t * ex, dy = py - t * ey, dz = pz - t * ez
  return dx * dx + dy * dy + dz * dz
}

function swap(list, i, j) {
  const held = list[i]
  list[i] = list[j]
  list[j] = held
}

// Remove one occurrence of value from an unordered list.
function unlist(list, value) {
  list[list.indexOf(value)] = list[list.length - 1]
  list.pop()
}
