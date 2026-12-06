// shared/level.js: welding a triangle soup, the level's fingerprint, and the
// conversion of a spawn point to a character position. How a character moves
// on a mesh level is covered by test/character.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { weldTriangles, createLevel, spawnToCharacterPosition, levelMismatch } from '../src/shared/level.js'
import { FLAT_FLOOR } from '../src/shared/physics.js'
import { encodeMesh, decodeMesh } from '../src/shared/mesh-format.js'
import { PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS, CHARACTER_SKIN } from '../src/shared/constants.js'
import { boxesToMesh } from './helpers/mesh-level.js'

// A unit square in the ground plane as two triangles that share the diagonal
// from (0,0,0) to (1,0,1).
const SQUARE = new Float32Array([
  0, 0, 0, 1, 0, 1, 1, 0, 0,
  0, 0, 0, 0, 0, 1, 1, 0, 1,
])
const mesh = (positions) => ({ positions, materials: new Uint8Array(positions.length / 9) })

test('welding numbers vertices in order of first appearance and reuses a corner that was seen before', () => {
  const { vertices, indices } = weldTriangles(SQUARE)
  assert.deepEqual([...vertices], [0, 0, 0, 1, 0, 1, 1, 0, 0, 0, 0, 1])
  assert.deepEqual([...indices], [0, 1, 2, 0, 3, 1], 'the two triangles share vertices 0 and 1: an edge')
})

test('welding treats -0 and 0 as the same place and drops a triangle without area', () => {
  const soup = new Float32Array([
    0, 0, 0, 1, 0, 1, 1, 0, 0,
    -0, 0, -0, 0, 0, 1, 1, 0, 1, // the first corner again, written with negative zeros
    0, 0, 0, 0, 0, 0, 1, 0, 1,   // two corners in the same place
  ])
  const { vertices, indices } = weldTriangles(soup)
  assert.equal(vertices.length / 3, 4)
  assert.deepEqual([...indices], [0, 1, 2, 0, 3, 1])
})

test('welding a closed box leaves eight vertices and twelve triangles', () => {
  const { vertices, indices } = weldTriangles(boxesToMesh([{ halfExtents: [1, 2, 3], position: [4, 5, 6] }]).positions)
  assert.equal(vertices.length / 3, 8)
  assert.equal(indices.length / 3, 12)
})

test('a level carries its name, the welded mesh, its bounds and its spawn points', () => {
  const level = createLevel({
    name: 'yard',
    mesh: boxesToMesh([{ halfExtents: [20, 0.5, 10], position: [1, -0.5, 2] }]),
    spawns: [{ x: 1, y: 0, z: 2, yaw: 1.5 }, { x: -3, y: 0, z: 4 }],
  })
  assert.equal(level.name, 'yard')
  assert.equal(level.vertices.length / 3, 8)
  assert.equal(level.indices.length / 3, 12)
  assert.deepEqual(level.bounds, { min: [-19, -1, -8], max: [21, 0, 12] })
  assert.deepEqual(level.spawns, [{ x: 1, y: 0, z: 2, yaw: 1.5 }, { x: -3, y: 0, z: 4, yaw: 0 }], 'a missing yaw is 0')
  assert.deepEqual(createLevel({ name: 'bare', mesh: mesh(SQUARE) }).spawns, [], 'spawns are optional')
})

test('the hash is the same for the same geometry and changes with any vertex or triangle', () => {
  const hash = (positions) => createLevel({ name: 'x', mesh: mesh(positions) }).hash
  const original = hash(SQUARE)
  assert.match(original, /^[0-9a-f]{8}$/)
  assert.equal(hash(Float32Array.from(SQUARE)), original, 'a copy of the same numbers')

  // The smallest possible change to one coordinate: the next float32 after 1.
  const nudged = Float32Array.from(SQUARE)
  nudged[3] = 1 + 2 ** -23
  assert.notEqual(hash(nudged), original, 'one coordinate moved by one bit')

  // The same two triangles in the other order: the same surface, but not the
  // same arrays, and Rapier is only guaranteed to answer alike for the same arrays.
  const swapped = new Float32Array([...SQUARE.subarray(9), ...SQUARE.subarray(0, 9)])
  assert.notEqual(hash(swapped), original, 'triangle order')

  assert.equal(createLevel({ name: 'another name', mesh: mesh(SQUARE) }).hash, original, 'the name is not part of the hash')
})

test('a level built from a mesh file has the hash of the level built from the mesh in memory', () => {
  // What the server and the client really do: decode `<name>.col.bin`. The
  // file stores 32-bit floats, and so does the mesh, so nothing is rounded.
  const inMemory = boxesToMesh([{ halfExtents: [3, 0.1, 3], position: [0.1, -0.1, 0.3], rotation: { x: Math.sin(0.2), y: 0, z: 0, w: Math.cos(0.2) } }])
  const fromFile = decodeMesh(encodeMesh(inMemory))
  assert.equal(createLevel({ name: 'x', mesh: fromFile }).hash, createLevel({ name: 'x', mesh: inMemory }).hash)
})

test('a mesh without triangles, a coordinate that is not a number and a broken spawn list are refused', () => {
  assert.throws(() => createLevel({ name: 'empty', mesh: mesh(new Float32Array(0)) }), /no triangles/)
  const broken = Float32Array.from(SQUARE)
  broken[4] = NaN
  assert.throws(() => createLevel({ name: 'nan', mesh: mesh(broken) }), /not a number/)
  assert.throws(() => createLevel({ name: 'x', mesh: mesh(SQUARE), spawns: [{ x: 0, z: 0 }] }), /spawn point/)
  assert.throws(() => createLevel({ name: 'x', mesh: mesh(SQUARE), spawns: 'here' }), /spawns must be a list/)
})

test('a spawn point is where the feet are; the character goes half a capsule and the hover gap above it', () => {
  const standing = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN
  assert.deepEqual(spawnToCharacterPosition({ x: 3, y: 1.5, z: -2, yaw: 1 }), { x: 3, y: 1.5 + standing, z: -2, yaw: 1 })
})

test('a client is told when its level is not the one the server announced', () => {
  const yard = createLevel({ name: 'testyard', mesh: mesh(SQUARE) })
  assert.equal(levelMismatch({ name: yard.name, hash: yard.hash }, yard), null, 'the same level')
  assert.equal(levelMismatch({ name: FLAT_FLOOR.name, hash: FLAT_FLOOR.hash }, FLAT_FLOOR), null, 'both on the flat floor')

  const stale = levelMismatch({ name: 'testyard', hash: '00000000' }, yard)
  assert.match(stale, /LEVEL MISMATCH/)
  assert.ok(stale.includes('00000000') && stale.includes(yard.hash), `names both hashes: ${stale}`)

  // The page fell back to the flat floor and the server did not.
  assert.match(levelMismatch({ name: yard.name, hash: yard.hash }, FLAT_FLOOR), /"testyard".*"flat-floor"/)
  // A server from before the welcome named its level.
  assert.match(levelMismatch(undefined, yard), /LEVEL MISMATCH/)
})
