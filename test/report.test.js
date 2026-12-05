// analyseMesh has to tell a good mesh from the ways generated geometry goes
// wrong: floating parts, holes, inside-out winding, hovering above the ground.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyseMesh } from '../src/bake/report.js'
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
    signedVolume: 0,
    touchesGround: false,
  })
})

test('arrays that do not describe whole triangles are rejected', () => {
  assert.throws(() => analyseMesh({ positions: new Float32Array(10), materials: new Uint8Array(1) }), /whole triangles/)
  assert.throws(() => analyseMesh({ positions: new Float32Array(18), materials: new Uint8Array(1) }), /whole triangles/)
})
