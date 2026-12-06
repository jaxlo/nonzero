// From a baked mesh to what the world shader draws: every vertex carries its
// face's normal, palette index and random byte, and its distances to the
// creases of its triangle, and the bytes are the same every time
// (client/world-geometry.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildWorldAttributes, buildCreases } from '../src/client/world-geometry.js'
import { DataUtils } from 'three'
import { boxMesh, joinMeshes, FACE } from './helpers/box-mesh.js'

/** The crease distances of triangle t's three corners, in metres, as [[d0, d1, d2] per corner]. */
const edgesOf = (edge, t) => [0, 1, 2].map((corner) => [0, 1, 2].map((k) => DataUtils.fromHalfFloat(edge[t * 9 + corner * 3 + k])))

/** The three vertices of triangle t as [nx, ny, nz, entry, random] each. */
function vertices({ normal, face }, t) {
  return [0, 1, 2].map((corner) => [
    ...normal.subarray(t * 9 + corner * 3, t * 9 + corner * 3 + 3),
    ...face.subarray(t * 6 + corner * 2, t * 6 + corner * 2 + 2),
  ])
}

test('one triangle becomes three vertices that all carry its normal and its palette index', () => {
  // Counter-clockwise seen from above, so it faces up.
  const mesh = { positions: new Float32Array([0, 1, 0, 0, 1, 2, 3, 1, 0]), materials: new Uint8Array([42]) }
  const attributes = buildWorldAttributes(mesh)
  assert.equal(attributes.position, mesh.positions, 'positions are used as they are, not copied')
  assert.ok(attributes.normal instanceof Int8Array && attributes.normal.length === 9)
  assert.ok(attributes.face instanceof Uint8Array && attributes.face.length === 6)
  const [a, b, c] = vertices(attributes, 0)
  assert.deepEqual(a.slice(0, 4), [0, 127, 0, 42])
  assert.deepEqual(b, a)
  assert.deepEqual(c, a)
})

test('the normals of a box point outward, at full length', () => {
  const attributes = buildWorldAttributes(boxMesh([-1, 0, -2], [3, 5, 4]))
  const expected = {
    [FACE.PLUS_X]: [127, 0, 0], [FACE.MINUS_X]: [-127, 0, 0],
    [FACE.PLUS_Y]: [0, 127, 0], [FACE.MINUS_Y]: [0, -127, 0],
    [FACE.PLUS_Z]: [0, 0, 127], [FACE.MINUS_Z]: [0, 0, -127],
  }
  for (let t = 0; t < 12; t++) {
    for (const vertex of vertices(attributes, t)) {
      assert.deepEqual(vertex.slice(0, 3), expected[vertex[3]], `triangle ${t}`)
    }
  }
})

test('a slanted face gets a unit normal rounded to bytes', () => {
  // A 3-4-5 slope: rises 3 over a run of 4 along x, so the normal is (-3, 4, 0) / 5.
  const mesh = { positions: new Float32Array([0, 0, 0, 0, 0, 1, 4, 3, 0]), materials: new Uint8Array([0]) }
  const [[nx, ny, nz]] = vertices(buildWorldAttributes(mesh), 0)
  assert.deepEqual([nx, ny, nz], [Math.round(-0.6 * 127), Math.round(0.8 * 127), 0])
})

test('the random byte belongs to the plane: the same within a flat face, different between faces', () => {
  const attributes = buildWorldAttributes(boxMesh([0, 0, 0], [2, 3, 4]))
  const randomOf = (t) => vertices(attributes, t).map((vertex) => vertex[4])
  const perFace = []
  for (let face = 0; face < 6; face++) {
    const [first, second] = [randomOf(face * 2), randomOf(face * 2 + 1)]
    assert.deepEqual(new Set([...first, ...second]).size, 1, `face ${face}: both triangles and all corners share one value`)
    perFace.push(first[0])
  }
  assert.ok(new Set(perFace).size >= 5, `six faces, values ${perFace}`)

  // The same wall cut into different triangles is still the same plane...
  const wall = (min, max) => vertices(buildWorldAttributes(boxMesh(min, max)), FACE.PLUS_X * 2)[0][4]
  assert.equal(wall([0, 0, 0], [2, 3, 4]), wall([1, -5, 2], [2, 9, 30]))
  // ...and the same wall a metre further on is another.
  assert.notEqual(wall([0, 0, 0], [2, 3, 4]), wall([0, 0, 0], [3, 3, 4]))
})

test('random bytes are spread over the whole range, not clustered', () => {
  // 200 parallel walls, 25 cm apart: only the plane's distance differs.
  const walls = joinMeshes(...Array.from({ length: 200 }, (_, i) => boxMesh([0, 0, 0], [0.25 * (i + 1), 1, 1], { skipFace: -1 })))
  const attributes = buildWorldAttributes(walls)
  const values = Array.from({ length: 200 }, (_, i) => attributes.face[(i * 12 + FACE.PLUS_X * 2) * 6 + 1])
  assert.ok(new Set(values).size > 100, `${new Set(values).size} different values in 200`)
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length
  assert.ok(mean > 100 && mean < 155, `mean ${mean}`)
  assert.ok(Math.min(...values) < 25 && Math.max(...values) > 230)
})

test('the same mesh always gives the same bytes, and the mesh is left alone', () => {
  const mesh = boxMesh([-1, 0, -2], [3, 5, 4])
  const before = { positions: Float32Array.from(mesh.positions), materials: Uint8Array.from(mesh.materials) }
  const first = buildWorldAttributes(mesh)
  const second = buildWorldAttributes(mesh)
  assert.deepEqual(first.normal, second.normal)
  assert.deepEqual(first.face, second.face)
  assert.equal(first.edge, undefined, 'the creases are built only when asked for (buildCreases)')
  assert.deepEqual(buildCreases(mesh), buildCreases(mesh))
  assert.deepEqual(mesh, before)
})

test('a triangle without area gets no normal instead of NaN, and an empty mesh is fine', () => {
  const mesh = { positions: new Float32Array([1, 1, 1, 1, 1, 1, 2, 2, 2]), materials: new Uint8Array([9]) }
  const attributes = buildWorldAttributes(mesh)
  assert.deepEqual([...attributes.normal], [0, 0, 0, 0, 0, 0, 0, 0, 0])
  assert.equal(attributes.face[0], 9)

  const empty = buildWorldAttributes({ positions: new Float32Array(0), materials: new Uint8Array(0) })
  assert.equal(empty.face.length, 0)
  assert.equal(empty.normal.length, 0)
})

test('positions that do not match the triangle count are refused', () => {
  assert.throws(() => buildWorldAttributes({ positions: new Float32Array(8), materials: new Uint8Array(1) }), /8 position numbers for 1 triangles/)
})

test('creases: the diagonal of a box face is not one, its twelve edges are, and the distance is the height over the edge', () => {
  // A 2 x 3 x 4 box: on the +X face (3 high, 4 deep) each triangle has two
  // outer edges and the diagonal it shares with its partner in the plane.
  const edge = buildCreases(boxMesh([0, 0, 0], [2, 3, 4]))
  assert.ok(edge instanceof Uint16Array && edge.length === 12 * 9)
  for (let t = 0; t < 12; t++) {
    const corners = edgesOf(edge, t)
    const creases = [0, 1, 2].filter((k) => corners[k][k] < 1000)
    assert.equal(creases.length, 2, `triangle ${t}: two outer edges, the diagonal is not a crease`)
    const diagonal = [0, 1, 2].find((k) => !creases.includes(k))
    for (const corner of corners) assert.equal(corner[diagonal], 1000, 'a non-crease is far at every corner')
    for (const k of creases) {
      // On the edge its distance is 0; at the opposite corner it is the
      // height over it, which on a right triangle is the other leg.
      for (const corner of [0, 1, 2]) if (corner !== k) assert.equal(corners[corner][k], 0)
      assert.ok([2, 3, 4].includes(corners[k][k]), `triangle ${t}, edge ${k}: ${corners[k][k]}`)
    }
  }
})

test('creases: an edge folded by 30 degrees or more is one, a gentler fold or a flat one is not', () => {
  // Two triangles sharing the edge (0,0,0)-(1,0,0): flat, then folded up by 90 degrees.
  const flat = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, -1, 1, 0, 0, 0, 0, 0, 1, 0, 1]), materials: new Uint8Array([0, 0]) }
  const folded = { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, -1, 1, 0, 0, 0, 0, 0, 1, 1, 0]), materials: new Uint8Array([0, 0]) }
  // Edge 2 of the first triangle is opposite corner 2: the shared edge.
  assert.equal(edgesOf(buildCreases(flat), 0)[2][2], 1000)
  assert.equal(edgesOf(buildCreases(folded), 0)[2][2], 1)
  // Folded by 20 degrees (a facet of a soft-meshed bush): not a crease; by 40: one.
  const fold = (degrees) => {
    const r = degrees * Math.PI / 180
    return { positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 0, -1, 1, 0, 0, 0, 0, 0, 1, Math.sin(r), Math.cos(r)]), materials: new Uint8Array([0, 0]) }
  }
  assert.equal(edgesOf(buildCreases(fold(20)), 0)[2][2], 1000)
  assert.equal(edgesOf(buildCreases(fold(40)), 0)[2][2], 1)
  // A T-junction counts as a crease (design.md D25 accepts the false line):
  // the same flat pair, the second triangle's edge split in two.
  const split = joinMeshes(
    { positions: flat.positions.slice(0, 9), materials: new Uint8Array([0]) },
    { positions: new Float32Array([0.5, 0, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0, 0.5, 0, 0, 1, 0, 1]), materials: new Uint8Array([0, 0]) },
  )
  assert.equal(edgesOf(buildCreases(split), 0)[2][2], 1)
})
