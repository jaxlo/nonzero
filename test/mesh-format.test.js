// The binary mesh file: what goes in comes out, and anything that is not a
// valid file is refused with a message instead of being drawn as garbage.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MESH_VERSION, decodeMesh, encodeMesh } from '../src/shared/mesh-format.js'

const twoTriangles = () => ({
  positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, -1.5, 2.25, 1e-3, 3, 4, 5, 1 / 3, -7, 1e6]),
  materials: new Uint8Array([7, 255]),
})

test('a mesh survives encoding and decoding unchanged', () => {
  const mesh = twoTriangles()
  const decoded = decodeMesh(encodeMesh(mesh))
  assert.deepEqual(decoded.positions, mesh.positions)
  assert.deepEqual(decoded.materials, mesh.materials)
})

test('the layout is the documented one: magic, version, count, positions, materials', () => {
  const bytes = encodeMesh(twoTriangles())
  assert.ok(bytes instanceof Uint8Array)
  assert.equal(bytes.length, 12 + 2 * 36 + 2)
  assert.equal(String.fromCharCode(...bytes.subarray(0, 4)), 'NZMH')
  const view = new DataView(bytes.buffer)
  assert.equal(view.getUint32(4, true), MESH_VERSION)
  assert.equal(view.getUint32(8, true), 2)
  assert.equal(view.getFloat32(12 + 3 * 4, true), 1, 'the fourth position number, little-endian')
  assert.deepEqual([...bytes.subarray(12 + 72)], [7, 255])
})

test('decoding accepts an ArrayBuffer (what fetch gives the client) and a Node Buffer (what readFile gives the bake)', () => {
  const mesh = twoTriangles()
  const bytes = encodeMesh(mesh)
  assert.deepEqual(decodeMesh(bytes.buffer).positions, mesh.positions)
  // A Buffer is usually a window into a larger shared block of memory, so this
  // also checks that offsets are taken from the view and not from that block.
  const fromBuffer = decodeMesh(Buffer.concat([Buffer.from('padding'), Buffer.from(bytes)]).subarray(7))
  assert.deepEqual(fromBuffer.positions, mesh.positions)
  assert.deepEqual(fromBuffer.materials, mesh.materials)
  assert.equal(fromBuffer.materials.constructor, Uint8Array, 'a plain typed array, not a view of the file')
})

test('an empty mesh is valid', () => {
  const decoded = decodeMesh(encodeMesh({ positions: new Float32Array(0), materials: new Uint8Array(0) }))
  assert.equal(decoded.positions.length, 0)
  assert.equal(decoded.materials.length, 0)
})

test('files that are not meshes are refused with a reason', () => {
  const good = encodeMesh(twoTriangles())
  assert.throws(() => decodeMesh(new TextEncoder().encode('<!doctype html><html>not found</html>')), /wrong magic number/)
  assert.throws(() => decodeMesh(new Uint8Array(3)), /wrong magic number/)

  const stale = good.slice()
  new DataView(stale.buffer).setUint32(4, MESH_VERSION + 1, true)
  assert.throws(() => decodeMesh(stale), /version 2 but this code reads version 1.*npm run bake/)

  assert.throws(() => decodeMesh(good.subarray(0, good.length - 1)), /truncated or corrupt/)
  assert.throws(() => decodeMesh(new Uint8Array([...good, 0])), /truncated or corrupt/)
})

test('encoding refuses a mesh whose two arrays disagree about the triangle count', () => {
  assert.throws(
    () => encodeMesh({ positions: new Float32Array(9), materials: new Uint8Array(2) }),
    /9 position numbers for 2 triangles; expected 18/
  )
})
