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
//
// Ladders
// -------
// A level also carries its ladders (design.md D28), from the `ladders` of
// `<name>.json`: { name, at: [x, y, z], yaw, width, height } in world metres.
// `at` is the foot, the middle of the bottom rung line at the height of the
// floor the climb starts from; `yaw` is the way a climber FACES (toward the
// rungs and the wall); `height` reaches from `at` to the floor the ladder
// delivers onto. Being on a ladder is not something a player remembers: it is
// ladderAt(ladders, position), a function of where the capsule is, as
// "standing" is a function of the vertical velocity. So the ladders change
// how a position moves, exactly like the triangles do, and they are part of
// the hash: a client with other ladders than the server is told LEVEL
// MISMATCH instead of being corrected on every rung.

import {
  PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS, CHARACTER_SKIN, LADDER_REACH, LADDER_PAST_RUNGS, LADDER_OVER_TOP,
} from './constants.js'
import { getBasis } from './orientation.js'

const STANDING_CENTRE = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN

/**
 * @typedef {object} MeshLevel
 * @property {string} name
 * @property {string} hash             fingerprint of `vertices` and `indices`
 * @property {Float32Array} vertices   x, y, z per vertex
 * @property {Uint32Array} indices     three vertex numbers per triangle
 * @property {{x:number, y:number, z:number, yaw:number}[]} spawns  where players appear; y is the height of the ground (the feet)
 * @property {Ladder[]} ladders  the climbable ladders (see "Ladders")
 * @property {{ min:number[], max:number[] }} bounds  the box around all vertices
 * @property {{ [name:string]: {x:number, y:number, z:number} }} points  the scene's named places; only the
 *   server reads one ('ball-spot', server/ball.js), and since none moves a player they are not in the hash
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

function hashLevel(vertices, indices, ladders) {
  // The vertices are hashed by their bit patterns: the same buffer seen as
  // unsigned integers. 0x811c9dc5 is FNV's standard starting value. The
  // ladders' numbers follow as 64-bit floats, the same way; with no ladders
  // nothing is added, so a level without them keeps the hash it had before
  // there were ladders. Their names do not move anybody and are left out.
  const bits = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length)
  const numbers = new Float64Array(ladders.flatMap(({ at, yaw, width, height }) => [...at, yaw, width, height]))
  return fnv1a(fnv1a(fnv1a(0x811c9dc5, bits), indices), new Uint32Array(numbers.buffer)).toString(16).padStart(8, '0')
}

/**
 * @typedef {object} Ladder
 * @property {string} name
 * @property {number[]} at      [x, y, z] of the foot
 * @property {number} yaw       the way a climber faces
 * @property {number} width     across the ladder
 * @property {number} height    from the foot to the top exit's floor
 * @property {true} [nowhere]   there is no floor at the top (only drawing
 *                              reads it: client/avatars.js keeps a climber
 *                              hanging at the top in the climb clip; it is
 *                              not in the hash, since it moves nobody)
 */

/**
 * The ladders of a scene's JSON, checked: each needs a numeric foot, yaw,
 * and a width and height above 0. Throws a sentence otherwise.
 */
function readLadders(name, ladders) {
  if (!Array.isArray(ladders)) throw new Error(`level "${name}": ladders must be a list`)
  return ladders.map((l) => {
    const good = Array.isArray(l?.at) && l.at.length === 3 && [...l.at, l.yaw].every(Number.isFinite) && l.width > 0 && l.height > 0
    if (!good) throw new Error(`level "${name}": a ladder needs at: [x, y, z], yaw, and width and height above 0`)
    return { name: String(l.name ?? ''), at: [...l.at], yaw: l.yaw, width: l.width, height: l.height, ...(l.nowhere === true && { nowhere: true }) }
  })
}

/**
 * The ladder whose climb volume holds a capsule centred at `position`, or
 * null. The volume (design.md D28) is `width` wide, from the foot up to
 * `height` (and LADDER_OVER_TOP) above it, and reaches LADDER_REACH from the rungs back toward the
 * climber and LADDER_PAST_RUNGS past them toward the wall. What is measured
 * against it is the middle of the capsule across, and the FEET up and down
 * (the centre less a standing capsule's height), from the foot to
 * LADDER_OVER_TOP above `height`, the band where a climber is carried off
 * the top. A player standing on the floor at the foot is on the ladder, and
 * so is one standing on the very edge of the floor at the top, centre over
 * the rungs; one a step further onto that floor is not. The feet may be
 * CHARACTER_SKIN below the foot: a standing player hovers within
 * millimetres of the floor, on either side of it.
 *
 * Pure, and cheap for a ladder far away (two subtractions). Movement calls
 * it for every player every tick (shared/movement.js), and the client can
 * call it to draw a remote player climbing, since it has the same level.
 *
 * @param {Ladder[]} ladders
 * @param {{x:number, y:number, z:number}} position  the capsule's centre
 * @returns {Ladder | null}
 */
export function ladderAt(ladders, position) {
  for (const ladder of ladders) {
    const [ax, ay, az] = ladder.at
    const feet = position.y - STANDING_CENTRE - ay
    if (feet < -CHARACTER_SKIN || feet > ladder.height + LADDER_OVER_TOP) continue
    const dx = position.x - ax
    const dz = position.z - az
    const reach = LADDER_REACH + ladder.width / 2
    if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue
    const { forward, right } = getBasis(ladder.yaw)
    const ahead = dx * forward.x + dz * forward.z // toward the wall; the rungs are at 0
    const across = dx * right.x + dz * right.z
    if (ahead >= -LADDER_REACH && ahead <= LADDER_PAST_RUNGS && Math.abs(across) <= ladder.width / 2) return ladder
  }
  return null
}

/**
 * Build a level from the contents of a scene's collision files.
 *
 * @param {object} scene
 * @param {string} scene.name
 * @param {{ positions: Float32Array }} scene.mesh  the decoded `<name>.col.bin` (shared/mesh-format.js)
 * @param {{x:number, y:number, z:number, yaw?:number}[]} [scene.spawns]  the `spawns` of `<name>.json`
 * @param {Ladder[]} [scene.ladders]  the `ladders` of `<name>.json`
 * @param {object} [scene.points]  the `points` of `<name>.json`
 * @returns {MeshLevel}
 */
export function createLevel({ name, mesh, spawns = [], ladders = [], points = {} }) {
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

  const checkedLadders = readLadders(name, ladders)

  return {
    name,
    hash: hashLevel(vertices, indices, checkedLadders),
    vertices,
    indices,
    spawns: spawns.map((s) => ({ x: s.x, y: s.y, z: s.z, yaw: Number.isFinite(s.yaw) ? s.yaw : 0 })),
    ladders: checkedLadders,
    points,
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
  return { x: spawn.x, y: spawn.y + STANDING_CENTRE, z: spawn.z, yaw: spawn.yaw ?? 0 }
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
