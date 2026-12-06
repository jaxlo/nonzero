// Tests for the thin-geometry primitives (src/bake/thin.js, design.md A3).
//
// These primitives emit triangles by hand instead of going through the SDF
// mesher, so nothing guarantees a valid surface except these checks. Three
// measurements do most of the work, and all three read only the shared mesh
// contract ({ positions, materials }), never the order a primitive happens to
// emit its triangles in:
//
//   signedVolume    sum of the tetrahedra each triangle makes with the origin.
//                   Positive only if a closed surface is wound outward, and
//                   equal to the solid's volume, which catches twists and
//                   pinches as well: a mitred tube's volume is exactly its
//                   cross-section area times its path length.
//   unmatchedEdges  every edge a->b of a closed, consistently wound surface
//                   is cancelled by an edge b->a. The count left over is the
//                   number of boundary or wrongly wound edges.
//   bounds          the axis-aligned box of all vertices.
//
// Positions are Float32, so comparisons use tolerances a little above float
// precision at these sizes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tube, cablePath, panel, railing, grating, loft, mergeMeshes, transformMesh } from '../src/bake/thin.js'
import { materialIndex } from '../src/bake/palette.js'

// ---------------------------------------------------------------------------
// measurements

const triangleCount = (mesh) => mesh.positions.length / 9

function vertices(mesh) {
  const list = []
  for (let i = 0; i < mesh.positions.length; i += 3) {
    list.push([mesh.positions[i], mesh.positions[i + 1], mesh.positions[i + 2]])
  }
  return list
}

function signedVolume(mesh) {
  const p = mesh.positions
  let six = 0
  for (let i = 0; i < p.length; i += 9) {
    six += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7])
      - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6])
      + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])
  }
  return six / 6
}

function unmatchedEdges(mesh) {
  const v = vertices(mesh).map((p) => p.join(','))
  const balance = new Map()
  for (let t = 0; t < v.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = v[t + e]
      const b = v[t + (e + 1) % 3]
      const key = a < b ? `${a}|${b}` : `${b}|${a}`
      balance.set(key, (balance.get(key) ?? 0) + (a < b ? 1 : -1))
    }
  }
  return [...balance.values()].filter((n) => n !== 0).length
}

function bounds(mesh) {
  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (const p of vertices(mesh)) {
    for (let a = 0; a < 3; a++) {
      min[a] = Math.min(min[a], p[a])
      max[a] = Math.max(max[a], p[a])
    }
  }
  return { min, max }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const len = (a) => Math.hypot(a[0], a[1], a[2])

// Distance from p to the segment a-b, or to the whole line through it.
function distanceTo(p, a, b, { infinite = false } = {}) {
  const ab = sub(b, a)
  let s = dot(sub(p, a), ab) / dot(ab, ab)
  if (!infinite) s = Math.min(1, Math.max(0, s))
  return len(sub(p, [a[0] + ab[0] * s, a[1] + ab[1] * s, a[2] + ab[2] * s]))
}

const pathLength = (path) => path.slice(1).reduce((sum, p, i) => sum + len(sub(p, path[i])), 0)

// Area of a regular polygon with `sides` corners at `radius`.
const polygonArea = (sides, radius) => sides / 2 * radius * radius * Math.sin(2 * Math.PI / sides)

function assertClose(actual, expected, tolerance, label) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: expected ${expected} +/- ${tolerance}, got ${actual}`)
}

function assertBounds(mesh, min, max, tolerance, label) {
  const b = bounds(mesh)
  for (let a = 0; a < 3; a++) {
    assertClose(b.min[a], min[a], tolerance, `${label} min[${a}]`)
    assertClose(b.max[a], max[a], tolerance, `${label} max[${a}]`)
  }
}

function assertSolid(mesh, label) {
  assert.equal(mesh.positions.length % 9, 0, `${label}: 9 floats per triangle`)
  assert.equal(mesh.materials.length, triangleCount(mesh), `${label}: one material per triangle`)
  assert.ok(mesh.positions instanceof Float32Array && mesh.materials instanceof Uint8Array, `${label}: typed arrays`)
  assert.equal(unmatchedEdges(mesh), 0, `${label}: closed`)
  assert.ok(signedVolume(mesh) > 0, `${label}: wound outward (signed volume ${signedVolume(mesh)})`)
}

// A path that bends in three different planes, every bend under the 120
// degree mitre limit. A sweep that twists shows up here and nowhere simpler.
const WINDING_PATH = [[0, 0, 0], [2, 0, 0], [2, 1.5, 0], [2, 1.5, 2], [0.5, 2.5, 3], [0.5, 2.5, 5]]

// ---------------------------------------------------------------------------
// tube

test('a straight tube is a closed prism with the expected count, volume and bounds', () => {
  const mesh = tube([[0, 1, 0], [3, 1, 0]], 0.1, { sides: 6, material: 7 })
  assertSolid(mesh, 'tube')
  assert.equal(triangleCount(mesh), 2 * 6 + 2 * (6 - 2))
  assert.ok(mesh.materials.every((m) => m === 7))
  assertClose(signedVolume(mesh), polygonArea(6, 0.1) * 3, 1e-6, 'volume')
  // Six sides with a flat on top: corners reach radius sideways (Z), and only
  // radius * cos(30 degrees) up and down.
  const flat = 0.1 * Math.cos(Math.PI / 6)
  assertBounds(mesh, [0, 1 - flat, -0.1], [3, 1 + flat, 0.1], 1e-6, 'tube')
})

test('tube defaults stay cheap: 6 sides, closed ends', () => {
  const mesh = tube(cablePath([0, 5, 0], [10, 5, 0], 1), 0.02)
  assert.equal(triangleCount(mesh), 6 * (2 * 6) + 2 * (6 - 2)) // 6 segments: 80 triangles
  assertSolid(mesh, 'default cable')
  assert.equal(triangleCount(tube(cablePath([0, 5, 0], [10, 5, 0], 1), 0.02, { sides: 4 })), 52)
})

test('closedEnds: false leaves exactly the two end rings open', () => {
  const mesh = tube([[0, 0, 0], [0, 2, 0], [1, 3, 0]], 0.05, { sides: 5, closedEnds: false })
  assert.equal(triangleCount(mesh), 2 * (2 * 5))
  assert.equal(unmatchedEdges(mesh), 2 * 5)
})

test('a square tube on a level path has flat top and bottom faces', () => {
  const half = 0.1 * Math.SQRT1_2
  assertBounds(tube([[0, 0, 0], [0, 0, 4]], 0.1, { sides: 4 }), [-half, -half, 0], [half, half, 4], 1e-6, 'along Z')
  assertBounds(tube([[0, 0, 0], [4, 0, 0]], 0.1, { sides: 4 }), [0, -half, -half], [4, half, half], 1e-6, 'along X')
  assertBounds(tube([[0, 0, 0], [0, 4, 0]], 0.1, { sides: 4 }), [-half, 0, -half], [half, 4, half], 1e-6, 'vertical')
})

test('a sharp 90 degree bend keeps the tube radius', () => {
  const radius = 0.1
  for (const path of [
    [[0, 0, 0], [2, 0, 0], [2, 0, 2]], // level corner
    [[0, 0, 0], [2, 0, 0], [2, 2, 0]], // corner turning upward
    [[0, 0, 0], [0, 2, 0], [0, 2, 2]], // vertical start
  ]) {
    const mesh = tube(path, radius, { sides: 6 })
    assertSolid(mesh, 'bent tube')
    // Every vertex sits on the surface of one of the two straight pipes, so
    // its distance to that pipe's centre line is the radius. The required
    // tolerance is 30 percent; a mitred corner is exact, so hold it to that.
    let worst = 0
    for (const p of vertices(mesh)) {
      const d = Math.min(
        Math.abs(distanceTo(p, path[0], path[1], { infinite: true }) - radius),
        Math.abs(distanceTo(p, path[1], path[2], { infinite: true }) - radius),
      )
      worst = Math.max(worst, d)
    }
    assert.ok(worst / radius < 1e-4, `radius error ${(100 * worst / radius).toFixed(4)} percent`)
    // And nothing pokes out further than the mitre's corner: radius * sqrt(2)
    // from the path.
    for (const p of vertices(mesh)) {
      const d = Math.min(distanceTo(p, path[0], path[1]), distanceTo(p, path[1], path[2]))
      assert.ok(d < radius * Math.SQRT2 + 1e-5, `vertex ${d} m from the path`)
    }
  }
})

test('a tube through bends in several planes neither twists nor pinches', () => {
  // A mitred prism's volume is cross-section area times path length exactly.
  // Any twist between rings, or a ring too small for its corner, loses volume.
  for (const sides of [3, 4, 6, 8]) {
    const mesh = tube(WINDING_PATH, 0.15, { sides })
    assertSolid(mesh, `winding tube, ${sides} sides`)
    const expected = polygonArea(sides, 0.15) * pathLength(WINDING_PATH)
    assertClose(signedVolume(mesh), expected, expected * 1e-4, `volume with ${sides} sides`)
  }
})

test('a sagging cable is closed, wound outward and hangs where it should', () => {
  const path = cablePath([0, 6, 0], [12, 6, 4], 1.5, 8)
  const mesh = tube(path, 0.03, { sides: 4 })
  assertSolid(mesh, 'cable')
  const expected = polygonArea(4, 0.03) * pathLength(path)
  assertClose(signedVolume(mesh), expected, expected * 1e-3, 'cable volume')
  // The underside of the square tube at the middle of the span: the ends'
  // height, less the sag, less half the tube's face width.
  assertClose(bounds(mesh).min[1], 6 - 1.5 - 0.03 * Math.SQRT1_2, 1e-3, 'lowest point')
  assertClose(bounds(mesh).max[1], 6 + 0.03 * Math.SQRT1_2, 5e-3, 'highest point')
})

test('hairpins and reversals stay finite, closed and near the path', () => {
  const radius = 0.1
  for (const path of [
    [[0, 0, 0], [2, 0, 0], [0, 0.3, 0]], // about 171 degrees
    [[0, 0, 0], [2, 0, 0], [0, 0, 0]], // exact reversal
    [[0, 0, 0], [0, 2, 0], [0, 0, 0], [0, 2, 0]], // vertical, reversing twice
  ]) {
    const mesh = tube(path, radius)
    assert.equal(unmatchedEdges(mesh), 0)
    assert.ok(signedVolume(mesh) > 0, 'wound outward')
    for (const p of vertices(mesh)) {
      let d = Infinity
      for (let i = 0; i + 1 < path.length; i++) d = Math.min(d, distanceTo(p, path[i], path[i + 1]))
      assert.ok(d <= 2 * radius + 1e-5, `vertex ${d} m from the path`) // the reach of the sharpest mitre
    }
  }
})

test('repeated path points are ignored', () => {
  const clean = tube([[0, 0, 0], [1, 0, 0], [1, 1, 0]], 0.1)
  const stuttering = tube([[0, 0, 0], [0, 0, 0], [1, 0, 0], [1, 0, 0], [1, 1, 0], [1, 1, 0]], 0.1)
  assert.deepEqual(stuttering, clean)
})

test('tube rejects input it cannot sweep', () => {
  assert.throws(() => tube([[0, 0, 0]], 0.1), RangeError)
  assert.throws(() => tube([[1, 2, 3], [1, 2, 3]], 0.1), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, 0, 0]], 0), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, 0, 0]], -1), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, 0, 0]], NaN), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, 0, 0]], 0.1, { sides: 2 }), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, 0, 0]], 0.1, { sides: 4.5 }), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, NaN, 0]], 0.1), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, NaN, 0], [2, 0, 0], [3, 0, 0]], 0.1), /non-finite/)
  assert.throws(() => tube([[0, 0, 0], [1, 0, 0]], 0.1, { material: 256 }), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, 0, 0]], 0.1, { material: -1 }), RangeError)
  assert.throws(() => tube([[0, 0, 0], [1, 0, 0]], 0.1, { material: 1.5 }), RangeError)
})

test('a material may be given by its palette name, and an unknown name stops the bake', () => {
  const path = [[0, 0, 0], [1, 0, 0]]
  const index = materialIndex('neon.magenta')
  assert.ok(index > 0, 'not the default material, or the test would prove nothing')
  for (const mesh of [
    tube(path, 0.1, { material: 'neon.magenta' }),
    panel(SIGN, { material: 'neon.magenta' }),
    railing(path, { material: 'neon.magenta' }),
    grating(2, 2, { material: 'neon.magenta' }),
  ]) {
    assert.ok(mesh.materials.length > 0 && mesh.materials.every((m) => m === index))
  }
  assert.throws(() => tube(path, 0.1, { material: 'unobtainium' }), /unknown material "unobtainium"/)
})

test('cablePath runs from end to end and sags by the given amount at the middle', () => {
  const path = cablePath([0, 5, 0], [8, 5, 6], 2, 4)
  assert.equal(path.length, 5)
  assert.deepEqual(path[0], [0, 5, 0])
  assert.deepEqual(path[4], [8, 5, 6])
  assert.deepEqual(path[2], [4, 3, 3])
  assert.ok(path[1][1] < 5 && path[1][1] > 3)
  assert.equal(cablePath([0, 0, 0], [1, 0, 0], 0.2).length, 7) // 6 segments by default
  assert.throws(() => cablePath([0, 0, 0], [1, 0, 0], 0.2, 0), RangeError)
})

// ---------------------------------------------------------------------------
// panel

// A 2 m x 1 m sign in the XY plane, corners counter-clockwise seen from +Z.
const SIGN = [[0, 0, 0], [2, 0, 0], [2, 1, 0], [0, 1, 0]]

// Sum of the triangles' area vectors: points along the side the mesh faces.
function facing(mesh) {
  const v = vertices(mesh)
  const sum = [0, 0, 0]
  for (let t = 0; t < v.length; t += 3) {
    const e1 = sub(v[t + 1], v[t])
    const e2 = sub(v[t + 2], v[t])
    sum[0] += (e1[1] * e2[2] - e1[2] * e2[1]) / 2
    sum[1] += (e1[2] * e2[0] - e1[0] * e2[2]) / 2
    sum[2] += (e1[0] * e2[1] - e1[1] * e2[0]) / 2
  }
  return sum
}

test('a single-sided panel is two triangles facing the side its corners run counter-clockwise from', () => {
  const mesh = panel(SIGN, { doubleSided: false, material: 3 })
  assert.equal(triangleCount(mesh), 2)
  assert.deepEqual([...mesh.materials], [3, 3])
  assert.deepEqual(facing(mesh), [0, 0, 2]) // 2 square metres, toward +Z
  assertBounds(mesh, [0, 0, 0], [2, 1, 0], 0, 'panel')
})

test('a panel is double-sided by default: four triangles, both faces, no open edge', () => {
  const mesh = panel(SIGN)
  assert.equal(triangleCount(mesh), 4)
  assert.deepEqual(facing(mesh), [0, 0, 0]) // the two faces cancel
  assert.equal(unmatchedEdges(mesh), 0)
})

test('a thick panel is a closed box around the quad, whichever way the corners run', () => {
  for (const corners of [SIGN, [...SIGN].reverse()]) {
    const mesh = panel(corners, { thickness: 0.1 })
    assert.equal(triangleCount(mesh), 12)
    assertSolid(mesh, 'thick panel')
    assertClose(signedVolume(mesh), 2 * 1 * 0.1, 1e-6, 'volume')
    assertBounds(mesh, [0, 0, -0.05], [2, 1, 0.05], 1e-6, 'thick panel')
  }
})

test('a sloped awning keeps its thickness measured across the sheet', () => {
  // 3 m wide, running 2 m out and 1 m down.
  const awning = [[0, 4, 0], [3, 4, 0], [3, 3, 2], [0, 3, 2]]
  const mesh = panel(awning, { thickness: 0.04 })
  assertSolid(mesh, 'awning')
  assertClose(signedVolume(mesh), 3 * Math.hypot(1, 2) * 0.04, 1e-5, 'volume')
})

test('panel rejects bad input', () => {
  assert.throws(() => panel(SIGN.slice(0, 3)), RangeError)
  assert.throws(() => panel(SIGN, { thickness: -0.1 }), RangeError)
  assert.throws(() => panel(SIGN, { material: 300 }), RangeError)
  assert.throws(() => panel([[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]], { thickness: 0.1 }), RangeError) // no area
  assert.throws(() => panel([[0, 0, 0], [1, 0, 0], [1, NaN, 0], [0, 1, 0]]), RangeError)
})

// ---------------------------------------------------------------------------
// railing and grating

test('a railing has posts at every corner and within the spacing, and rails up to its height', () => {
  // An L: 6 m then 3 m. At 2 m spacing: posts at 0, 2, 4, 6 along the first
  // leg, then 1.5 and 3 along the second. Six posts.
  const path = [[0, 6, 0], [6, 6, 0], [6, 6, 3]]
  const mesh = railing(path, { material: 9 })
  assertSolid(mesh, 'railing')
  const posts = 6
  const rails = 2
  const tubeTriangles = (segments) => segments * 2 * 4 + 2 * (4 - 2)
  assert.equal(triangleCount(mesh), posts * tubeTriangles(1) + rails * tubeTriangles(2))
  assert.ok(mesh.materials.every((m) => m === 9))

  // Feet on the path's level; posts stand a rail radius above the top rail's
  // centre (1.1 m up); posts are 1.5 x 0.03 m in radius, square, axis-aligned.
  const postHalf = 0.045 * Math.SQRT1_2
  assertBounds(mesh, [-postHalf, 6, -postHalf], [6 + postHalf, 6 + 1.1 + 0.03, 3 + postHalf], 1e-5, 'railing')

  const more = railing(path, { spacing: 1 })
  assert.equal(triangleCount(more) - triangleCount(mesh), (10 - 6) * tubeTriangles(1))
  const oneRail = railing(path, { rails: 1 })
  assert.equal(triangleCount(mesh) - triangleCount(oneRail), tubeTriangles(2))

  // No gap may exceed the spacing: 4.4 m at 2 m needs three gaps (four
  // posts), where rounding to the nearest count would give two.
  const odd = railing([[0, 0, 0], [4.4, 0, 0]], { rails: 1 })
  assert.equal(triangleCount(odd), 4 * tubeTriangles(1) + tubeTriangles(1))
})

test('a railing around a closed loop does not double the post where the loop closes', () => {
  const loop = [[0, 0, 0], [2, 0, 0], [2, 0, 2], [0, 0, 2], [0, 0, 0]]
  const mesh = railing(loop, { rails: 1, spacing: 2 })
  assertSolid(mesh, 'loop railing')
  assert.equal(triangleCount(mesh), 4 * 12 + (4 * 8 + 4)) // four posts, one four-segment rail
})

test('a railing on a ramp slopes its rails and keeps its posts vertical', () => {
  const mesh = railing([[0, 0, 0], [8, 4, 0]], { height: 1 })
  assertSolid(mesh, 'ramp railing')
  const b = bounds(mesh)
  assertClose(b.min[1], 0, 1e-6, 'lowest foot')
  assertClose(b.max[1], 4 + 1 + 0.03, 1e-5, 'top of the highest post')
  // The rails run the sloped length (8.94 m), not the level 8 m: two rails
  // of radius 0.03 plus six posts (five gaps) of radius 0.045, 1.03 m tall.
  const expected = 2 * polygonArea(4, 0.03) * Math.hypot(8, 4) + 6 * polygonArea(4, 0.045) * 1.03
  assertClose(signedVolume(mesh), expected, 1e-4, 'rail and post volume')
})

test('railing rejects bad input', () => {
  const path = [[0, 0, 0], [4, 0, 0]]
  assert.throws(() => railing([[0, 0, 0]]), RangeError)
  assert.throws(() => railing(path, { spacing: 0 }), RangeError)
  assert.throws(() => railing(path, { height: 0 }), RangeError)
  assert.throws(() => railing(path, { rails: 0 }), RangeError)
  assert.throws(() => railing(path, { radius: 0 }), RangeError)
})

test('a grating is a grid of closed bars inside its footprint with its top at y = 0', () => {
  const mesh = grating(2, 6, { material: 4 })
  assertSolid(mesh, 'grating')
  // Main bars along X, spread over 6 m less one bar width: 12 gaps, 13 bars.
  // Cross bars along Z, spread over 2 m less two bar widths: 4 gaps, 5 bars.
  assert.equal(triangleCount(mesh), (13 + 5) * 12)
  assert.ok(mesh.materials.every((m) => m === 4))
  assertBounds(mesh, [-1, -0.05, -3], [1, 0, 3], 1e-6, 'grating')
  // 13 bars of 2 x 0.05 x 0.05 plus 5 of 0.05 x 0.025 x 5.95 (bar volumes
  // simply add; the crossings overlap).
  assertClose(signedVolume(mesh), 13 * 2 * 0.05 * 0.05 + 5 * 0.05 * 0.025 * 5.95, 1e-5, 'bar volume')

  assert.equal(triangleCount(grating(2, 6, { spacing: 0.25 })), (24 + 1 + 8 + 1) * 12)
  // Spacing is a target, rounded to the nearest whole number of gaps: 1.15 m
  // between the outer main bars at 0.5 m is two gaps, not three.
  assert.equal(triangleCount(grating(1.2, 1.2)), (3 + 3) * 12)

  // The cross bars (the only vertices strictly inside the main bars' depth)
  // stop half a bar short of the main bars' ends and at the outer bars'
  // centre lines, so no cross-bar face lies in the plane of a main-bar face.
  const cross = vertices(mesh).filter((p) => p[1] < -0.001 && p[1] > -0.049)
  assert.equal(cross.length, 5 * 12 * 3)
  assertClose(Math.max(...cross.map((p) => Math.abs(p[0]))), 1 - 0.025, 1e-6, 'cross bar reach in X')
  assertClose(Math.max(...cross.map((p) => Math.abs(p[2]))), 3 - 0.025, 1e-6, 'cross bar reach in Z')
})

test('grating rejects bad input', () => {
  assert.throws(() => grating(0, 6), RangeError)
  assert.throws(() => grating(2, 0.1), RangeError)
  assert.throws(() => grating(2, 6, { spacing: 0 }), RangeError)
  assert.throws(() => grating(2, 6, { bar: 0 }), RangeError)
})

// ---------------------------------------------------------------------------
// loft

// A square ring of half-width h at height y, listed either way round.
const square = (y, h, reverse = false) => {
  const ring = [[h, y, h], [-h, y, h], [-h, y, -h], [h, y, -h]]
  return reverse ? ring.reverse() : ring
}

test('a loft of two equal squares is a closed box, whichever way the rings run', () => {
  for (const reverse of [false, true]) {
    const box = loft([square(0, 0.5, reverse), square(2, 0.5, reverse)], { material: 'brick' })
    assertSolid(box, `box (reverse ${reverse})`)
    assert.equal(triangleCount(box), 2 * 4 * 1 + 2 * 4)
    assertClose(signedVolume(box), 2, 1e-5, 'volume')
    assertBounds(box, [-0.5, 0, -0.5], [0.5, 2, 0.5], 1e-6, 'box')
    assert.ok(box.materials.every((m) => m === materialIndex('brick')))
  }
})

test('a tapered loft through several rings has the frustums\' volume; endCentre dents its top', () => {
  const rings = [square(0, 1), square(1, 0.5), square(2, 0.5)]
  const solid = loft(rings)
  assertSolid(solid, 'tapered')
  assert.equal(triangleCount(solid), 2 * 4 * 2 + 2 * 4)
  // A frustum of square sections 2 m and 1 m wide, 1 m high: (4 + 1 + 2) / 3.
  assertClose(signedVolume(solid), 7 / 3 + 1, 1e-5, 'volume')
  // A pyramid 0.5 m deep pushed into the top takes 1 * 0.5 / 3 away.
  const dented = loft(rings, { endCentre: [0, 1.5, 0] })
  assertSolid(dented, 'dented')
  assertClose(signedVolume(dented), 7 / 3 + 1 - 0.5 / 3, 1e-5, 'dented volume')
})

test('loft rejects rings it cannot join', () => {
  assert.throws(() => loft([square(0, 1)]), RangeError)
  assert.throws(() => loft([square(0, 1), square(1, 1).slice(0, 3)]), RangeError)
  assert.throws(() => loft([square(0, 1), square(0, 1)]), /no area/)
  assert.throws(() => loft([square(0, 1), square(1, 0)]), /no area/)
  assert.throws(() => loft([square(0, 1), square(1, 1)], { material: 'no.such' }), /unknown material/)
})

// ---------------------------------------------------------------------------
// helpers

test('mergeMeshes concatenates positions and materials in order', () => {
  const a = panel(SIGN, { doubleSided: false, material: 1 })
  const b = tube([[0, 0, 0], [1, 0, 0]], 0.1, { sides: 3, material: 2 })
  const merged = mergeMeshes([a, b])
  assert.equal(triangleCount(merged), 2 + 8)
  assert.deepEqual([...merged.positions], [...a.positions, ...b.positions])
  assert.deepEqual([...merged.materials], [1, 1, 2, 2, 2, 2, 2, 2, 2, 2])

  const empty = mergeMeshes([])
  assert.equal(empty.positions.length, 0)
  assert.equal(empty.materials.length, 0)
})

test('transformMesh scales, then yaws by the project convention, then translates', () => {
  // One triangle whose first corner is the local forward direction, +Z.
  const mesh = { positions: Float32Array.of(0, 0, 1, 1, 0, 0, 0, 1, 0), materials: Uint8Array.of(5) }
  const before = mesh.positions.slice()

  // Yaw of a quarter turn: forward (sin yaw, 0, cos yaw) is +X.
  const turned = transformMesh(mesh, { yaw: Math.PI / 2 })
  const [forward, side, up] = vertices(turned)
  for (const [actual, expected] of [[forward, [1, 0, 0]], [side, [0, 0, -1]], [up, [0, 1, 0]]]) {
    for (let a = 0; a < 3; a++) assertClose(actual[a], expected[a], 1e-6, 'yawed corner')
  }

  const moved = transformMesh(mesh, { translate: [10, 20, 30], scale: 2 })
  assert.deepEqual([...moved.positions], [10, 20, 32, 12, 20, 30, 10, 22, 30])
  assert.deepEqual([...moved.materials], [5])

  assert.deepEqual(mesh.positions, before, 'the input mesh is not modified')
  assert.deepEqual(transformMesh(mesh), mesh)
  assert.notEqual(transformMesh(mesh).materials, mesh.materials)
})

test('transformMesh keeps a solid closed and outward, and scales its volume by the cube', () => {
  const mesh = tube(WINDING_PATH, 0.15)
  const placed = transformMesh(mesh, { translate: [-40, 6, 12.5], yaw: 2.2, scale: 1.5 })
  assertSolid(placed, 'placed tube')
  const expected = signedVolume(mesh) * 1.5 ** 3
  // Float32 at 40 m is coarse next to a 15 cm pipe, hence the looser bound.
  assertClose(signedVolume(placed), expected, expected * 0.02, 'scaled volume')
  assert.equal(triangleCount(placed), triangleCount(mesh))
})

test('transformMesh rejects a mirror, a zero scale and non-finite placement', () => {
  const mesh = panel(SIGN)
  assert.throws(() => transformMesh(mesh, { scale: -1 }), RangeError)
  assert.throws(() => transformMesh(mesh, { scale: 0 }), RangeError)
  assert.throws(() => transformMesh(mesh, { yaw: NaN }), RangeError)
  assert.throws(() => transformMesh(mesh, { translate: [0, Infinity, 0] }), RangeError)
})

// ---------------------------------------------------------------------------
// determinism

test('every primitive is deterministic and leaves its arguments alone', () => {
  const path = cablePath([0, 5, 0], [9, 6, 3], 1.2)
  const corners = SIGN.map((p) => [...p])
  const build = () => mergeMeshes([
    tube(path, 0.03, { sides: 5 }),
    tube(WINDING_PATH, 0.2),
    panel(corners, { thickness: 0.05 }),
    railing(WINDING_PATH.slice(0, 2), { rails: 3 }),
    transformMesh(grating(3, 4), { yaw: 0.7, translate: [1, 2, 3] }),
  ])
  const pathBefore = JSON.stringify(path)
  const first = build()
  const second = build()
  assert.deepEqual(first.positions, second.positions)
  assert.deepEqual(first.materials, second.materials)
  assert.equal(JSON.stringify(path), pathBefore)
  assert.deepEqual(corners, SIGN)
})

// ---------------------------------------------------------------------------
// second-pass checks: inputs the first set of tests did not reach

test('a bend sharper than 120 degrees is bevelled and keeps the tube radius', () => {
  // Neon letters and zigzags are full of acute corners. A single mitre ring
  // there is either a long spike or, if it is cut short, a pinched waist.
  const radius = 0.1
  for (const degrees of [121, 135, 150, 170, 179.9, 180]) {
    const turn = degrees * Math.PI / 180
    const path = [[-3, 0, 0], [0, 0, 0], [3 * Math.cos(turn), 0, 3 * Math.sin(turn)]]
    const mesh = tube(path, radius, { sides: 6 })
    assertSolid(mesh, `${degrees} degree bend`)
    // Two rings at the corner: three ring-to-ring strips and two caps.
    assert.equal(triangleCount(mesh), 3 * (2 * 6) + 2 * (6 - 2), `${degrees} degree bend: triangle count`)
    for (const p of vertices(mesh)) {
      const error = Math.min(
        Math.abs(distanceTo(p, path[0], path[1], { infinite: true }) - radius),
        Math.abs(distanceTo(p, path[1], path[2], { infinite: true }) - radius),
      )
      assert.ok(error / radius < 1e-4, `${degrees} degree bend: radius off by ${(100 * error / radius).toFixed(1)} percent`)
      const reach = Math.min(distanceTo(p, path[0], path[1]), distanceTo(p, path[1], path[2]))
      assert.ok(reach < radius * Math.SQRT2 + 1e-5, `${degrees} degree bend: vertex ${reach} m from the path`)
    }
  }
  // A bend of 120 degrees or less is still a single exact mitre ring.
  const gentle = tube([[-3, 0, 0], [0, 0, 0], [3 * Math.cos(2), 0, 3 * Math.sin(2)]], radius, { sides: 6 })
  assert.equal(triangleCount(gentle), 2 * (2 * 6) + 2 * (6 - 2))
})

test('panel rejects corners that do not run in order round a convex quad', () => {
  // Top-left, top-right, bottom-left, bottom-right is the natural way to write
  // four corners and the wrong one: the quad folds into a bow tie. Left alone
  // it draws a sign with a triangular bite out of it, or a box with half its
  // volume, and nothing but a picture would show it.
  const zigzag = [[0, 1, 0], [2, 1, 0], [0, 0, 0], [2, 0, 0]]
  const lopsided = [[0.5, 1, 0], [1.5, 1, 0], [0, 0, 0], [2, 0, 0]]
  // A dart: splitting it along its first diagonal would cover the notch.
  const dart = [[2, 0, 0], [0.5, 0.5, 0], [0, 2, 0], [0, 0, 0]]
  const flat = [[0, 0, 0], [1, 0, 0], [2, 0, 0], [3, 0, 0]]
  for (const corners of [zigzag, lopsided, dart, flat]) {
    for (const options of [{}, { doubleSided: false }, { thickness: 0.1 }]) {
      assert.throws(() => panel(corners, options), /convex quad/)
    }
  }
  // Clockwise is fine (a double-sided or thick panel does not care), and so
  // is a quad that is slightly out of plane.
  assert.equal(triangleCount(panel([...SIGN].reverse())), 4)
  assertSolid(panel([[0, 0, 0], [2, 0, 0], [2, 1, 0.05], [0, 1, 0]], { thickness: 0.1 }), 'warped panel')
})

test('transformMesh rejects a translate without three numbers and an infinite scale', () => {
  // Both used to pass the checks and write NaN into every vertex.
  const mesh = panel(SIGN)
  assert.throws(() => transformMesh(mesh, { translate: [1, 2] }), RangeError)
  assert.throws(() => transformMesh(mesh, { translate: [1, 2, 3, 4] }), RangeError)
  assert.throws(() => transformMesh(mesh, { scale: Infinity }), RangeError)
  assert.throws(() => transformMesh(mesh, { scale: NaN }), RangeError)
})

test('a bevelled bend emits no zero-area triangles where its two rings share a corner', () => {
  // The two rings of a bevel are hinged on the bend's axis, so a corner of
  // the cross-section that lies on that axis belongs to both. A six-sided
  // tube bending in a vertical plane (any neon letter on a wall) has two
  // such corners, an odd-sided one bending on the level has one. The quads
  // there must shrink to single triangles, not carry a collapsed one along.
  const letterN = [[0, 0, 0], [0, 2, 0], [1.2, 0, 0], [1.2, 2, 0]]
  const levelZigzag = [[0, 0, 0], [3, 0, 0.2], [0, 0, 0.9], [3, 0, 1.3]]
  const upAndBack = [[0, 0, 0], [0, 0, -2], [0, 2, -2], [0, 0, -2]] // a right angle, then a reversal
  // Each case: path, sides, number of bevelled bends.
  for (const [path, sides, bevels] of [[letterN, 6, 2], [levelZigzag, 3, 2], [levelZigzag, 5, 2], [levelZigzag, 7, 2], [upAndBack, 6, 1]]) {
    const mesh = tube(path, 0.07, { sides })
    assertSolid(mesh, `${sides}-sided tube`) // counts a collapsed edge as open
    // Nor may a sliver survive whose corners differ only by rounding.
    const v = vertices(mesh)
    for (let t = 0; t < v.length; t += 3) {
      for (let e = 0; e < 3; e++) assert.ok(len(sub(v[t + e], v[t + (e + 1) % 3])) > 1e-3, 'triangle with a collapsed edge')
    }
    const full = (path.length - 1 + bevels) * 2 * sides + 2 * (sides - 2)
    const count = triangleCount(mesh)
    assert.ok(count < full && count >= full - 4 * bevels, `${sides}-sided tube: ${count} triangles, ${full} before dropping`)
  }
})
