// A level: the static geometry players walk on, as a triangle mesh, in the
// form the physics world needs it.
//
// The bake writes the collision mesh of a scene to `<name>.col.bin` and its
// spawn points to `<name>.json` (design.md D9). The server reads the two files
// from disk and every client fetches the same two files, and both hand what
// they got to createLevel() below. The result goes to createPhysicsWorld()
// (shared/physics.js). It lives in shared/ because both sides must turn the
// same file into the same collider: prediction is only exact when the client
// sweeps its capsule through the very geometry the server uses.
//
// Welding
// -------
// A mesh file is a "triangle soup": nine numbers per triangle, every corner
// written out again for each triangle that uses it. Rapier's triangle mesh
// wants the other form: a list of distinct vertices, and three indices into it
// per triangle. So corners with the same coordinates are welded into one
// vertex. Two triangles that share an edge then also share two indices, and
// that is how Rapier knows they are neighbours (which it needs to treat the
// edge between two coplanar triangles as part of a flat surface and not as a
// ridge; see triangleMesh() in shared/physics.js).
//
// The rule is fixed, so that the same file gives the same arrays everywhere:
//   - two corners are the same vertex when all three coordinates are equal as
//     numbers (no tolerance: the bake writes a shared corner with the same
//     bits each time, and a tolerance would make the result depend on the
//     order of the triangles);
//   - vertices are numbered in order of first appearance in the file;
//   - a triangle that uses a vertex twice after welding has no area and is
//     dropped; the others keep their order.
//
// The hash
// --------
// `hash` is a fingerprint of the welded arrays, as eight hex digits. The
// server puts the level's name and hash into the welcome message and the
// client compares them with its own (client/main.js): a client that fetched a
// stale file, or fell back to the flat floor when the server did not, is told
// so at once instead of being corrected every tick. It is FNV-1a, a
// 32-bit hash of a dozen lines that runs the same in Node and in a browser
// (the browser's built-in SHA-256 is asynchronous and missing on plain-http
// pages). It guards against a mix-up, not against an attacker: a client that
// lies about its level only breaks its own prediction, because the server
// never trusts a client's positions anyway.
//
// A level that is not a mesh (the flat floor, a box level in a test; see
// shared/physics.js) is identified the same way, by a name and a fixed word
// in place of the hash, so the comparison needs no special case.

import { PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS, CHARACTER_SKIN } from './constants.js'

/**
 * @typedef {object} MeshLevel
 * @property {string} name
 * @property {string} hash             fingerprint of `vertices` and `indices`
 * @property {Float32Array} vertices   x, y, z per vertex
 * @property {Uint32Array} indices     three vertex numbers per triangle
 * @property {{x:number, y:number, z:number, yaw:number}[]} spawns  where players appear; y is the height of the ground (the feet)
 * @property {{ min:number[], max:number[] }} bounds  the box around all vertices
 */

/**
 * Weld a triangle soup into vertices and indices. The header gives the rule.
 *
 * @param {Float32Array} positions  nine numbers per triangle
 * @returns {{ vertices: Float32Array, indices: Uint32Array }}
 */
export function weldTriangles(positions) {
  const numberOf = new Map() // "x,y,z" -> vertex number
  const vertices = []
  const indices = []
  for (let t = 0; t < positions.length; t += 9) {
    const corner = [0, 0, 0]
    for (let c = 0; c < 3; c++) {
      const x = positions[t + c * 3]
      const y = positions[t + c * 3 + 1]
      const z = positions[t + c * 3 + 2]
      // A number's decimal form names it exactly (JavaScript prints enough
      // digits to tell any two numbers apart), with one exception that is
      // wanted here: -0 and 0 both print as "0", and they are the same place.
      const key = `${x},${y},${z}`
      let number = numberOf.get(key)
      if (number === undefined) {
        number = vertices.length / 3
        numberOf.set(key, number)
        vertices.push(x, y, z)
      }
      corner[c] = number
    }
    if (corner[0] === corner[1] || corner[1] === corner[2] || corner[2] === corner[0]) continue
    indices.push(corner[0], corner[1], corner[2])
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) }
}

/**
 * FNV-1a over the bytes of 32-bit words, least significant byte first, so the
 * result does not depend on the byte order of the machine.
 */
function fnv1a(hash, words) {
  for (let i = 0; i < words.length; i++) {
    const word = words[i]
    for (let shift = 0; shift < 32; shift += 8) {
      hash = Math.imul(hash ^ ((word >>> shift) & 0xff), 0x01000193) // the 32-bit FNV prime
    }
  }
  return hash >>> 0
}

function hashGeometry(vertices, indices) {
  // The vertices are hashed by their bit patterns: the same buffer seen as
  // unsigned integers. 0x811c9dc5 is FNV's standard starting value.
  const bits = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length)
  return fnv1a(fnv1a(0x811c9dc5, bits), indices).toString(16).padStart(8, '0')
}

/**
 * Build a level from the contents of a scene's collision files.
 *
 * @param {object} scene
 * @param {string} scene.name
 * @param {{ positions: Float32Array }} scene.mesh  the decoded `<name>.col.bin` (shared/mesh-format.js)
 * @param {{x:number, y:number, z:number, yaw?:number}[]} [scene.spawns]  the `spawns` of `<name>.json`
 * @returns {MeshLevel}
 */
export function createLevel({ name, mesh, spawns = [] }) {
  const { vertices, indices } = weldTriangles(mesh.positions)
  if (indices.length === 0) throw new Error(`level "${name}": the collision mesh has no triangles`)

  const min = [Infinity, Infinity, Infinity]
  const max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < vertices.length; i++) {
    if (!Number.isFinite(vertices[i])) throw new Error(`level "${name}": the collision mesh contains a coordinate that is not a number`)
    min[i % 3] = Math.min(min[i % 3], vertices[i])
    max[i % 3] = Math.max(max[i % 3], vertices[i])
  }

  if (!Array.isArray(spawns)) throw new Error(`level "${name}": spawns must be a list`)
  for (const s of spawns) {
    if (![s?.x, s?.y, s?.z].every(Number.isFinite)) throw new Error(`level "${name}": a spawn point needs numeric x, y and z`)
  }

  return {
    name,
    hash: hashGeometry(vertices, indices),
    vertices,
    indices,
    spawns: spawns.map((s) => ({ x: s.x, y: s.y, z: s.z, yaw: Number.isFinite(s.yaw) ? s.yaw : 0 })),
    bounds: { min, max },
  }
}

/**
 * Where a character's body goes for a level spawn point. A spawn point gives
 * the height of the ground, where the player's feet are; a character's
 * position is the centre of its capsule, which stands half a capsule plus the
 * hover gap above the ground (shared/movement.js). Placed there with no
 * velocity the player is standing from the first tick. The spawn's `yaw`
 * (0 when it has none) is passed along: it is the way the player faces when
 * it arrives, which the client starts its input from (design.md section 6:
 * the Sump's players spawn in a ring facing the Root).
 *
 * @param {{x:number, y:number, z:number, yaw?:number}} spawn
 * @returns {{x:number, y:number, z:number, yaw:number}}
 */
export function spawnToCharacterPosition(spawn) {
  return { x: spawn.x, y: spawn.y + PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN, z: spawn.z, yaw: spawn.yaw ?? 0 }
}

/**
 * Compare the level a server announced in its welcome message with the level
 * this client built its world from.
 *
 * @param {{name?:string, hash?:string} | undefined} announced  `level` of the welcome message
 * @param {{name?:string, hash?:string}} own
 * @returns {string | null} null when they are the same level, otherwise a
 *   sentence that says what differs, for the HUD and the console
 */
export function levelMismatch(announced, own) {
  if (announced?.name === own.name && announced?.hash === own.hash) return null
  return `LEVEL MISMATCH: the server runs "${announced?.name}" (${announced?.hash}), this page has "${own.name}" (${own.hash})`
}
