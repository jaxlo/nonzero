// analyseMesh has to tell a good mesh from the ways generated geometry goes
// wrong: floating parts, holes, inside-out winding, hovering above the ground.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyseMesh } from '../src/bake/report.js'
import { meshTree } from '../src/bake/mesher.js'
import { box, translate, union } from '../src/bake/sdf.js'
import { boxMesh, joinMeshes, FACE } from './helpers/box-mesh.js'

// A 2 m cube standing on the ground, centred on the origin.
const cube = () => boxMesh([-1, 0, -1], [1, 2, 1])

const near = (actual, expected, label) =>
  assert.ok(Math.abs(actual - expected) < 1e-5, `${label}: ${actual} is not close to ${expected}`)

test('a cube standing on the ground is one closed, outward-facing solid', () => {
  const r = analyseMesh(cube())
  assert.equal(r.triangles, 12)
  assert.deepEqual(r.bounds, { min: [-1, 0, -1], max: [1, 2, 1] })
  near(r.surfaceArea, 24, 'surface area')
  near(r.signedVolume, 8, 'volume')
  assert.equal(r.components, 1)
  assert.equal(r.degenerateTriangles, 0)
  assert.equal(r.closed, true)
  assert.equal(r.openEdges, 0)
  assert.equal(r.touchesGround, true)
})

test('two separate cubes are two components, each still closed', () => {
  const r = analyseMesh(joinMeshes(cube(), boxMesh([3, 0, -1], [4, 1, 0])))
  assert.equal(r.triangles, 24)
  assert.equal(r.components, 2)
  assert.equal(r.closed, true)
  near(r.signedVolume, 9, 'volume')
  assert.deepEqual(r.bounds, { min: [-1, 0, -1], max: [4, 2, 1] })
})

test('cubes that share only a corner count as connected', () => {
  const r = analyseMesh(joinMeshes(cube(), boxMesh([1, 2, 1], [2, 3, 2])))
  assert.equal(r.components, 1)
})

test('an inside-out cube has negative volume but is still closed', () => {
  const r = analyseMesh(boxMesh([-1, 0, -1], [1, 2, 1], { insideOut: true }))
  near(r.signedVolume, -8, 'volume')
  assert.equal(r.closed, true)
  assert.equal(r.components, 1)
})

test('a box without its lid is not closed: the four rim edges are open', () => {
  const r = analyseMesh(boxMesh([-1, 0, -1], [1, 2, 1], { skipFace: FACE.PLUS_Y }))
  assert.equal(r.triangles, 10)
  assert.equal(r.closed, false)
  assert.equal(r.openEdges, 4)
  assert.equal(r.components, 1)
})

test('two cubes that touch along an edge are closed: the shared edge is pinched, not open', () => {
  // The vertical edge at x = 1, z = 1 belongs to both cubes, so four
  // triangles meet there: two walk it upward and two downward. No hole.
  const r = analyseMesh(joinMeshes(cube(), boxMesh([1, 0, 1], [2, 2, 2])))
  assert.equal(r.closed, true)
  assert.equal(r.openEdges, 0)
  assert.equal(r.pinchedEdges, 1)
  assert.equal(r.components, 1)
  assert.equal(analyseMesh(cube()).pinchedEdges, 0)
})

test('the mesher output for two crates touching along an edge is reported as closed', () => {
  // The case that occurs in practice: the mesher has one vertex per grid
  // cell, so two sheets that pass through one cell are joined there, which
  // leaves edges shared by four triangles (src/bake/mesher.js). The mesh is
  // watertight all the same.
  const tree = union(translate([0, 0.5, 0], box([1, 1, 1])), translate([1, 0.5, 1], box([1, 1, 1])))
  const r = analyseMesh(meshTree(tree))
  assert.equal(r.closed, true)
  assert.equal(r.openEdges, 0)
  assert.ok(r.pinchedEdges > 0, 'the touching edge shows up as pinched')
  assert.ok(Math.abs(r.signedVolume - 2) < 1e-4, `volume of two 1 m crates: ${r.signedVolume}`)
})

test('one flipped triangle is not closed: its three edges are walked the same way twice', () => {
  const mesh = cube()
  // Swap the second and third corner of the first triangle.
  const second = mesh.positions.slice(3, 6)
  mesh.positions.copyWithin(3, 6, 9)
  mesh.positions.set(second, 6)
  const r = analyseMesh(mesh)
  assert.equal(r.closed, false)
  assert.equal(r.openEdges, 3)
})

test('a floating or buried mesh does not touch the ground', () => {
  assert.equal(analyseMesh(boxMesh([-1, 0.5, -1], [1, 2, 1])).touchesGround, false)
  assert.equal(analyseMesh(boxMesh([-1, -0.5, -1], [1, 2, 1])).touchesGround, false)
  // Within a few centimetres counts: a mesher does not land exactly on y = 0.
  assert.equal(analyseMesh(boxMesh([-1, 0.03, -1], [1, 2, 1])).touchesGround, true)
})

test('zero-area triangles are counted and do not break closedness', () => {
  const mesh = cube()
  // One triangle collapsed onto a cube corner, one squeezed onto a line.
  const collapsed = { positions: new Float32Array([1, 2, 1, 1, 2, 1, 1, 0, 1]), materials: new Uint8Array([0]) }
  const r = analyseMesh(joinMeshes(mesh, collapsed))
  assert.equal(r.degenerateTriangles, 1)
  assert.equal(r.closed, true)

  const sliver = { positions: new Float32Array([5, 0, 0, 6, 0, 0, 7, 0, 0]), materials: new Uint8Array([0]) }
  assert.equal(analyseMesh(sliver).degenerateTriangles, 1)
})

test('corners that differ by float noise are welded', () => {
  const mesh = cube()
  mesh.positions[0] += 1e-6 // nudge one corner of one triangle by a micrometre
  const r = analyseMesh(mesh)
  assert.equal(r.closed, true)
  assert.equal(r.components, 1)
})

test('an empty mesh gives an empty report instead of throwing', () => {
  const r = analyseMesh({ positions: new Float32Array(0), materials: new Uint8Array(0) })
  assert.deepEqual(r, {
    triangles: 0,
    bounds: null,
    surfaceArea: 0,
    components: 0,
    degenerateTriangles: 0,
    closed: false,
    openEdges: 0,
    pinchedEdges: 0,
    signedVolume: 0,
    touchesGround: false,
  })
})

test('arrays that do not describe whole triangles are rejected', () => {
  assert.throws(() => analyseMesh({ positions: new Float32Array(10), materials: new Uint8Array(1) }), /whole triangles/)
  assert.throws(() => analyseMesh({ positions: new Float32Array(18), materials: new Uint8Array(1) }), /whole triangles/)
})
