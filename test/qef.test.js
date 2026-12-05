// Tests for the dual-contouring vertex solver (src/bake/qef.js). Each case
// builds a few planes by hand (a "crossing" is a point on a plane plus that
// plane's unit normal), so the right answer is known from geometry: three
// walls meet in a corner, two in a crease, one constrains nothing sideways.
// The rest checks the promise the mesher relies on: whatever goes in, a finite
// point inside the cell comes out, and it never fits the planes worse than the
// mass point (the surface-nets answer) would.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { solveCellVertex } from '../src/bake/qef.js'

const UNIT_MIN = [0, 0, 0]
const UNIT_MAX = [1, 1, 1]

/** The quantity the solver minimises: summed squared distance from x to every plane. */
function planeError(points, normals, x) {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const [px, py, pz] = points[i]
    const [nx, ny, nz] = normals[i]
    sum += (nx * (x[0] - px) + ny * (x[1] - py) + nz * (x[2] - pz)) ** 2
  }
  return sum
}

function massPoint(points) {
  const sum = [0, 0, 0]
  for (const p of points) for (let k = 0; k < 3; k++) sum[k] += p[k] / points.length
  return sum
}

function assertClose(actual, expected, tolerance = 1e-9) {
  for (let k = 0; k < 3; k++) {
    assert.ok(
      Math.abs(actual[k] - expected[k]) <= tolerance,
      `expected [${expected}] within ${tolerance}, got [${actual}]`
    )
  }
}

function assertInside(point, cellMin, cellMax) {
  for (let k = 0; k < 3; k++) {
    assert.ok(Number.isFinite(point[k]), `coordinate ${k} is not finite: [${point}]`)
    assert.ok(point[k] >= cellMin[k] && point[k] <= cellMax[k], `[${point}] is outside the cell`)
  }
}

function normalize([x, y, z]) {
  const length = Math.hypot(x, y, z)
  return [x / length, y / length, z / length]
}

/** Small seeded generator (mulberry32) so the random cases are the same on every run. */
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('three orthogonal walls meeting inside the cell put the vertex on the corner', () => {
  // A 25 cm cell away from the origin, with the corner off-centre in it. Two
  // crossings per wall, none of them at the corner itself.
  const cellMin = [2, 0, -1]
  const cellMax = [2.25, 0.25, -0.75]
  const corner = [2.1, 0.15, -0.8]
  const points = [
    [2.1, 0, -0.95], [2.1, 0.1, -1],
    [2, 0.15, -0.9], [2.05, 0.15, -1],
    [2, 0.05, -0.8], [2.05, 0, -0.8],
  ]
  const normals = [[1, 0, 0], [1, 0, 0], [0, 1, 0], [0, 1, 0], [0, 0, 1], [0, 0, 1]]
  assertClose(solveCellVertex(points, normals, cellMin, cellMax), corner, 1e-12)
})

test('a corner turned away from the axes is recovered from flat typed arrays', () => {
  // Three mutually perpendicular walls, none aligned with the grid.
  const axes = [normalize([1, 2, 2]), normalize([2, 1, -2]), normalize([2, -2, 1])]
  const corner = [0.4, 0.55, 0.6]
  const points = []
  const normals = []
  for (let wall = 0; wall < 3; wall++) {
    const u = axes[(wall + 1) % 3]
    const v = axes[(wall + 2) % 3]
    for (const [s, t] of [[0.2, 0.1], [-0.1, 0.3]]) {
      points.push(...corner.map((c, k) => c + s * u[k] + t * v[k]))
      normals.push(...axes[wall])
    }
  }
  // Plain flat arrays keep full precision; Float32Array rounds to about 1e-7.
  assertClose(solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX), corner, 1e-12)
  const vertex = solveCellVertex(new Float32Array(points), new Float32Array(normals), UNIT_MIN, UNIT_MAX)
  assertClose(vertex, corner, 1e-6)
})

test('two walls give the point of their crease nearest the mass point', () => {
  // Walls x = 0.4 and y = 0.5 meet in a crease parallel to z. Nothing says
  // where along the crease the vertex belongs, so it keeps the mass point's z.
  const points = [[0.4, 0.1, 0.2], [0.4, 0.3, 0.9], [0.1, 0.5, 0.3], [0.2, 0.5, 0.6], [0.3, 0.5, 1]]
  const normals = [[1, 0, 0], [1, 0, 0], [0, 1, 0], [0, 1, 0], [0, 1, 0]]
  const mass = massPoint(points)
  assertClose(solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX), [0.4, 0.5, mass[2]], 1e-12)
})

test('a slanted crease between walls that are not perpendicular works the same way', () => {
  // A roof ridge: two slopes 60 degrees apart, the ridge running along
  // `ridge` through `onRidge`. Crossings sit at different places down each slope.
  const ridge = normalize([1, 0.5, 2])
  const across = normalize([2, 0, -1]) // perpendicular to the ridge
  const up = [
    ridge[1] * across[2] - ridge[2] * across[1],
    ridge[2] * across[0] - ridge[0] * across[2],
    ridge[0] * across[1] - ridge[1] * across[0],
  ]
  const onRidge = [0.5, 0.6, 0.5]
  const points = []
  const normals = []
  for (const side of [1, -1]) {
    const tilt = (side * 30 * Math.PI) / 180
    const normal = up.map((u, k) => Math.cos(tilt) * u + Math.sin(tilt) * across[k])
    const downSlope = up.map((u, k) => -Math.sin(tilt) * u + Math.cos(tilt) * across[k])
    for (const [along, down] of [[-0.2, 0.1], [0.15, 0.25], [0.05 * side, 0.3]]) {
      points.push(onRidge.map((c, k) => c + along * ridge[k] + side * down * downSlope[k]))
      normals.push(normal)
    }
  }
  const mass = massPoint(points)
  const vertex = solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX)

  // On both slopes, so on the ridge ...
  assert.ok(planeError(points, normals, vertex) < 1e-20)
  // ... at the point of the ridge nearest the mass point.
  const along = mass.reduce((sum, m, k) => sum + (m - onRidge[k]) * ridge[k], 0)
  assertClose(vertex, onRidge.map((c, k) => c + along * ridge[k]), 1e-12)
})

test('one flat wall gives the mass point, which lies on the wall', () => {
  const normal = normalize([1, 2, 2])
  // Points with x + 2y + 2z = 2.5.
  const points = [[0.5, 0.5, 0.5], [0.1, 0.9, 0.3], [0.9, 0.2, 0.6], [0.3, 0.1, 1]]
  const normals = points.map(() => normal)
  const vertex = solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX)
  assertClose(vertex, massPoint(points), 1e-12)
  assert.ok(planeError(points, normals, vertex) < 1e-20)
})

test('nearly parallel walls do not explode', () => {
  // Two walls half a degree apart. Their planes do intersect, in a line 46
  // cells to the right, and a plain 3x3 inverse would put the vertex there.
  // The solver has to see one wall.
  const tilt = (0.25 * Math.PI) / 180
  const points = []
  const normals = []
  for (const side of [1, -1]) {
    for (const x of [0.1, 0.9]) {
      for (const z of [0.2, 0.8]) {
        points.push([x, 0.5 + side * (46 - x) * Math.tan(tilt), z])
        normals.push([side * Math.sin(tilt), Math.cos(tilt), 0])
      }
    }
  }
  const vertex = solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX)
  assertInside(vertex, UNIT_MIN, UNIT_MAX)
  assertClose(vertex, massPoint(points), 1e-3)
})

test('a corner just outside the cell is clamped onto the nearest cell face', () => {
  // A right-angled ridge parallel to z at x = 1.2, y = 0.5: one fifth of a
  // cell beyond the +x face. The face point nearest the ridge still fits the
  // two slopes better than the mass point does, so it wins.
  const s = Math.SQRT1_2
  const points = [[0.8, 0.1, 0.2], [1, 0.3, 0.6], [0.8, 0.9, 0.4], [1, 0.7, 0.8]]
  const normals = [[s, -s, 0], [s, -s, 0], [s, s, 0], [s, s, 0]]
  const mass = massPoint(points)
  const vertex = solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX)
  assertClose(vertex, [1, 0.5, mass[2]], 1e-12)
  assert.ok(planeError(points, normals, vertex) < planeError(points, normals, mass))
})

test('when clamping fits worse than the mass point, the mass point is returned', () => {
  // Two walls 14 degrees apart run diagonally through the cell and meet at
  // (2.8, 2.5), far outside. Clamping that point lands on the cell corner
  // (1, 1), which is off both walls by more than the mass point is.
  const crease = [2.8, 2.5]
  const points = []
  const normals = []
  for (const [side, distances] of [[1, [3, 3.1]], [-1, [2.5, 3]]]) {
    const angle = ((45 + side * 7) * Math.PI) / 180
    for (const distance of distances) {
      for (const z of [0.25, 0.75]) {
        points.push([crease[0] - distance * Math.cos(angle), crease[1] - distance * Math.sin(angle), z])
        normals.push([-Math.sin(angle), Math.cos(angle), 0])
      }
    }
  }
  for (const p of points) assertInside(p, UNIT_MIN, UNIT_MAX) // the scenario itself is sane
  const mass = massPoint(points)
  assert.ok(planeError(points, normals, [1, 1, mass[2]]) > planeError(points, normals, mass))
  assertClose(solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX), mass, 1e-12)
})

test('noisy normals keep the vertex inside the cell and never fit worse than the mass point', () => {
  const random = seededRandom(20261205)
  const cellMin = [-3, 1.5, 7]
  const cellMax = [-2.75, 1.75, 7.25]
  for (let trial = 0; trial < 3000; trial++) {
    const count = 1 + Math.floor(random() * 12)
    const points = []
    const normals = []
    for (let i = 0; i < count; i++) {
      points.push(cellMin.map((low) => low + 0.25 * random()))
      // A third of the trials each: a wall with jittered normals, a crease
      // with jittered normals, and normals pointing anywhere at all.
      const noise = [random() - 0.5, random() - 0.5, random() - 0.5]
      const base = [[0, 1, 0], i % 2 ? [1, 0, 0] : [0, 1, 0], [0, 0, 0]][trial % 3]
      normals.push(normalize(base.map((b, k) => b + (trial % 3 === 2 ? 2 : 0.2) * noise[k])))
    }
    const vertex = solveCellVertex(points, normals, cellMin, cellMax)
    assertInside(vertex, cellMin, cellMax)
    const excess = planeError(points, normals, vertex) - planeError(points, normals, massPoint(points))
    assert.ok(excess <= 1e-12, `trial ${trial}: worse than the mass point by ${excess}`)
  }
})

test('degenerate input still returns a finite point inside the cell', () => {
  // One crossing: nothing to average, nothing to intersect.
  assertClose(solveCellVertex([[0.25, 1, 0.5]], [[0, 1, 0]], UNIT_MIN, UNIT_MAX), [0.25, 1, 0.5], 1e-12)

  // Zero normals (a gradient that vanished) carry no information: mass point.
  const points = [[0.2, 0, 0.4], [0.6, 1, 0.8]]
  assertClose(solveCellVertex(points, [[0, 0, 0], [0, 0, 0]], UNIT_MIN, UNIT_MAX), [0.4, 0.5, 0.6], 1e-12)

  // Normals that are not numbers (0 / 0 while normalising): mass point as well.
  assertClose(solveCellVertex(points, [[NaN, NaN, NaN], [0, 1, 0]], UNIT_MIN, UNIT_MAX), [0.4, 0.5, 0.6], 1e-12)

  // No crossings at all, as arrays or as an empty typed array: the cell centre.
  assert.deepEqual(solveCellVertex([], [], UNIT_MIN, UNIT_MAX), [0.5, 0.5, 0.5])
  assert.deepEqual(solveCellVertex(new Float32Array(0), new Float32Array(0), [2, 2, 2], [4, 4, 4]), [3, 3, 3])

  // Crossings that are not in the cell, or not numbers: still inside.
  assertInside(solveCellVertex([[5, 5, 5], [7, -3, 0.5]], [[1, 0, 0], [0, 1, 0]], UNIT_MIN, UNIT_MAX), UNIT_MIN, UNIT_MAX)
  assertInside(solveCellVertex([[NaN, 0.5, 0.5]], [[1, 0, 0]], UNIT_MIN, UNIT_MAX), UNIT_MIN, UNIT_MAX)

  // Infinite crossings or normals (a division by zero upstream): still inside.
  assertInside(solveCellVertex([[Infinity, 0.5, 0.5], [0.2, 0.5, 0.5]], [[1, 0, 0], [0, 1, 0]], UNIT_MIN, UNIT_MAX), UNIT_MIN, UNIT_MAX)
  assertInside(solveCellVertex([[Infinity, 0, 0], [-Infinity, 0, 0]], [[1, 0, 0], [1, 0, 0]], UNIT_MIN, UNIT_MAX), UNIT_MIN, UNIT_MAX)
  assertClose(solveCellVertex(points, [[Infinity, 0, 0], [0, -Infinity, 0]], UNIT_MIN, UNIT_MAX), [0.4, 0.5, 0.6], 1e-12)
})

test('a wall whose normals are a few degrees off is still treated as a wall', () => {
  // Sampled normals are never exact. Four crossings of the wall y = 0.5, each
  // normal leaning 3 degrees a different way, describe four planes that do
  // meet in a point, but nowhere meaningful. The solver must not chase it:
  // the vertex stays within a few percent of a cell of the mass point.
  // (Three degrees is well under the 11 or so that RANK_TOLERANCE calls
  // flat. Lower that constant below about 0.004 and this is the test that
  // objects, with the vertex sliding a fifth of a cell along the wall.)
  const lean = Math.tan((3 * Math.PI) / 180)
  const points = [[0, 0.5, 0], [1, 0.5, 0], [0, 0.5, 1], [1, 0.5, 1]]
  const normals = [[lean, 1, 0], [0, 1, lean], [-lean, 1, lean], [lean, 1, -lean]].map(normalize)
  assertClose(solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX), [0.5, 0.5, 0.5], 0.03)
})

test('the length and the sign of the normals do not matter, only their direction', () => {
  // Gradients that were never normalised, or that point into the solid, are
  // the same planes. (This holds because the rank cutoff is relative.)
  const points = [[0.4, 0.1, 0.2], [0.4, 0.3, 0.9], [0.1, 0.5, 0.3], [0.2, 0.5, 0.6], [0.3, 0.2, 0.7]]
  const normals = [[1, 0, 0], [1, 0, 0], [0, 1, 0], [0, 1, 0], [0, 0, 1]]
  const corner = [0.4, 0.5, 0.7]
  for (const scale of [-1, 1e-3, 1e3]) {
    const scaled = normals.map((n) => n.map((c) => c * scale))
    assertClose(solveCellVertex(points, scaled, UNIT_MIN, UNIT_MAX), corner, 1e-12)
  }
})

test('a corner exactly on the cell boundary is kept', () => {
  // Buildings placed on the grid put their corners on cell corners and faces.
  const normals = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
  // Every crossing is the corner itself, at the cell's maximum corner.
  assert.deepEqual(solveCellVertex([[1, 1, 1], [1, 1, 1], [1, 1, 1]], normals, UNIT_MIN, UNIT_MAX), [1, 1, 1])
  // A corner in the middle of the -x face, seen from crossings elsewhere.
  const points = [[0, 0.2, 0.9], [0.3, 0.5, 0.1], [0.7, 0.2, 0.5]]
  assertClose(solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX), [0, 0.5, 0.5], 1e-12)
})

test('many crossings are as good as a few', () => {
  // Far more than the twelve a cell can have, to show nothing accumulates.
  const corner = [0.4, 0.5, 0.7]
  const random = seededRandom(7)
  const points = new Float64Array(3 * 30000)
  const normals = new Float64Array(3 * 30000)
  for (let i = 0; i < 30000; i++) {
    const wall = i % 3
    for (let k = 0; k < 3; k++) points[3 * i + k] = k === wall ? corner[k] : random()
    normals[3 * i + wall] = 1
  }
  assertClose(solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX), corner, 1e-9)
})

/**
 * What a mesher will do: walk a grid of 25 cm cells over a signed distance
 * function, find where the surface crosses each cell's edges (bisection),
 * take the normal there (central differences) and ask the solver for the
 * cell's vertex. Returns how far the worst vertex is from the surface, for
 * the solver and for the mass point, and the number of surface cells.
 */
function sampleShape(distance) {
  const size = 0.25
  const cellsPerAxis = 12
  const origin = (-cellsPerAxis * size) / 2
  const result = { cells: 0, worstVertex: 0, worstMass: 0 }
  for (let cell = 0; cell < cellsPerAxis ** 3; cell++) {
    const index = [cell % cellsPerAxis, Math.floor(cell / cellsPerAxis) % cellsPerAxis, Math.floor(cell / cellsPerAxis ** 2)]
    const cellMin = index.map((i) => origin + i * size)
    const cellMax = cellMin.map((low) => low + size)
    const corners = []
    for (let c = 0; c < 8; c++) corners.push(cellMin.map((low, k) => low + ((c >> k) & 1) * size))
    const points = []
    const normals = []
    for (let a = 0; a < 8; a++) {
      for (const b of [a | 1, a | 2, a | 4]) {
        if (b === a || distance(corners[a]) < 0 === distance(corners[b]) < 0) continue
        let inside = distance(corners[a]) < 0 ? corners[a] : corners[b]
        let outside = inside === corners[a] ? corners[b] : corners[a]
        for (let step = 0; step < 40; step++) {
          const middle = inside.map((c, k) => (c + outside[k]) / 2)
          if (distance(middle) < 0) inside = middle
          else outside = middle
        }
        points.push(inside)
        normals.push(normalize(inside.map((_, k) => {
          const ahead = inside.slice()
          const behind = inside.slice()
          ahead[k] += 1e-4
          behind[k] -= 1e-4
          return distance(ahead) - distance(behind)
        })))
      }
    }
    if (points.length === 0) continue
    const vertex = solveCellVertex(points, normals, cellMin, cellMax)
    assertInside(vertex, cellMin, cellMax)
    result.cells++
    result.worstVertex = Math.max(result.worstVertex, Math.abs(distance(vertex)))
    result.worstMass = Math.max(result.worstMass, Math.abs(distance(massPoint(points))))
  }
  return result
}

test('on a sampled box every vertex lies on the surface: faces, edges and corners', () => {
  // A box that is not aligned with the grid lines (but is with the axes).
  const centre = [0.07, 0.03, 0.11]
  const half = [1.03, 0.61, 0.77]
  const box = (p) => {
    const q = p.map((c, k) => Math.abs(c - centre[k]) - half[k])
    return Math.hypot(...q.map((c) => Math.max(c, 0))) + Math.min(Math.max(...q), 0)
  }
  const { cells, worstVertex, worstMass } = sampleShape(box)
  assert.ok(cells > 200)
  assert.ok(worstVertex < 1e-9, `worst vertex is ${worstVertex} m off the box`)
  assert.ok(worstMass > 0.05) // the mass point bevels the corners by centimetres
})

test('on a sampled sphere no vertex spikes away from the surface', () => {
  // Tangent planes of a convex surface meet slightly outside it, so the
  // solver's vertex floats where the mass point sinks. Both stay within a
  // tenth of a 25 cm cell of a 1 m sphere, and the solver is not much worse.
  const sphere = (p) => Math.hypot(p[0] - 0.03, p[1] - 0.07, p[2] - 0.02) - 1
  const { cells, worstVertex, worstMass } = sampleShape(sphere)
  assert.ok(cells > 200)
  assert.ok(worstVertex < 0.025, `worst vertex is ${worstVertex} m off the sphere`)
  assert.ok(worstVertex < 1.25 * worstMass, `${worstVertex} against the mass point's ${worstMass}`)
})

test('triples may be typed arrays, and the two arguments may differ in layout', () => {
  // A mesher that keeps one small Float32Array or Float64Array per crossing
  // must get the same corner as one that passes plain triples, not a silent
  // fallback to the cell centre.
  const corner = [0.4, 0.5, 0.7]
  const points = [[0.4, 0.1, 0.2], [0.4, 0.3, 0.9], [0.1, 0.5, 0.3], [0.2, 0.5, 0.6], [0.3, 0.2, 0.7]]
  const normals = [[1, 0, 0], [1, 0, 0], [0, 1, 0], [0, 1, 0], [0, 0, 1]]
  const typed = (triples, Type) => triples.map((triple) => new Type(triple))
  assertClose(solveCellVertex(typed(points, Float64Array), typed(normals, Float64Array), UNIT_MIN, UNIT_MAX), corner, 1e-12)
  assertClose(solveCellVertex(typed(points, Float32Array), typed(normals, Float32Array), UNIT_MIN, UNIT_MAX), corner, 1e-6)
  assertClose(solveCellVertex(typed(points, Float64Array), normals.flat(), UNIT_MIN, UNIT_MAX), corner, 1e-12)
  assertClose(solveCellVertex(new Float64Array(points.flat()), normals, UNIT_MIN, UNIT_MAX), corner, 1e-12)
})

test('the result depends only on the arguments, not on earlier calls', () => {
  // The solver keeps scratch matrices between calls; they must not leak.
  const points = [[0.3, 0.1, 0.2], [0.3, 0.9, 0.5], [0.2, 0.6, 0.1], [0.5, 0.5, 0.7]]
  const normals = [[1, 0, 0], [1, 0, 0], [0, 1, 0], normalize([0.1, 0.2, 1])]
  const first = solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX)
  solveCellVertex([[0.9, 0.9, 0.9]], [normalize([1, -2, 3])], UNIT_MIN, UNIT_MAX)
  assert.deepEqual(solveCellVertex(points, normals, UNIT_MIN, UNIT_MAX), first)
})
