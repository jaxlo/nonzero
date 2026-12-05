// Planar simplification must cut the triangle count of flat areas hard and
// change nothing else: the mesh stays closed, encloses the same volume, has
// the same area of each material, and contains no degenerate triangle.
//
// Most shapes here are built from unit cubes on a grid ("voxels"), which is
// what a grid mesher's output looks like on flat surfaces: every face of every
// cube is two small triangles, and all coordinates are exact.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { simplifyPlanar } from '../src/bake/simplify-planar.js'

// ---- Measuring a mesh --------------------------------------------------------

// Everything the tests want to know about a mesh.
//   closed:  every edge is used by exactly two triangles, once in each
//            direction. This is false for a hole, a T-junction, a flipped
//            triangle or an edge shared by more than two triangles.
//   loose:   the directed edges that break that rule, sorted. A mesh that is
//            not closed must come out with exactly the loose edges it had.
//   volume:  signed volume (divergence theorem); positive for outward winding
//   area:    surface area per material index, and in total
//   thinnest: the smallest height of any triangle over its longest side
function inspect(mesh) {
  const { positions, materials } = mesh
  assert.equal(positions.length, materials.length * 9, 'nine floats per triangle')
  const edges = new Map()
  const areaByMaterial = {}
  let volume = 0, area = 0, thinnest = Infinity
  for (let t = 0; t < materials.length; t++) {
    const p = [0, 1, 2].map((c) => Array.from(positions.subarray(9 * t + 3 * c, 9 * t + 3 * c + 3)))
    const [a, b, c] = p
    for (let i = 0; i < 3; i++) {
      // "+ 0" turns -0 into 0 so both print the same.
      const key = `${p[i].map((x) => x + 0)}>${p[(i + 1) % 3].map((x) => x + 0)}`
      edges.set(key, (edges.get(key) ?? 0) + 1)
    }
    const n = cross(sub(b, a), sub(c, a))
    const doubleArea = Math.hypot(...n)
    const longest = Math.max(Math.hypot(...sub(b, a)), Math.hypot(...sub(c, b)), Math.hypot(...sub(a, c)))
    volume += dot(a, cross(b, c)) / 6
    area += doubleArea / 2
    areaByMaterial[materials[t]] = (areaByMaterial[materials[t]] ?? 0) + doubleArea / 2
    thinnest = Math.min(thinnest, doubleArea / longest)
  }
  const loose = []
  for (const [key, count] of edges) {
    const [from, to] = key.split('>')
    if (count !== 1 || edges.get(`${to}>${from}`) !== 1) loose.push(key)
  }
  loose.sort()
  return { triangles: materials.length, closed: loose.length === 0, loose, volume, area, areaByMaterial, thinnest }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

// How far simplification moved the surface: the largest distance from a
// corner of `before` to the nearest triangle of `after` that has the same
// material. Corners are what simplification removes, so they are where the
// old surface is farthest from the new one, and asking for the same material
// also catches a border between two materials that slid along a flat face.
// Every corner is tried against every triangle, so keep `after` small.
function moved(before, after) {
  const point = (mesh, i) => Array.from(mesh.positions.subarray(3 * i, 3 * i + 3))
  const triangles = Array.from(after.materials, (m, t) => [m, point(after, 3 * t), point(after, 3 * t + 1), point(after, 3 * t + 2)])
  const seen = new Set()
  let worst = 0
  for (let i = 0; i < before.positions.length / 3; i++) {
    const p = point(before, i), material = before.materials[Math.floor(i / 3)]
    if (seen.has(`${material}:${p}`)) continue
    seen.add(`${material}:${p}`)
    let nearest = Infinity
    for (const [m, a, b, c] of triangles) {
      if (m === material) nearest = Math.min(nearest, distanceToTriangle(p, a, b, c))
    }
    worst = Math.max(worst, nearest)
  }
  return worst
}

// Over the triangle the nearest point is straight down on its plane;
// everywhere else it is on one of the three sides.
function distanceToTriangle(p, a, b, c) {
  const n = cross(sub(b, a), sub(c, a))
  const over = [[a, b], [b, c], [c, a]].every(([u, v]) => dot(cross(sub(v, u), sub(p, u)), n) >= 0)
  if (over) return Math.abs(dot(sub(p, a), n)) / Math.hypot(...n)
  return Math.min(distanceToSegment(p, a, b), distanceToSegment(p, b, c), distanceToSegment(p, c, a))
}

function distanceToSegment(p, a, b) {
  const e = sub(b, a), d = sub(p, a)
  const t = Math.min(1, Math.max(0, dot(d, e) / dot(e, e)))
  return Math.hypot(d[0] - t * e[0], d[1] - t * e[1], d[2] - t * e[2])
}

function close(actual, expected, relative, message) {
  assert.ok(Math.abs(actual - expected) <= relative * Math.abs(expected), `${message}: ${actual} vs ${expected}`)
}

// Simplify a closed solid and check everything that must hold for any input:
// still closed, same volume, same area of each material, nothing degenerate.
// Returns the measurements of the output.
function simplifySolid(mesh, options) {
  const before = inspect(mesh)
  assert.ok(before.closed, 'the test shape itself must be closed')
  const after = inspect(simplifyPlanar(mesh, options))
  assert.ok(after.closed, 'output is closed')
  close(after.volume, before.volume, 1e-6, 'signed volume')
  assert.deepEqual(Object.keys(after.areaByMaterial), Object.keys(before.areaByMaterial), 'same materials')
  for (const m of Object.keys(before.areaByMaterial)) {
    close(after.areaByMaterial[m], before.areaByMaterial[m], 1e-6, `area of material ${m}`)
  }
  assert.ok(after.thinnest > 1e-4, `no degenerate triangle (thinnest ${after.thinnest})`)
  return after
}

// ---- Building meshes -----------------------------------------------------------

function toMesh(triangles) {
  // triangles: [[a, b, c, material], ...] with a, b, c as [x, y, z]
  return {
    positions: new Float32Array(triangles.flatMap(([a, b, c]) => [...a, ...b, ...c])),
    materials: new Uint8Array(triangles.map((t) => t[3])),
  }
}

// The surface of a set of unit cubes: one square (two triangles) for every
// cube face that has no cube behind it. solid(x, y, z) says whether a cube
// occupies the cell whose low corner is (x, y, z), for 0 <= x, y, z < size.
// material(x, y, z, axis, sign) picks the palette index of a face. Cubes must
// not touch along an edge only, or the surface is not a proper solid.
function voxels(size, solid, material = () => 0, cell = 0.25) {
  const inside = (x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < size && y < size && z < size && solid(x, y, z)
  const triangles = []
  for (let x = 0; x < size; x++) for (let y = 0; y < size; y++) for (let z = 0; z < size; z++) {
    if (!inside(x, y, z)) continue
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const step = [0, 0, 0]
      step[axis] = sign
      if (inside(x + step[0], y + step[1], z + step[2])) continue
      // u and v are the two axes of the face; u x v points along +axis.
      const u = (axis + 1) % 3, v = (axis + 2) % 3
      const corner = (du, dv) => {
        const p = [x, y, z]
        if (sign > 0) p[axis] += 1
        p[u] += du
        p[v] += dv
        return p.map((n) => n * cell)
      }
      const quad = [corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 1)]
      if (sign < 0) quad.reverse()
      const m = material(x, y, z, axis, sign)
      triangles.push([quad[0], quad[1], quad[2], m], [quad[0], quad[2], quad[3], m])
    }
  }
  return toMesh(triangles)
}

// A terrain block: a grid of n x n cells with the given heights on top, flat
// walls round the sides and a flat, equally fine bottom at y = -1.
function heightfield(n, height) {
  const top = (i, j) => [i, height(i, j), j]
  const bottom = (i, j) => [i, -1, j]
  const triangles = []
  const quad = (a, b, c, d) => triangles.push([a, b, c, 0], [a, c, d, 0])
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    quad(top(i, j), top(i, j + 1), top(i + 1, j + 1), top(i + 1, j))
    quad(bottom(i, j), bottom(i + 1, j), bottom(i + 1, j + 1), bottom(i, j + 1))
  }
  for (let i = 0; i < n; i++) {
    quad(bottom(i, 0), top(i, 0), top(i + 1, 0), bottom(i + 1, 0)) // z = 0 side
    quad(bottom(i + 1, n), top(i + 1, n), top(i, n), bottom(i, n)) // z = n side
    quad(bottom(0, i + 1), top(0, i + 1), top(0, i), bottom(0, i)) // x = 0 side
    quad(bottom(n, i), top(n, i), top(n, i + 1), bottom(n, i + 1)) // x = n side
  }
  return toMesh(triangles)
}

// A latitude/longitude sphere: triangle fans at the poles, quads in between.
function sphere(radius, rings, segments) {
  const point = (i, j) => {
    if (i === 0 || i === rings) return [0, i === 0 ? radius : -radius, 0] // exactly one vertex per pole
    const polar = (Math.PI * i) / rings, around = (2 * Math.PI * (j % segments)) / segments
    return [radius * Math.sin(polar) * Math.sin(around), radius * Math.cos(polar), radius * Math.sin(polar) * Math.cos(around)]
  }
  const triangles = []
  for (let i = 0; i < rings; i++) for (let j = 0; j < segments; j++) {
    const a = point(i, j), b = point(i + 1, j), c = point(i + 1, j + 1), d = point(i, j + 1)
    if (i > 0) triangles.push([a, c, d, 0])
    if (i < rings - 1) triangles.push([a, b, c, 0])
  }
  return toMesh(triangles)
}

// A small deterministic random number generator (mulberry32), 0 <= x < 1.
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The same mesh with the triangles for which first(t) is true moved to the front.
function reordered(mesh, first) {
  const order = Array.from(mesh.materials, (_, t) => t).sort((s, t) => first(t) - first(s))
  return {
    positions: new Float32Array(order.flatMap((t) => Array.from(mesh.positions.subarray(9 * t, 9 * t + 9)))),
    materials: new Uint8Array(order.map((t) => mesh.materials[t])),
  }
}

// Triangles as sorted strings, for comparing two meshes regardless of order.
function sortedTriangles(mesh) {
  return Array.from(mesh.materials, (m, t) => `${m}:${mesh.positions.subarray(9 * t, 9 * t + 9).join(',')}`).sort()
}

// ---- The shapes named in the task ------------------------------------------------

test('a finely tessellated cube collapses to 12 triangles', () => {
  const cube = voxels(16, () => true)
  assert.equal(cube.materials.length, 6 * 16 * 16 * 2)
  const after = simplifySolid(cube)
  assert.equal(after.triangles, 12)
  close(after.volume, 4 * 4 * 4, 1e-9, 'a 4 m cube')
})

test('a wall with a rectangular hole through it becomes a 32-triangle frame', () => {
  // 20 x 12 cells and 3 thick, with a window of 6 x 4 cells.
  const wall = voxels(20, (x, y, z) => y < 12 && z < 3 && !(x >= 5 && x < 11 && y >= 4 && y < 8))
  const after = simplifySolid(wall)
  // 16 corners. Front and back are rings of 8 triangles each; the four outer
  // and the four inner sides are rectangles.
  assert.equal(after.triangles, 8 + 8 + 4 * 2 + 4 * 2)
})

test('an L-shaped prism becomes 20 triangles', () => {
  const prism = voxels(12, (x, y, z) => y < 5 && (x < 4 || z < 4))
  const after = simplifySolid(prism)
  // The L on top and underneath is a hexagon (4 triangles each); six sides.
  assert.equal(after.triangles, 4 + 4 + 6 * 2)
})

test('a two-material checker keeps every material boundary', () => {
  // A slab of 16 x 16 cells whose top is a checkerboard of 4 x 4-cell squares.
  const checker = (x, y, z, axis, sign) => (axis === 1 && sign > 0 ? 1 + ((x >> 2) + (z >> 2)) % 2 : 0)
  const slab = voxels(16, (x, y) => y < 2, checker)
  const after = simplifySolid(slab) // compares the area of each material
  // 16 squares of 2 triangles; each side wall has 3 extra vertices along its
  // top edge where squares meet, so 5 triangles; the underside has 2.
  assert.equal(after.triangles, 16 * 2 + 4 * 5 + 2)
})

test('a sphere is returned unchanged', () => {
  const ball = sphere(2, 16, 24)
  const out = simplifyPlanar(ball)
  assert.deepEqual(sortedTriangles(out), sortedTriangles(ball))
  assert.ok(inspect(out).closed)
})

test('a large random heightfield keeps its bumps and flattens its plateau', () => {
  const n = 120, lo = 40, hi = 90 // the plateau covers cells lo..hi in both directions
  const next = random(1)
  const heights = Array.from({ length: (n + 1) * (n + 1) }, () => 1 + next())
  const onPlateau = (i, j) => i >= lo && i <= hi && j >= lo && j <= hi
  const field = heightfield(n, (i, j) => (onPlateau(i, j) ? 3 : heights[i * (n + 1) + j]))
  const before = field.materials.length
  const after = simplifySolid(field)
  const p = hi - lo
  // Bumpy top: untouched. Plateau: a square whose 4p border vertices all stay
  // (the bumps beside it need them), so 4p - 2 triangles. Each side wall keeps
  // its n + 1 top vertices and two bottom corners: n + 1 triangles. Bottom: 2.
  assert.equal(after.triangles, 2 * (n * n - p * p) + (4 * p - 2) + 4 * (n + 1) + 2)
  assert.ok(after.triangles < before / 2)
})

// ---- Properties beyond the named shapes --------------------------------------------

test('the same input gives the same output, and the input is not modified', () => {
  const wall = voxels(20, (x, y, z) => y < 12 && z < 3 && !(x >= 5 && x < 11 && y >= 4 && y < 8))
  const copy = { positions: wall.positions.slice(), materials: wall.materials.slice() }
  const first = simplifyPlanar(wall)
  const second = simplifyPlanar(wall)
  assert.deepEqual(first, second)
  assert.deepEqual(wall, copy)
})

test('a patch of another material inside a flat face keeps its outline', () => {
  // A doormat: the border between mat and floor is a closed loop with no
  // vertex where three regions meet.
  const mat = (x, y, z, axis, sign) => (axis === 1 && sign > 0 && x >= 4 && x < 10 && z >= 6 && z < 9 ? 7 : 0)
  const floor = voxels(16, (x, y) => y < 2, mat)
  // Top: a ring of 8 around a mat of 2. Four sides and the underside: 2 each.
  assert.equal(simplifySolid(floor).triangles, 8 + 2 + 4 * 2 + 2)
  // Vertices are numbered in order of appearance and the walk round the mat's
  // outline starts at its lowest number. List the triangles at the middle of
  // one side of the mat first: the walk now starts mid-side, and must still
  // keep the four corners and nothing else.
  const midSide = [1.5, 0.5, 1.5]
  const touchesMidSide = (t) => [0, 3, 6].some((c) => midSide.every((x, k) => floor.positions[9 * t + c + k] === x))
  assert.equal(simplifySolid(reordered(floor, touchesMidSide)).triangles, 8 + 2 + 4 * 2 + 2)
})

test('a 40 m wall turned to an odd angle, far from the origin, still collapses to 12', () => {
  // Rotation leaves 32-bit rounding noise on every coordinate, so the faces
  // are no longer exactly flat and the edges no longer exactly straight. With
  // this size, angle and position, the plane of the first triangle alone is
  // too poor a guide and the wall face would break into pieces.
  const wall = voxels(160, (x, y, z) => y < 120 && z < 2) // 40 x 30 x 0.5 m, 79 040 triangles
  const [ca, sa, cb, sb] = [Math.cos(1.234), Math.sin(1.234), Math.cos(-0.9), Math.sin(-0.9)]
  for (let i = 0; i < wall.positions.length; i += 3) {
    const [x, y, z] = wall.positions.subarray(i, i + 3)
    const x1 = ca * x + sa * z, z1 = ca * z - sa * x // yaw
    wall.positions[i] = x1 + 50
    wall.positions[i + 1] = cb * y - sb * z1 + 12.5 // pitch
    wall.positions[i + 2] = sb * y + cb * z1 - 50
  }
  const out = simplifyPlanar(wall)
  const after = inspect(out)
  assert.ok(after.closed)
  assert.equal(after.triangles, 12)
  assert.ok(moved(wall, out) <= 0.001)
  close(after.volume, 40 * 30 * 0.5, 1e-5, 'volume')
  close(after.area, 2 * (40 * 30 + 40 * 0.5 + 30 * 0.5), 1e-5, 'area')
})

test('a block that is rough at a tenth of the tolerance still collapses to 12', () => {
  // Every vertex is moved by up to 0.1 mm in each direction; the same vertex
  // gets the same move in every triangle that uses it.
  const block = voxels(48, () => true) // 12 m across
  const next = random(5)
  const moves = new Map()
  for (let i = 0; i < block.positions.length; i += 3) {
    const key = block.positions.subarray(i, i + 3).join(',')
    if (!moves.has(key)) moves.set(key, [next(), next(), next()].map((r) => (r - 0.5) * 0.0002))
    moves.get(key).forEach((d, k) => { block.positions[i + k] += d })
  }
  const out = simplifyPlanar(block)
  const after = inspect(out)
  assert.ok(after.closed)
  assert.equal(after.triangles, 12)
  assert.ok(moved(block, out) <= 0.001)
  close(after.volume, 12 * 12 * 12, 1e-3, 'volume')
})

test('a two-sided panel does not get an edge with four triangles', () => {
  // A square sheet with no thickness: the front is four triangles round a
  // centre vertex, the back is two. Removing the centre leaves a square hole
  // in the front, and one of the two ways to fill it reuses the back's
  // diagonal, which would put four triangles on that edge. Both diagonals are
  // tried, so that the test does not depend on which one is picked first.
  const a = [0, 0, 0], b = [1, 0, 0], c = [1, 1, 0], d = [0, 1, 0], centre = [0.5, 0.5, 0]
  const front = [[centre, a, b, 0], [centre, b, c, 0], [centre, c, d, 0], [centre, d, a, 0]]
  for (const back of [[[a, c, b, 0], [a, d, c, 0]], [[a, d, b, 0], [b, d, c, 0]]]) {
    const after = simplifySolid(toMesh([...front, ...back]))
    assert.equal(after.triangles, 4)
  }

  // The same trap on a border. The front is split into two materials along
  // b-d, with the centre on that border; the back's diagonal is b-d too.
  // Taking the centre out would make b-d the new border, on top of the back's
  // edge, so the centre has to stay and nothing changes.
  const split = [[centre, a, b, 1], [centre, b, c, 2], [centre, c, d, 2], [centre, d, a, 1]]
  const after = simplifySolid(toMesh([...split, [a, d, b, 0], [b, d, c, 0]]))
  assert.equal(after.triangles, 6)
})

test('a new triangle is never thinner than half the tolerance', () => {
  // A flat pentagon, as five triangles round a centre vertex. Corner m sticks
  // out by only 0.1 mm, so the triangle (v0, m, v1) would be a 2 m long
  // sliver. The triangles are listed so that this is the first ear tried.
  const v0 = [0, 0, 0], m = [1, -0.0001, 0], v1 = [2, 0, 0], v2 = [2, 2, 0], v3 = [0, 2, 0], centre = [1, 1, 0]
  const sheet = toMesh([[centre, m, v1, 0], [centre, v1, v2, 0], [centre, v2, v3, 0], [centre, v3, v0, 0], [centre, v0, m, 0]])
  const after = inspect(simplifyPlanar(sheet))
  assert.equal(after.triangles, 3)
  assert.ok(after.thinnest > 0.0005, `thinnest is ${after.thinnest}`)
  close(after.area, inspect(sheet).area, 1e-9, 'area')
})

test('a new triangle faces the way its region does', () => {
  // The same pentagon, but corner m now sticks out by 0.6 mm and is lifted by
  // 0.2 mm. The five triangles round the centre barely notice the lift, so
  // they are one flat region. The ear (v0, m, v1) is thick enough to pass,
  // but it is 0.6 mm wide and climbs 0.2 mm: a facet tilted by 18 degrees.
  const v0 = [0, 0, 0], m = [1, -0.0006, 0.0002], v1 = [2, 0, 0], v2 = [2, 2, 0], v3 = [0, 2, 0], centre = [1, 1, 0]
  const sheet = toMesh([[centre, m, v1, 0], [centre, v1, v2, 0], [centre, v2, v3, 0], [centre, v3, v0, 0], [centre, v0, m, 0]])
  const out = simplifyPlanar(sheet)
  assert.equal(out.materials.length, 3)
  for (let t = 0; t < 3; t++) {
    const [a, b, c] = [0, 3, 6].map((i) => Array.from(out.positions.subarray(9 * t + i, 9 * t + i + 3)))
    const n = cross(sub(b, a), sub(c, a))
    assert.ok(n[2] / Math.hypot(...n) > Math.cos(Math.PI / 180), `triangle ${t} is tilted`)
  }
})

test('a gently curving border is not straightened', () => {
  // A flat strip, 10 m long and 2 m wide, of two materials. The border
  // between them bulges by 5 cm in the middle. Each border vertex is only
  // 0.1 mm off the line through its two neighbours, so a rule that looked at
  // one vertex at a time would remove them all and move the border by 5 cm.
  const n = 40
  const low = (i) => [i / 4, 0, 0], high = (i) => [i / 4, 2, 0]
  const border = (i) => [i / 4, 1 + 0.05 * (1 - (i / 20 - 1) ** 2), 0]
  const triangles = []
  for (let i = 0; i < n; i++) {
    triangles.push([low(i), low(i + 1), border(i + 1), 1], [low(i), border(i + 1), border(i), 1])
    triangles.push([border(i), border(i + 1), high(i + 1), 2], [border(i), high(i + 1), high(i), 2])
  }
  const strip = toMesh(triangles)
  const out = simplifyPlanar(strip)
  assert.ok(out.materials.length < strip.materials.length - 20, 'the straighter stretches lose vertices')
  assert.ok(moved(strip, out) <= 0.001)
})

test('triangles without area or with a broken coordinate pass through untouched', () => {
  // Three points on a line, and a triangle with a NaN in it, next to a cube.
  const cube = voxels(4, () => true)
  const junk = toMesh([[[5, 0, 0], [6, 0, 0], [7, 0, 0], 3], [[5, 1, 0], [NaN, 1, 0], [5, 2, 0], 4]])
  const both = {
    positions: new Float32Array([...cube.positions, ...junk.positions]),
    materials: new Uint8Array([...cube.materials, ...junk.materials]),
  }
  const out = simplifyPlanar(both)
  assert.equal(out.materials.length, 12 + 2)
  assert.deepEqual(sortedTriangles(out).slice(-2), sortedTriangles(junk))
})

test('a bump smaller than the tolerance is flattened, a larger one is kept', () => {
  const bumped = (lift) => {
    const cube = voxels(8, () => true)
    for (let i = 0; i < cube.positions.length; i += 3) {
      const [x, y, z] = cube.positions.subarray(i, i + 3)
      if (x === 1 && y === 2 && z === 1) cube.positions[i + 1] += lift // one vertex in the top face
    }
    return cube
  }
  const out = simplifyPlanar(bumped(0.0002))
  const flat = inspect(out)
  assert.ok(moved(bumped(0.0002), out) <= 0.001)
  assert.ok(flat.closed)
  assert.equal(flat.triangles, 12)
  close(flat.volume, 8, 1e-4, 'volume without the bump')

  // 5 mm: the six triangles round the bump stay, and the top becomes a square
  // with a hexagonal hole (4 + 6 vertices and one hole: 10 triangles).
  const kept = simplifySolid(bumped(0.005))
  assert.equal(kept.triangles, 5 * 2 + 10 + 6)
})

test('tolerances can be widened', () => {
  // A roof ridge 2 cm high across a 4 m top: about 0.6 degrees of slope.
  const ridged = voxels(16, () => true)
  for (let i = 0; i < ridged.positions.length; i += 3) {
    const [x, y] = ridged.positions.subarray(i, i + 2)
    if (y === 4) ridged.positions[i + 1] += 0.02 * (1 - Math.abs(x - 2) / 2)
  }
  // Default: the two slopes stay separate (2 triangles each); the two gable
  // walls gain the ridge vertex (3 triangles each).
  assert.equal(simplifySolid(ridged).triangles, 4 + 2 * 3 + 2 * 2 + 2)
  const out = simplifyPlanar(ridged, { distanceTolerance: 0.1, angleTolerance: 0.05 })
  const loose = inspect(out)
  assert.ok(loose.closed)
  assert.equal(loose.triangles, 12)
  assert.ok(moved(ridged, out) <= 0.1)
})

test('an open sheet keeps its border exactly', () => {
  // Only the top faces of a slab: a flat square with a free edge all round.
  const all = voxels(8, (x, y) => y < 1)
  const keep = []
  for (let t = 0; t < all.materials.length; t++) {
    if ([1, 4, 7].every((c) => all.positions[9 * t + c] === 0.25)) keep.push(t)
  }
  const sheet = {
    positions: new Float32Array(keep.flatMap((t) => Array.from(all.positions.subarray(9 * t, 9 * t + 9)))),
    materials: new Uint8Array(keep.length),
  }
  assert.equal(sheet.materials.length, 8 * 8 * 2)
  const out = simplifyPlanar(sheet)
  // 32 border vertices stay, 49 inner ones go: a 32-gon is 30 triangles.
  assert.equal(out.materials.length, 30)
  close(inspect(out).area, 4, 1e-9, 'area')
  assert.deepEqual(inspect(out).loose, inspect(sheet).loose)
})

test('geometry that is not a proper surface is left valid', () => {
  // Two blocks that touch along one edge only: that edge has four triangles.
  const touching = voxels(8, (x, y, z) => y < 4 && ((x < 4 && z < 4) || (x >= 4 && z >= 4)))
  const before = inspect(touching)
  assert.equal(before.closed, false)
  const after = inspect(simplifyPlanar(touching))
  assert.ok(after.triangles < before.triangles / 10)
  assert.deepEqual(after.loose, before.loose)
  close(after.volume, before.volume, 1e-9, 'volume')
  close(after.area, before.area, 1e-9, 'area')
})

test('an empty mesh and a malformed mesh', () => {
  const empty = simplifyPlanar({ positions: new Float32Array(0), materials: new Uint8Array(0) })
  assert.equal(empty.positions.length, 0)
  assert.equal(empty.materials.length, 0)
  assert.throws(() => simplifyPlanar({ positions: new Float32Array(9), materials: new Uint8Array(2) }))
})
