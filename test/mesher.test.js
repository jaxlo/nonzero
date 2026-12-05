// The mesher (src/bake/mesher.js). Three groups of tests:
//
// 1. What every mesh must be, sharp or soft: a closed surface that faces
//    outward, lies on the shape, carries the right materials, and is the
//    same every time.
// 2. Sharp edges: corners and creases are where the asset code put them.
// 3. Simplification: flat areas end as few triangles.
//
// The measurements quoted in the mesher's header ("what stays imperfect")
// each have a test in group 2, so a change that makes one of them worse, or
// better, shows up here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bakeAsset } from '../src/bake/asset.js'
import { DEFAULT_CELL_SIZE, meshTree } from '../src/bake/mesher.js'
import { materialIndex } from '../src/bake/palette.js'
import { createRng } from '../src/bake/random.js'
import { analyseMesh } from '../src/bake/report.js'
import {
  box, capsule, custom, cylinder, distanceAt, halfSpace, intersect, rotateX, rotateY, rotateZ, smoothUnion, sphere,
  subtract, translate, union,
} from '../src/bake/sdf.js'
import boulder from '../assets/boulder.js'
import kiosk from '../assets/kiosk.js'
import lampPost from '../assets/lamp-post.js'
import { countOpenEdges, signedVolume } from './helpers/mesh-topology.js'

// Positions are 32-bit floats, so "exactly at" means "within this of".
const MICROMETRE = 1e-6
const MILLIMETRE = 0.001
const CENTIMETRE = 0.01

// The grid's own output, before flat areas are merged: one vertex per cell
// and two triangles per crossed grid edge. Tests that look at single
// vertices use it.
const unsimplified = (tree, options) => meshTree(tree, { simplify: false, ...options })
const soft = (tree, options) => meshTree(tree, { soft: true, ...options })

// Shapes used by several tests. One box has its faces on round numbers and
// the other deliberately does not: the mesher treats the two differently.
const shapes = {
  sphere: { tree: sphere(1), volume: (4 / 3) * Math.PI },
  'box on round numbers': { tree: box([2, 1, 3]), volume: 6 },
  'box off round numbers': { tree: translate([0.1, 0.07, 0.33], box([2.1, 1.3, 3.2])), volume: 2.1 * 1.3 * 3.2 },
  'hollow box with a doorway': {
    tree: subtract(box([4, 3, 4]), box([3, 2, 3]), translate([0, 0, 2], box([1, 1.5, 2]))),
    volume: 4 * 3 * 4 - 3 * 2 * 3 - 1 * 1.5 * 0.5,
  },
}

/** How far the point is from the nearest corner of any triangle. */
function distanceToNearestVertex({ positions }, [x, y, z]) {
  let nearest = Infinity
  for (let i = 0; i < positions.length; i += 3) {
    nearest = Math.min(nearest, Math.hypot(positions[i] - x, positions[i + 1] - y, positions[i + 2] - z))
  }
  return nearest
}

/** The eight corners of a box of the given size centred on the origin, each passed through `place`. */
function boxCorners([w, h, d], place = (corner) => corner) {
  const corners = []
  for (const x of [-w / 2, w / 2]) for (const y of [-h / 2, h / 2]) for (const z of [-d / 2, d / 2]) corners.push(place([x, y, z]))
  return corners
}

/** The largest distance of a vertex from the surface of the tree, as the field reports it. */
function farthestVertexFromSurface(tree, { positions }) {
  let farthest = 0
  for (let i = 0; i < positions.length; i += 3) {
    farthest = Math.max(farthest, Math.abs(distanceAt(tree, positions[i], positions[i + 1], positions[i + 2])))
  }
  return farthest
}

/** The largest distance of a triangle's centre from the surface of the tree. */
function farthestCentreFromSurface(tree, { positions: p }) {
  let farthest = 0
  for (let t = 0; t < p.length; t += 9) {
    const centre = [0, 1, 2].map((axis) => (p[t + axis] + p[t + 3 + axis] + p[t + 6 + axis]) / 3)
    farthest = Math.max(farthest, Math.abs(distanceAt(tree, ...centre)))
  }
  return farthest
}

/** The largest angle, in degrees, between a triangle's normal and the surface normal at its centre. */
function worstFacetTilt(tree, { positions: p }) {
  const step = 1e-4
  let worst = 0
  for (let t = 0; t < p.length; t += 9) {
    const [ux, uy, uz] = [p[t + 3] - p[t], p[t + 4] - p[t + 1], p[t + 5] - p[t + 2]]
    const [vx, vy, vz] = [p[t + 6] - p[t], p[t + 7] - p[t + 1], p[t + 8] - p[t + 2]]
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const [cx, cy, cz] = [0, 1, 2].map((axis) => (p[t + axis] + p[t + 3 + axis] + p[t + 6 + axis]) / 3)
    const g = [
      distanceAt(tree, cx + step, cy, cz) - distanceAt(tree, cx - step, cy, cz),
      distanceAt(tree, cx, cy + step, cz) - distanceAt(tree, cx, cy - step, cz),
      distanceAt(tree, cx, cy, cz + step) - distanceAt(tree, cx, cy, cz - step),
    ]
    const cosine = (n[0] * g[0] + n[1] * g[1] + n[2] * g[2]) / (Math.hypot(...n) * Math.hypot(...g))
    worst = Math.max(worst, (Math.acos(Math.min(cosine, 1)) * 180) / Math.PI)
  }
  return worst
}

/**
 * How thin the thinnest triangle is: its height above its longest side, in
 * metres. 0 means three corners in a line (or in one place).
 */
function thinnestTriangle({ positions: p }) {
  let thinnest = Infinity
  for (let t = 0; t < p.length; t += 9) {
    const u = [p[t + 3] - p[t], p[t + 4] - p[t + 1], p[t + 5] - p[t + 2]]
    const v = [p[t + 6] - p[t], p[t + 7] - p[t + 1], p[t + 8] - p[t + 2]]
    const doubleArea = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
    const longest = Math.max(Math.hypot(...u), Math.hypot(...v), Math.hypot(v[0] - u[0], v[1] - u[1], v[2] - u[2]))
    thinnest = Math.min(thinnest, doubleArea / longest)
  }
  return thinnest
}

// ---------------------------------------------------------------------------
// 1. What every mesh must be
// ---------------------------------------------------------------------------

test('the default cell size is 25 cm', () => {
  assert.equal(DEFAULT_CELL_SIZE, 0.25)
})

test('the mesh has the contract layout: nine floats and one material per triangle', () => {
  const mesh = meshTree(sphere(1))
  assert.ok(mesh.positions instanceof Float32Array)
  assert.ok(mesh.materials instanceof Uint8Array)
  assert.ok(mesh.materials.length > 100, 'a 2 m sphere at 25 cm is a few hundred triangles')
  assert.equal(mesh.positions.length, mesh.materials.length * 9)
})

test('the mesh is closed: every edge is shared by exactly two triangles, once each way', () => {
  for (const [name, { tree }] of Object.entries(shapes)) {
    assert.equal(countOpenEdges(meshTree(tree)), 0, name)
    assert.equal(countOpenEdges(unsimplified(tree)), 0, `${name}, before simplification`)
    assert.equal(countOpenEdges(soft(tree)), 0, `${name}, soft`)
  }
})

test('triangles face outward: the enclosed volume is positive and close to the true volume', () => {
  for (const [name, { tree, volume }] of Object.entries(shapes)) {
    // Sharp: flat-faced shapes are exact; on a sphere the vertices sit where
    // tangent planes meet, a little outside it.
    const sharp = signedVolume(meshTree(tree))
    const allowed = name === 'sphere' ? 0.02 : 1e-5
    assert.ok(Math.abs(sharp - volume) <= volume * allowed, `${name}: volume ${sharp}, true volume ${volume}`)
    // Soft shaves corners and edges, so the mesh is always a little smaller
    // than the shape; at 25 cm on shapes this small, up to a fifth.
    const rounded = signedVolume(soft(tree))
    assert.ok(rounded > volume * 0.8 && rounded <= volume, `${name}, soft: volume ${rounded}, true volume ${volume}`)
  }
})

test('a finer grid gets closer to the true shape and costs more triangles', () => {
  const trueVolume = (4 / 3) * Math.PI
  for (const options of [{}, { soft: true }]) {
    const coarse = meshTree(sphere(1), { cellSize: 0.25, ...options })
    const fine = meshTree(sphere(1), { cellSize: 0.1, ...options })
    assert.ok(Math.abs(trueVolume - signedVolume(fine)) < Math.abs(trueVolume - signedVolume(coarse)) / 2)
    assert.ok(fine.materials.length > coarse.materials.length * 4)
  }
})

test('vertices lie on the surface, within a fraction of a cell, and inside the bounds', () => {
  // The last part matters on tight curves: tangent planes meet outside a
  // round surface, and at 5 cm cells that was up to 2 cm beyond the ends of
  // a capsule 10 cm thick before vertices were held inside the bounds.
  // Measured distances from the surface, in cells: sharp 0.07, 0.11, 0.05
  // and 0.17; soft 0.07, 0.10, 0.23 and 0.29.
  const round = [
    [sphere(1), 0.25],
    [translate([0.31, 0.17, 0.05], sphere(0.83)), 0.25],
    [cylinder(0.18, 0.4), 0.05],
    [capsule([0, 0, 0], [0.7, 0.2, 0], 0.05), 0.05],
  ]
  for (const [tree, cellSize] of round) {
    for (const options of [{ cellSize }, { cellSize, soft: true }]) {
      const mesh = meshTree(tree, options)
      assert.ok(farthestVertexFromSurface(tree, mesh) < cellSize / 3, `${tree.kind}: a vertex is far off the surface`)
      for (let i = 0; i < mesh.positions.length; i++) {
        const [low, high] = [tree.bounds.min[i % 3], tree.bounds.max[i % 3]]
        assert.ok(mesh.positions[i] >= low - MICROMETRE && mesh.positions[i] <= high + MICROMETRE, `${tree.kind}: ${mesh.positions[i]} is outside ${low} .. ${high}`)
      }
    }
  }
})

test('flat faces come out flat, and where they were written', () => {
  for (const options of [{}, { soft: true }]) {
    const { positions } = unsimplified(box([2, 1, 3]), options)
    let onTop = 0
    for (let i = 0; i < positions.length; i += 3) {
      assert.ok(positions[i + 1] < 0.5 + MICROMETRE, 'nothing pokes above the top face')
      if (Math.abs(positions[i + 1] - 0.5) < MICROMETRE) onTop++
    }
    assert.ok(onTop > 50, 'and the top face is made of vertices at y = 0.5')
  }
})

test('boxes that touch come out as one solid: the same mesh as a single box', () => {
  // A 2 m wall made of two boxes that meet at height `seam` must leave no
  // groove there. Three seams, each of which catches a different mistake
  // (see the mesher's header): on a round number; on a half-multiple of the
  // cell, where a grid point would sit exactly on the seam without the
  // nudge; and just below a row of grid points, whose distances are then
  // dominated by the seam, which is what plain interpolation gets wrong
  // (and what bends a normal that is measured too far from its crossing).
  //
  // The meshes are compared as sets of vertices, because a hair's difference
  // in position may split a square quad along its other diagonal.
  const vertexSet = ({ positions }) => {
    const unique = new Map()
    for (let i = 0; i < positions.length; i += 3) unique.set(positions.subarray(i, i + 3).join(), positions.subarray(i, i + 3))
    return [...unique.values()]
  }
  const farthestFromAny = (from, to) =>
    Math.max(...from.map((a) => Math.min(...to.map((b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])))))

  // A sharp mesh locates crossings to a few micrometres. A soft one stops
  // at pieces 1/64 of a cell long; allow two of them.
  for (const [options, tolerance] of [[{}, MICROMETRE], [{ soft: true }, 0.25 / 32]]) {
    const single = unsimplified(translate([0, 1, 0], box([3, 2, 1])), options)
    for (const seam of [1, 1.125, 1.1]) {
      const lower = translate([0, seam / 2, 0], box([3, seam, 1]))
      const upper = translate([0, (seam + 2) / 2, 0], box([3, 2 - seam, 1]))
      const stacked = unsimplified(union(lower, upper), options)
      assert.equal(stacked.materials.length, single.materials.length, `seam at ${seam}: same number of triangles`)
      assert.ok(farthestFromAny(vertexSet(stacked), vertexSet(single)) <= tolerance, `seam at ${seam}: a vertex is out of place`)
      assert.ok(farthestFromAny(vertexSet(single), vertexSet(stacked)) <= tolerance, `seam at ${seam}: a vertex is missing`)
      assert.equal(countOpenEdges(stacked), 0)
    }
  }
})

test('a pocket cut exactly flush with a face is open, with no skin over its mouth', () => {
  // The cutter ends on the front face instead of poking through it. Again a
  // round number and a half-multiple of the cell for the face it ends on.
  for (const options of [{}, { soft: true }]) {
    for (const front of [1, 1.125]) {
      const tree = subtract(box([2, 2, front * 2]), translate([0, 0, front - 0.5], box([1, 1, 1])))
      const { positions } = unsimplified(tree, options)
      let onFloor = 0
      for (let i = 0; i < positions.length; i += 3) {
        const [x, y, z] = positions.subarray(i, i + 3)
        if (Math.abs(x) > 0.3 || Math.abs(y) > 0.3) continue // only what lies behind the middle of the mouth
        assert.ok(z < front - 0.5, `front at ${front}: a vertex at z = ${z} covers the mouth of the pocket`)
        if (Math.abs(z - (front - 1)) < MICROMETRE) onFloor++
      }
      assert.ok(onFloor > 0, `front at ${front}: the pocket has a floor 1 m in`)
    }
  }
})

test('each triangle takes the material of the part of the tree it lies on', () => {
  const tree = union(sphere(1, 'stone'), translate([3, 0, 0], sphere(1, 'moss')))
  const { positions, materials } = meshTree(tree)
  const seen = new Set()
  for (let t = 0; t < materials.length; t++) {
    const x = (positions[t * 9] + positions[t * 9 + 3] + positions[t * 9 + 6]) / 3
    assert.equal(materials[t], materialIndex(x < 1.5 ? 'stone' : 'moss'), `triangle ${t} at x = ${x}`)
    seen.add(materials[t])
  }
  assert.equal(seen.size, 2)
})

test('a material boundary on a flat face is a straight line, not saw teeth', () => {
  // A 2 m wall whose lower part is one material and upper part another,
  // meeting at height `seam` on a flat face. Wherever the seam is, every
  // triangle must be entirely on its own side of one horizontal line. (At
  // 1.125 the seam runs through the middle of a row of quads, which is where
  // choosing the material per triangle makes teeth.)
  const red = materialIndex('paint.red')
  for (const seam of [1, 1.125, 1.07]) {
    const lower = translate([0, seam / 2, 0], box([3, seam, 1], 'concrete.dark'))
    const upper = translate([0, (seam + 2) / 2, 0], box([3, 2 - seam, 1], 'paint.red'))
    const { positions, materials } = unsimplified(union(lower, upper))
    let highestDark = -Infinity
    let lowestRed = Infinity
    for (let t = 0; t < materials.length; t++) {
      for (let n = 0; n < 3; n++) {
        const [x, y, z] = positions.subarray(t * 9 + n * 3, t * 9 + n * 3 + 3)
        if (Math.abs(z - 0.5) > 0.01 || Math.abs(x) > 1.2) continue // only the middle of the front face
        if (materials[t] === red) lowestRed = Math.min(lowestRed, y)
        else highestDark = Math.max(highestDark, y)
      }
    }
    assert.ok(Number.isFinite(lowestRed) && Number.isFinite(highestDark), `seam at ${seam}: both materials are on the front face`)
    assert.ok(highestDark <= lowestRed + MICROMETRE, `seam at ${seam}: dark reaches y = ${highestDark} but red starts at y = ${lowestRed}`)
    assert.ok(Math.abs(lowestRed - seam) <= 0.125 + MICROMETRE, `seam at ${seam}: the line is within half a cell of it, at y = ${lowestRed}`)
  }
})

test('meshing the same tree twice gives identical bytes', () => {
  const build = () => subtract(union(sphere(1, 'stone'), translate([0.8, 0.3, 0], box([1, 1, 1], 'rust'))), halfSpace([0, 1, 0], -0.5))
  for (const options of [{}, { soft: true }]) {
    const a = meshTree(build(), options)
    const b = meshTree(build(), options)
    assert.deepEqual(a.positions, b.positions)
    assert.deepEqual(a.materials, b.materials)
  }
})

test('the grid is anchored to the origin, so growing a shape at one end leaves the other end alone', () => {
  const short = unsimplified(translate([1, 0, 0], box([2, 1, 1])))
  const long = unsimplified(translate([3, 0, 0], box([6, 1, 1])))
  const leftEnd = ({ positions }) => {
    const corners = new Set()
    for (let i = 0; i < positions.length; i += 3) {
      if (positions[i] > 0.6) continue
      // Rounded to a tenth of a millimetre: the two boxes compute the same
      // distances by different sums, which may differ in the last bit.
      corners.add([positions[i], positions[i + 1], positions[i + 2]].map((v) => v.toFixed(4)).join(','))
    }
    return [...corners].sort()
  }
  assert.ok(leftEnd(short).length > 20)
  assert.deepEqual(leftEnd(long), leftEnd(short))
})

test('problems stop the bake with a message instead of producing a broken mesh', () => {
  assert.throws(() => meshTree(sphere(1, 'unobtainium')), /unknown material "unobtainium"/)
  assert.throws(() => meshTree(halfSpace([0, 1, 0], 0)), /infinite/)
  assert.throws(() => meshTree(sphere(1), { cellSize: 0 }), /cell size must be a positive number/)
  // A custom shape that is larger than the bounds it declares would be cut open.
  const liar = custom((x, y, z) => Math.hypot(x, y, z) - 2, { min: [-1, -1, -1], max: [1, 1, 1] })
  assert.throws(() => meshTree(liar), /reaches outside its bounds/)
})

// ---------------------------------------------------------------------------
// 2. Sharp edges
// ---------------------------------------------------------------------------

test('a box that is not aligned to the grid keeps its eight corners', () => {
  const centre = [0.1, 0.07, 0.33]
  const size = [2.1, 1.3, 3.2]
  const tree = translate(centre, box(size))
  const corners = boxCorners(size, (corner) => corner.map((v, axis) => v + centre[axis]))

  const mesh = unsimplified(tree)
  for (const corner of corners) {
    assert.ok(distanceToNearestVertex(mesh, corner) < CENTIMETRE, `no vertex within 1 cm of the corner at ${corner}`)
  }
  assert.ok(farthestVertexFromSurface(tree, mesh) < MICROMETRE, 'and every vertex is on a face')

  // Soft, the same corners are missing: that is the difference `soft` makes.
  const rounded = soft(tree)
  for (const corner of corners) {
    assert.ok(distanceToNearestVertex(rounded, corner) > 5 * CENTIMETRE, `soft: the corner at ${corner} should be rounded off`)
  }
})

test('a box turned about the vertical axis keeps its corners at any angle', () => {
  // The tip of a turned corner can lie in a cell that has none of its grid
  // points inside the box. Then only the neighbouring cell sees both walls,
  // and its vertex has to be allowed out of its own cell to reach the tip.
  // Without that, 45 degrees here misses the corners by 10 cm.
  const size = [3, 2, 2]
  const centre = [0.13, 1.02, -0.21]
  for (const degrees of [10, 30, 45, 77]) {
    const angle = (degrees * Math.PI) / 180
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    const tree = translate(centre, rotateY(angle, box(size)))
    const mesh = unsimplified(tree)
    // rotateY turns +Z toward +X.
    for (const corner of boxCorners(size, ([x, y, z]) => [c * x + s * z + centre[0], y + centre[1], -s * x + c * z + centre[2]])) {
      assert.ok(distanceToNearestVertex(mesh, corner) < CENTIMETRE, `${degrees} degrees: no vertex within 1 cm of the corner at ${corner}`)
    }
    assert.equal(countOpenEdges(mesh), 0, `${degrees} degrees`)
    assert.ok(Math.abs(signedVolume(mesh) - 12) < 1e-4, `${degrees} degrees: volume ${signedVolume(mesh)}`)
  }
})

test('a box turned about all three axes is closed and nearly exact, with small bevels', () => {
  // Edges that are oblique to every grid direction are the known limit: the
  // grid misses stretches of them, and a missed stretch comes out bevelled.
  // Measured here: 0.05% of the volume, no vertex further than 10.3 cm from
  // the box.
  const tree = translate([0.13, 2.02, -0.21], rotateX(0.5, rotateY(0.7, rotateZ(0.3, box([3, 2, 2])))))
  const mesh = unsimplified(tree)
  const report = analyseMesh(mesh)
  assert.equal(report.closed, true)
  assert.ok(Math.abs(report.signedVolume - 12) < 12 * 0.002, `volume ${report.signedVolume}`)
  assert.ok(farthestVertexFromSurface(tree, mesh) < DEFAULT_CELL_SIZE / 2, 'a bevel is never deeper than half a cell')
  // Soft loses 70 times as much (3.7%): every edge of the box is rounded.
  assert.ok(12 - signedVolume(soft(tree)) > 10 * (12 - report.signedVolume))
})

test('a window cut through a wall has crisp corners and the wall stays closed', () => {
  const tree = subtract(translate([0, 1.5, 0], box([4, 3, 0.5])), translate([0.3, 1.6, 0], box([1.25, 1.25, 1.5])))
  const mesh = unsimplified(tree)
  assert.equal(countOpenEdges(mesh), 0)
  assert.ok(Math.abs(signedVolume(mesh) - (4 * 3 * 0.5 - 1.25 * 1.25 * 0.5)) < 1e-4)
  for (const x of [0.3 - 0.625, 0.3 + 0.625]) {
    for (const y of [1.6 - 0.625, 1.6 + 0.625]) {
      for (const z of [-0.25, 0.25]) {
        assert.ok(distanceToNearestVertex(mesh, [x, y, z]) < CENTIMETRE, `no vertex within 1 cm of the window corner at ${[x, y, z]}`)
      }
    }
  }
})

test('an L-shaped building made of two boxes has a crisp inner corner and no seam', () => {
  // Once on round numbers and once off them. The two boxes share a face.
  for (const offset of [[0, 0, 0], [0.07, 0, 0.13]]) {
    const tree = translate(offset, union(translate([0, 1.5, 0], box([6, 3, 2])), translate([-2, 1.5, 2], box([2, 3, 2]))))
    const mesh = unsimplified(tree)
    assert.equal(countOpenEdges(mesh), 0)
    assert.ok(Math.abs(signedVolume(mesh) - 48) < 1e-3, `volume ${signedVolume(mesh)}`)
    assert.ok(farthestVertexFromSurface(tree, mesh) < MICROMETRE)
    // The inner corner of the L, where the two boxes meet, bottom and top.
    for (const y of [0, 3]) {
      const corner = [-1 + offset[0], y, 1 + offset[2]]
      assert.ok(distanceToNearestVertex(mesh, corner) < CENTIMETRE, `no vertex within 1 cm of the inner corner at ${corner}`)
    }
  }
})

test('two creases need a cell between them: a 25 cm ledge is exact, a 10 cm one can bake as a slant', () => {
  // A block with a ledge sticking out of the lower half of one side. The
  // ledge has two creases, one where it leaves the wall and one at its
  // outer edge. A cell has one vertex, so if both fall in one cell the
  // ledge becomes a single slope between the faces above and below it.
  const ledge = (step, shift) =>
    translate([shift, shift, 0], union(translate([0, 1, 0], box([2, 2, 2])), translate([step / 2, 0.5, 0], box([2 + step, 1, 2]))))
  for (const shift of [0, 0.07]) {
    const tree = ledge(0.25, shift)
    assert.ok(farthestCentreFromSurface(tree, unsimplified(tree)) < MICROMETRE, `a ledge of one cell, moved by ${shift}`)
  }
  // 10 cm: exact where the creases happen to land in different cells...
  assert.ok(farthestCentreFromSurface(ledge(0.1, 0.07), unsimplified(ledge(0.1, 0.07))) < MICROMETRE)
  // ...and a slant where they do not (3.3 cm off at the worst triangle).
  const slanted = unsimplified(ledge(0.1, 0))
  assert.ok(farthestCentreFromSurface(ledge(0.1, 0), slanted) > CENTIMETRE)
  assert.ok(farthestCentreFromSurface(ledge(0.1, 0), slanted) < DEFAULT_CELL_SIZE / 2)
  assert.equal(countOpenEdges(slanted), 0)
})

test('the toe of a ramp is exact on round numbers and can bake with a bump off them', () => {
  // A ramp 3 m wide that climbs 3 m at 30 degrees: a box cut by a tilted
  // plane, standing on a ground slab. At each end of its toe three faces
  // meet in a point: the slope, the ramp's side and the ground. The solid
  // under the slope thins to nothing there, so the last cell that still
  // sees all three faces can be most of a cell away from that point,
  // further than a vertex may reach, and it keeps the mean of its
  // crossings instead (see "Sharp edges" in the mesher's header).
  const run = 3 / Math.tan(Math.PI / 6)
  const slope = [Math.sin(Math.PI / 6), Math.cos(Math.PI / 6), 0]
  const ramp = intersect(translate([run / 2, 1.5, 0], box([run, 3, 3])), halfSpace(slope, 3 * slope[1]))
  const ground = translate([2, -0.5, 0], box([12, 1, 8]))
  const scene = (shift) => translate(shift, union(ground, ramp))

  assert.ok(farthestVertexFromSurface(scene([0, 0, 0]), unsimplified(scene([0, 0, 0]))) < MICROMETRE, 'on round numbers')

  // Moved by 7 and 11 cm: one vertex beside each end of the toe is 6.6 cm
  // above the ground, a bump a cell wide. Everything else is exact.
  const moved = scene([0.07, 0, 0.11])
  const { positions } = unsimplified(moved)
  const toe = [run + 0.07, 0]
  const offSurface = new Set()
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = positions.subarray(i, i + 3)
    if (Math.abs(distanceAt(moved, x, y, z)) < MICROMETRE) continue
    offSurface.add(`${x},${y},${z}`)
    assert.ok(Math.hypot(x - toe[0], y - toe[1]) < 2 * DEFAULT_CELL_SIZE, `a vertex off the surface at ${[x, y, z]}, away from the toe`)
    assert.ok(Math.abs(distanceAt(moved, x, y, z)) < DEFAULT_CELL_SIZE / 2, `the vertex at ${[x, y, z]} is half a cell or more off`)
  }
  assert.equal(offSurface.size, 2)
  assert.equal(countOpenEdges(meshTree(moved)), 0)
})

test('a sphere and a smooth blend stay smooth: no creases invented, no spikes', () => {
  // Bounds are the measured values plus a margin: 1.7 cm and 5 degrees for
  // the sphere, 3.2 cm and 15 degrees for the blend (soft: 1.6 cm and 6
  // degrees, 3 cm and 20 degrees, so sharp is no rougher than soft).
  const ball = sphere(1)
  assert.ok(farthestVertexFromSurface(ball, meshTree(ball)) < 2.5 * CENTIMETRE)
  assert.ok(worstFacetTilt(ball, meshTree(ball)) < 10)

  const blend = smoothUnion(0.4, sphere(1), translate([1.2, 0.3, 0], sphere(0.7)))
  assert.ok(farthestVertexFromSurface(blend, meshTree(blend)) < 5 * CENTIMETRE)
  assert.ok(worstFacetTilt(blend, meshTree(blend)) < 25)
  assert.equal(countOpenEdges(meshTree(blend)), 0)
})

test('a wall one cell thick is exact; a thinner one turned against the grid breaks up but never opens', () => {
  const thin = translate([0, 1.5, 0.125], box([4, 3, 0.25]))
  assert.ok(farthestVertexFromSurface(thin, unsimplified(thin)) < MICROMETRE)
  assert.ok(Math.abs(signedVolume(unsimplified(thin)) - 3) < 1e-4)

  // 20 cm thick at 30 degrees to the grid: under a cell, so some cells hold
  // both faces and get one vertex for the two. Sharp or soft, about half of
  // the wall is lost (measured: 56% and 50% of the volume remain) and the
  // bake warns about it (sdf.js thinFeatures); what is left is still closed.
  const turned = translate([0.07, 1.5, 0.11], rotateY(Math.PI / 6, box([4, 3, 0.2])))
  for (const mesh of [meshTree(turned), soft(turned)]) {
    const report = analyseMesh(mesh)
    assert.equal(report.closed, true)
    assert.ok(report.pinchedEdges > 0, 'faces that share a vertex show up as pinched edges')
    assert.ok(report.signedVolume > 0 && report.signedVolume < 4 * 3 * 0.2)
  }
})

test('two vertices in the same place leave no triangle between them, and no hole', () => {
  // Two blocks that meet at an odd angle: next to their corners, a cell and
  // its neighbour both find the same corner.
  const tree = union(translate([0, 1, 0], box([3, 2, 2])), translate([1.1, 1.3, 0.4], rotateY(2.34, box([2, 2.6, 2]))))
  const mesh = unsimplified(tree)
  assert.ok(mesh.materials.length < soft(tree).materials.length, 'triangles were left out')
  const { positions: p } = mesh
  const same = (i, j) => p[i] === p[j] && p[i + 1] === p[j + 1] && p[i + 2] === p[j + 2]
  for (let t = 0; t < p.length; t += 9) {
    assert.ok(!same(t, t + 3) && !same(t + 3, t + 6) && !same(t + 6, t), `triangle ${t / 9} has two corners in one place`)
  }
  assert.equal(countOpenEdges(mesh), 0)
  assert.equal(countOpenEdges(meshTree(tree)), 0, 'and simplified')

  // What this scene still has is the other kind of triangle without area,
  // the known limit: the line where the lower block's side meets the taller
  // block runs on above the lower block's top, three vertices sit on it,
  // and their quad doubles back along it. One triangle, with three
  // different corners, so it has to stay or the mesh would open.
  for (const result of [mesh, meshTree(tree)]) {
    assert.equal(analyseMesh(result).degenerateTriangles, 1)
    assert.equal(thinnestTriangle(result), 0)
  }
})

test('a quad with three corners in a line is split so that neither triangle is left without area', () => {
  // The vertices along a crease sit on the crease, so a quad next to it can
  // have three corners in one line. Split along the diagonal that joins the
  // outer two, it is one triangle with no area and one that covers the
  // whole quad. With only "the shorter diagonal" as the rule, this box had
  // such triangles (under 0.1 micrometre thin) at 26 of the 267 whole
  // degrees it can be turned by about one axis, 40 degrees among them on
  // all three.
  for (const turn of [rotateX, rotateY, rotateZ]) {
    const tree = translate([0.13, 1.02, -0.21], turn((40 * Math.PI) / 180, box([3, 2, 2])))
    const thinnest = thinnestTriangle(unsimplified(tree))
    assert.ok(thinnest > CENTIMETRE, `turned by ${turn.name}: a triangle only ${thinnest} m thin`)
    assert.equal(meshTree(tree).materials.length, 12)
  }
})

// ---------------------------------------------------------------------------
// 3. Simplification
// ---------------------------------------------------------------------------

test('flat areas are merged by default for a sharp mesh, and not for a soft one', () => {
  const tree = translate([0.1, 0.07, 0.33], box([2.1, 1.3, 3.2]))
  assert.equal(meshTree(tree).materials.length, 12, 'a box is two triangles per face')
  assert.equal(unsimplified(tree).materials.length, 908, 'the grid needs 908')
  assert.equal(soft(tree).materials.length, 908, 'soft keeps its facets')
  // The merged box is still the box: closed, and its corners are the box's
  // eight corners and nothing else.
  const mesh = meshTree(tree)
  assert.equal(countOpenEdges(mesh), 0)
  assert.ok(Math.abs(signedVolume(mesh) - 2.1 * 1.3 * 3.2) < 1e-4)
  const corners = boxCorners([2.1, 1.3, 3.2], (corner) => corner.map((v, axis) => v + [0.1, 0.07, 0.33][axis]))
  for (const corner of corners) assert.ok(distanceToNearestVertex(mesh, corner) < MICROMETRE, `no vertex at the corner ${corner}`)
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const vertex = [...mesh.positions.subarray(i, i + 3)]
    assert.ok(distanceToNearestVertex({ positions: corners.flat() }, vertex) < MICROMETRE, `a vertex at ${vertex}, which is not a corner`)
  }
})

test('corners are as sharp and boxes as few triangles at other cell sizes', () => {
  // The lamp post bakes at 5 cm. Every length in the mesher is a fraction
  // of the cell, so nothing should depend on its size.
  for (const cellSize of [0.05, 0.1, 0.5]) {
    const size = [12 * cellSize, 8 * cellSize, 8 * cellSize]
    const centre = [0.13, 1.02, -0.21]
    for (const degrees of [0, 30]) {
      const angle = (degrees * Math.PI) / 180
      const [c, s] = [Math.cos(angle), Math.sin(angle)]
      const mesh = meshTree(translate(centre, rotateY(angle, box(size))), { cellSize })
      assert.equal(mesh.materials.length, 12, `${cellSize} m cells, turned ${degrees} degrees`)
      for (const corner of boxCorners(size, ([x, y, z]) => [c * x + s * z + centre[0], y + centre[1], -s * x + c * z + centre[2]])) {
        assert.ok(distanceToNearestVertex(mesh, corner) < cellSize / 1000, `${cellSize} m cells, turned ${degrees} degrees: no vertex at ${corner}`)
      }
    }
  }
})

test('random piles of turned boxes are closed before and after merging, and merging moves nothing', () => {
  // Not one of these twelve is a special case anyone thought of, which is
  // the point: boxes of any size, turned by any angle about the vertical,
  // overlapping however they fall, half of the piles with a hole cut
  // through. Corners of one box inside another, walls meeting at shallow
  // angles and creases sharing a cell all occur.
  const rng = createRng(5)
  const turnedBox = (size) =>
    translate([rng.range(-3, 3), rng.range(0, 3), rng.range(-3, 3)], rotateY(rng.range(0, Math.PI), box(size)))
  for (let pile = 0; pile < 12; pile++) {
    const boxes = []
    for (let n = 1 + Math.floor(rng.range(0, 4)); n > 0; n--) boxes.push(turnedBox([rng.range(1, 5), rng.range(1, 4), rng.range(1, 5)]))
    const tree = pile % 2 ? subtract(union(...boxes), turnedBox([rng.range(1, 3), rng.range(1, 3), rng.range(1, 3)])) : union(...boxes)

    const before = unsimplified(tree)
    const after = meshTree(tree)
    // "Closed" as the report means it: where two sheets share a cell, an
    // edge may be used by four triangles, but never left open.
    assert.equal(analyseMesh(before).openEdges, 0, `pile ${pile}`)
    assert.equal(analyseMesh(after).openEdges, 0, `pile ${pile}, merged`)
    assert.ok(Math.abs(signedVolume(after) - signedVolume(before)) < 1e-3, `pile ${pile}: merging changed the volume`)
    assert.ok(after.materials.length < before.materials.length / 5, `pile ${pile}: ${before.materials.length} triangles became ${after.materials.length}`)
    // A vertex is never worse placed than a soft one would be, which is
    // within a cell of the surface (measured over 150 such piles: 16 cm).
    assert.ok(farthestVertexFromSurface(tree, before) < DEFAULT_CELL_SIZE, `pile ${pile}: a vertex is a cell or more off the surface`)
    // The volume is that of the soft mesh plus the edges soft rounds off.
    const softVolume = signedVolume(soft(tree))
    assert.ok(signedVolume(before) > softVolume && signedVolume(before) < softVolume * 1.1, `pile ${pile}: volume ${signedVolume(before)}, soft ${softVolume}`)
  }
})

test('buildings end as the triangles their faces need, wherever they stand', () => {
  // A box turned about one axis of the grid, as a building or a ramp is: 12.
  for (const turn of [rotateX, rotateY, rotateZ]) {
    for (const degrees of [10, 30, 45, 77]) {
      const tree = translate([0.13, 2.02, -0.21], turn((degrees * Math.PI) / 180, box([3, 2, 2])))
      assert.equal(meshTree(tree).materials.length, 12, `a box turned ${degrees} degrees by ${turn.name}`)
    }
  }
  // Two stacked boxes are one box: the seam leaves nothing behind.
  for (const seam of [1, 1.125, 1.1]) {
    const lower = translate([0, seam / 2, 0], box([3, seam, 1]))
    const upper = translate([0, (seam + 2) / 2, 0], box([3, 2 - seam, 1]))
    assert.equal(meshTree(union(lower, upper)).materials.length, 12, `stacked boxes with the seam at ${seam}`)
  }
  // A wall with a window: front and back are frames of 8 triangles, plus 4
  // sides and 4 reveals of 2 each.
  const wall = subtract(translate([0, 1.5, 0], box([4, 3, 0.5])), translate([0.3, 1.6, 0], box([1.25, 1.25, 1.5])))
  assert.equal(meshTree(wall).materials.length, 32)
  // An L: floor and roof are 4 triangles each, and 6 walls of 2.
  const el = union(translate([0, 1.5, 0], box([6, 3, 2])), translate([-2, 1.5, 2], box([2, 3, 2])))
  assert.equal(meshTree(el).materials.length, 20)
  assert.equal(countOpenEdges(meshTree(el)), 0)
  // A box turned about all three axes keeps its bevels, so it is not 12,
  // but most of it is flat (1608 before, 154 after).
  const tumbled = translate([0.13, 2.02, -0.21], rotateX(0.5, rotateY(0.7, rotateZ(0.3, box([3, 2, 2])))))
  assert.ok(meshTree(tumbled).materials.length < unsimplified(tumbled).materials.length / 5)
  assert.equal(analyseMesh(meshTree(tumbled)).closed, true)
})

test('simplification never merges across a change of material', () => {
  const lower = translate([0, 0.5, 0], box([3, 1, 1], 'concrete.dark'))
  const upper = translate([0, 1.5, 0], box([3, 1, 1], 'paint.red'))
  const { positions, materials } = meshTree(union(lower, upper))
  // Each box keeps its 4 walls and its own end: 10 triangles each.
  assert.equal(materials.length, 20)
  // The line between them follows the grid (see "Materials" in the mesher's
  // header), which here is a quarter of a millimetre above the seam.
  const red = materialIndex('paint.red')
  for (let t = 0; t < materials.length; t++) {
    for (let n = 0; n < 3; n++) {
      const y = positions[t * 9 + n * 3 + 1]
      assert.ok(materials[t] === red ? y >= 1 - MILLIMETRE : y <= 1 + MILLIMETRE, `triangle ${t} crosses the line between the materials`)
    }
  }
})

test('the three demo assets are closed, face outward and are in one piece', () => {
  const baked = { boulder: bakeAsset(boulder), kiosk: bakeAsset(kiosk), 'lamp-post': bakeAsset(lampPost) }
  for (const [name, { mesh }] of Object.entries(baked)) {
    const report = analyseMesh(mesh)
    assert.equal(report.closed, true, name)
    assert.equal(report.pinchedEdges, 0, name)
    assert.equal(report.degenerateTriangles, 0, name)
    assert.equal(report.components, 1, name)
    assert.ok(report.signedVolume > 0, name)
    assert.equal(report.touchesGround, true, name)
  }

  // The kiosk is machined: every vertex on a face, corners where the code
  // put them, and a few hundred triangles where the grid makes 7120.
  const { mesh, tree } = baked.kiosk
  assert.ok(farthestVertexFromSurface(tree, mesh) < MICROMETRE)
  for (const corner of [[3, 4, 2.5], [-3, 4, -2.5], [2.5, 3.5, 2], [0.625, 2.4, 2.5], [-2.25, 1.125, 2], [3.25, 0.5, 2.75]]) {
    assert.ok(distanceToNearestVertex(mesh, corner) < CENTIMETRE, `kiosk: no vertex within 1 cm of ${corner}`)
  }
  assert.ok(mesh.materials.length < 400, `kiosk: ${mesh.materials.length} triangles`)

  // The boulder asks for a soft mesh and so keeps one facet per grid step;
  // the lamp post is sharp, so its box-shaped hood has its corners.
  assert.equal(baked.boulder.soft, true)
  assert.equal(baked.boulder.mesh.materials.length, soft(baked.boulder.tree).materials.length)
  assert.ok(distanceToNearestVertex(baked['lamp-post'].mesh, [1.05, 4.16, 0.13]) < 0.001)
})
