// The surface-nets mesher: its output is a closed surface that faces
// outward, lies on the shape, carries the right materials, and is the same
// every time.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_CELL_SIZE, meshTree } from '../src/bake/mesher.js'
import { materialIndex } from '../src/bake/palette.js'
import { box, custom, distanceAt, halfSpace, sphere, subtract, translate, union } from '../src/bake/sdf.js'
import { countOpenEdges, signedVolume } from './helpers/mesh-topology.js'

// Positions are 32-bit floats, so "exactly at" means "within this of".
const MICROMETRE = 1e-6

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
  }
})

test('triangles face outward: the enclosed volume is positive and close to the true volume', () => {
  for (const [name, { tree, volume }] of Object.entries(shapes)) {
    const measured = signedVolume(meshTree(tree))
    // Surface nets shaves corners and edges, so the mesh is always a little
    // smaller than the shape; at 25 cm on shapes this small, up to a fifth.
    assert.ok(measured > volume * 0.8 && measured <= volume, `${name}: volume ${measured}, true volume ${volume}`)
  }
})

test('a finer grid gets closer to the true shape and costs more triangles', () => {
  const coarse = meshTree(sphere(1), { cellSize: 0.25 })
  const fine = meshTree(sphere(1), { cellSize: 0.1 })
  const trueVolume = (4 / 3) * Math.PI
  assert.ok(trueVolume - signedVolume(fine) < (trueVolume - signedVolume(coarse)) / 2)
  assert.ok(fine.materials.length > coarse.materials.length * 4)
})

test('vertices lie on the surface, within a fraction of a cell', () => {
  const tree = shapes.sphere.tree
  const { positions } = meshTree(tree)
  for (let i = 0; i < positions.length; i += 3) {
    const d = distanceAt(tree, positions[i], positions[i + 1], positions[i + 2])
    assert.ok(Math.abs(d) < 0.25 / 4, `vertex ${i / 3} is ${d} m off the sphere`)
  }
})

test('flat faces come out flat, and where they were written', () => {
  const { positions } = meshTree(box([2, 1, 3]))
  let onTop = 0
  for (let i = 0; i < positions.length; i += 3) {
    assert.ok(positions[i + 1] < 0.5 + MICROMETRE, 'nothing pokes above the top face')
    if (Math.abs(positions[i + 1] - 0.5) < MICROMETRE) onTop++
  }
  assert.ok(onTop > 50, 'and the top face is made of vertices at y = 0.5')
})

test('boxes that touch come out as one solid: the same mesh as a single box', () => {
  // A 2 m wall made of two boxes that meet at height `seam` must leave no
  // groove there. Three seams, each of which catches a different mistake
  // (see the mesher's header): on a round number; on a half-multiple of the
  // cell, where a grid point would sit exactly on the seam without the
  // nudge; and just below a row of grid points, whose distances are then
  // dominated by the seam, which is what plain interpolation gets wrong.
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
  // The crossing search stops at pieces 1/64 of a cell long; allow two of them.
  const tolerance = 0.25 / 32

  const single = meshTree(translate([0, 1, 0], box([3, 2, 1])))
  for (const seam of [1, 1.125, 1.1]) {
    const lower = translate([0, seam / 2, 0], box([3, seam, 1]))
    const upper = translate([0, (seam + 2) / 2, 0], box([3, 2 - seam, 1]))
    const stacked = meshTree(union(lower, upper))
    assert.equal(stacked.materials.length, single.materials.length, `seam at ${seam}: same number of triangles`)
    assert.ok(farthestFromAny(vertexSet(stacked), vertexSet(single)) <= tolerance, `seam at ${seam}: a vertex is out of place`)
    assert.ok(farthestFromAny(vertexSet(single), vertexSet(stacked)) <= tolerance, `seam at ${seam}: a vertex is missing`)
    assert.equal(countOpenEdges(stacked), 0)
  }
})

test('a pocket cut exactly flush with a face is open, with no skin over its mouth', () => {
  // The cutter ends on the front face instead of poking through it. Again a
  // round number and a half-multiple of the cell for the face it ends on.
  for (const front of [1, 1.125]) {
    const tree = subtract(box([2, 2, front * 2]), translate([0, 0, front - 0.5], box([1, 1, 1])))
    const { positions } = meshTree(tree)
    let onFloor = 0
    for (let i = 0; i < positions.length; i += 3) {
      const [x, y, z] = positions.subarray(i, i + 3)
      if (Math.abs(x) > 0.3 || Math.abs(y) > 0.3) continue // only what lies behind the middle of the mouth
      assert.ok(z < front - 0.5, `front at ${front}: a vertex at z = ${z} covers the mouth of the pocket`)
      if (Math.abs(z - (front - 1)) < MICROMETRE) onFloor++
    }
    assert.ok(onFloor > 0, `front at ${front}: the pocket has a floor 1 m in`)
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
    const { positions, materials } = meshTree(union(lower, upper))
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
  const a = meshTree(build())
  const b = meshTree(build())
  assert.deepEqual(a.positions, b.positions)
  assert.deepEqual(a.materials, b.materials)
})

test('the grid is anchored to the origin, so growing a shape at one end leaves the other end alone', () => {
  const short = meshTree(translate([1, 0, 0], box([2, 1, 1])))
  const long = meshTree(translate([3, 0, 0], box([6, 1, 1])))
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
