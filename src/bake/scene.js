// One scene, from its data to the two meshes the game loads.
//
// An asset says what a lamp IS; a scene says where the lamps ARE (design.md
// A5). A scene module (scenes/<name>.js) default-exports plain data:
//
//   export default {
//     name: 'testyard',                       // the file's name
//     placements: [
//       { asset: 'kiosk', at: [-11, 0, -10], yaw: Math.PI / 4 },
//       { asset: 'boulder', at: [4, 0, -3.5], params: { size: 2 }, seed: 7 },
//     ],
//     spawns: [{ x: 0, y: 0, z: 3, yaw: 0 }],             // where players appear
//     ladders: [{ name: 'roof', at: [15, 0, -5.22], yaw: 0, width: 0.8, height: 3 }],
//     points: { doorway: { x: 0, y: 0, z: 12 } },         // named places
//     cameraViews: [{ name: 'overview', position: [0, 30, -32], target: [0, 0, 0] }],
//   }
//
// - `asset` is the name of a module in assets/. `at` is where the asset's
//   origin goes, in metres. `yaw` (radians, default 0) turns it about +Y by
//   the project's convention (src/shared/orientation.js): what faces +Z in
//   the asset faces (sin yaw, 0, cos yaw) in the scene. `params` and `seed`
//   are handed to the asset's build() (defaults: {} and DEFAULT_SEED).
// - A spawn's y is the height of the GROUND there, where the feet go, not the
//   centre of the capsule.
// - cameraViews are places to look at the scene from: `position` is the eye,
//   `target` the point it looks at.
// - ladders are the climbable volumes of design.md D28 (the drawn ladder is
//   an ordinary placement; this says where it can be climbed). `at` is the
//   foot: the middle of the bottom rung line, at the height of the floor the
//   climb starts from. `yaw` is the way a climber FACES (toward the rungs
//   and the wall). `width` is across the ladder (about 0.8), `height` from
//   `at` up to the floor the ladder delivers onto (or, with `nowhere: true`,
//   to its top rung: a ladder with no floor at the top). src/shared/level.js
//   describes the volume; the bake passes the ladders to <name>.json as
//   they are written.
//
// This file turns that into ONE visual mesh and ONE collision mesh, both in
// world space (design.md D10: one buffer, one draw; D9 and CLAUDE.md: the
// level must be a single collider). Like asset.js it touches no files; the
// script (scripts/bake.mjs) loads the modules, keeps the cache and writes the
// output. And like asset.js it works in two steps, cheap then expensive:
//
//   const built = buildScene(scene, assets)   // runs every build(); gives built.hash
//   const baked = meshScene(built)            // meshes, moves and merges
//   baked.mesh, baked.collision               // the two meshes
//   baked.info                                // what goes into <name>.json
//   baked.warnings                            // sentences for the author
//   checkScene(scene, baked)                  // problems that must stop the bake
//
// `assets` is an object from asset name to the default export of its module.
//
// Each distinct (asset, params, seed) is built and meshed once, however many
// times it is placed; the copies are the same triangles moved.
//
// The order of triangles
// ----------------------
// It is the same on every run: placements in the order the scene lists them,
// and within one asset the order the mesher gave. The visual mesh is then
// sorted into square CHUNKS on the ground plane, and `info.chunks` records
// which run of triangles belongs to each and the box around them. The file
// stays one mesh and can be drawn in one call; a client that wants to skip
// what is behind the camera can later draw only some of the runs, without a
// new file format (design.md D10, "cheap mitigation"). The collision mesh is
// left in placement order; physics builds its own search tree.
//
// The checks
// ----------
// A scene is written without seeing it, like an asset, so the bake checks
// what can be checked (design.md A5). Each check is a function that returns a
// list of problems as sentences; an empty list means it passed.
//
//   checkPlacements   every placement names an asset that exists, and says where
//   checkSpawns       every spawn stands on the collision mesh with room for a player
//   checkLadders      every ladder's foot stands on the collision mesh, and its
//                     top exit is a floor with room for a player (unless it
//                     says it leads nowhere)
//   checkBounds       no spawn, named point or camera target lies outside the scene,
//                     and every position in the scene's data is three numbers
//   checkBudget       the triangle counts are within the budgets below
//
// The first three stop the bake. The budget is a warning: too many triangles
// is slow, not wrong.

import { createHash } from 'node:crypto'
import { CHARACTER_SKIN, CHARACTER_STEP_HEIGHT, PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS } from '../shared/constants.js'
import { buildAsset, DEFAULT_SEED, enclose, meshAsset, meshBounds } from './asset.js'
import { mergeMeshes, transformMesh } from './thin.js'

// Triangle budgets for one scene. Vertex work is cheap on the reference
// machine as long as it arrives in one draw call (design.md section 2), and
// "hundreds of thousands" is the range the design expects, so the visual
// budget is 300 000: about 11 MB as a .mesh.bin. The collision mesh is
// walked by the physics engine for every player on every tick, on the server
// too, so it gets a third of that.
export const VISUAL_TRIANGLE_BUDGET = 300_000
export const COLLISION_TRIANGLE_BUDGET = 100_000

/** Edge of a chunk in metres. The plaza is about 90 m x 70 m, so this gives a few dozen runs. */
export const CHUNK_SIZE = 16

// How far (metres) the ground under a spawn may be from the height the spawn
// states. The mesher puts a flat face within millimetres of where it was
// written, so this only has to forgive rounding, not a kerb.
const GROUND_TOLERANCE = 0.05

// A standing player: the capsule's radius, and its height from feet to head.
const PLAYER_RADIUS = PLAYER_CAPSULE_RADIUS
const PLAYER_HEIGHT = 2 * (PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS)

// How far outside a triangle (as a fraction of it) a probe may fall and still
// hit. A probe exactly on the edge between two triangles must not slip
// between them through rounding; hitting both is harmless.
const EDGE_TOLERANCE = 1e-9

// Where checkLadders looks for the floor a ladder delivers onto: this far
// past the rungs, toward the wall. A climber who leaves the top with W is
// set down on the floor a few tenths of a metre past the rungs, and walks
// on from there (shared/movement.js, "Ladders"); 1 m puts
// the player's whole footprint (one radius each way) on the far side of a
// wall up to 0.3 m behind the rungs, and inside a doorway at the top.
const LADDER_TOP_EXIT = 1

/**
 * Run build() for every distinct asset a scene places, without meshing.
 *
 * @param {object} scene   the default export of a scene module (see the header)
 * @param {Record<string, object>} assets  asset name -> the default export of its module
 * @returns {{ scene: object, variants: Map<string, object>, hash: string, cacheable: boolean }}
 *   `variants` holds one buildAsset() result per distinct (asset, params,
 *   seed). `hash` covers the scene's data and every variant's own hash, so it
 *   changes when the scene file or any asset it uses does. `cacheable` is
 *   false when one of the assets is not (see asset.js).
 * Throws if checkPlacements finds a problem: nothing can be built then.
 */
export function buildScene(scene, assets) {
  const problems = checkPlacements(scene, assets)
  if (problems.length > 0) throw new Error(problems.join('; '))
  const variants = new Map()
  for (const placement of scene.placements) {
    const key = variantKey(placement)
    if (variants.has(key)) continue
    try {
      variants.set(key, buildAsset(assets[placement.asset], { params: placement.params, seed: placement.seed }))
    } catch (error) {
      throw new Error(`asset '${placement.asset}': ${error.message}`, { cause: error })
    }
  }
  const built = [...variants.values()]
  const hash = createHash('sha256')
    .update(JSON.stringify([scene, built.map((variant) => variant.hash)]))
    .digest('hex')
  return { scene, variants, hash, cacheable: built.every((variant) => variant.cacheable) }
}

/**
 * Mesh every variant, move a copy to each placement, and merge.
 *
 * @param {ReturnType<typeof buildScene>} built
 * @param {{ meshVariant?: (variant: object) => object }} [options]
 *   `meshVariant` turns one buildAsset() result into meshAsset()'s answer;
 *   the bake script passes one that keeps a cache across runs.
 * @returns {{ mesh: object, collision: object, info: object, warnings: string[] }}
 *   `mesh` and `collision` are in the shared mesh contract, in world space.
 *   `info` is the scene's JSON: { name, bounds, spawns, points, cameraViews,
 *   triangles, collisionTriangles, chunks }; `bounds` is the box around both
 *   meshes. `warnings` are the assets' own warnings and the budget's.
 */
export function meshScene({ scene, variants }, { meshVariant = meshAsset } = {}) {
  const meshed = new Map()
  const visual = []
  const solid = []
  const warnings = []
  for (const placement of scene.placements) {
    const key = variantKey(placement)
    if (!meshed.has(key)) {
      const result = meshVariant(variants.get(key))
      meshed.set(key, result)
      warnings.push(...result.warnings.map((warning) => `${placement.asset}: ${warning}`))
    }
    const { mesh, collision } = meshed.get(key)
    const move = { translate: placement.at, yaw: placement.yaw ?? 0 }
    visual.push(transformMesh(mesh, move))
    if (collision) solid.push(transformMesh(collision, move))
  }
  const { mesh, chunks } = sortIntoChunks(mergeMeshes(visual))
  const collision = mergeMeshes(solid)
  const info = {
    name: scene.name,
    bounds: enclose([mesh, collision].filter((part) => part.materials.length > 0).map(meshBounds)),
    spawns: (scene.spawns ?? []).map(({ x, y, z, yaw = 0 }) => ({ x, y, z, yaw })),
    ladders: (scene.ladders ?? []).map(({ name, at, yaw, width, height, nowhere }) => ({ name, at, yaw, width, height, ...(nowhere === true && { nowhere }) })),
    points: scene.points ?? {},
    cameraViews: scene.cameraViews ?? [],
    triangles: mesh.materials.length,
    collisionTriangles: collision.materials.length,
    chunks,
  }
  warnings.push(...checkBudget(info))
  return { mesh, collision, info, warnings }
}

/** The problems that must stop a bake: checkSpawns, checkLadders and checkBounds on a meshed scene. */
export function checkScene(scene, { collision, info }) {
  return [...checkSpawns(scene, collision), ...checkLadders(scene, collision), ...checkBounds(scene, info.bounds)]
}

// ---------------------------------------------------------------------------
// The checks. Each returns a list of sentences; empty means no problem.

/**
 * Every placement names an asset that exists and gives a position made of
 * numbers, and its yaw and seed, if it has them, are a number and a whole
 * number. (The generator cuts a seed down to a whole number, so 1.5 would
 * silently give the same shape as 1, and any text the same as 0.)
 */
export function checkPlacements(scene, assets) {
  if (!Array.isArray(scene?.placements) || scene.placements.length === 0) {
    return ['a scene needs a list of placements: [{ asset, at: [x, y, z], yaw }]']
  }
  const problems = []
  scene.placements.forEach(({ asset, at, yaw = 0, seed = DEFAULT_SEED }, index) => {
    const where = `placement ${index} ('${asset}')`
    if (!Object.hasOwn(assets, asset)) problems.push(`${where}: there is no asset of that name`)
    if (!isPosition(at)) problems.push(`${where}: 'at' must be [x, y, z]`)
    if (!Number.isFinite(yaw)) problems.push(`${where}: 'yaw' must be a number of radians`)
    if (!Number.isInteger(seed)) problems.push(`${where}: 'seed' must be a whole number`)
  })
  return problems
}

/**
 * Every spawn stands on the collision mesh, with room for a player
 * (roomToStand: five vertical lines, the middle one and one a capsule
 * radius away on each side, so a spawn with a shoulder in a wall is caught
 * too).
 *
 * Five lines are a sample, not the whole capsule. Something narrower than
 * the radius that stands between them goes unnoticed: a spawn 0.4 m from a
 * lamp post passes. The character controller then pushes the player clear
 * in its first ticks, so it is untidy, not broken; keep spawns a metre from
 * thin things.
 */
export function checkSpawns(scene, collision) {
  const spawns = scene.spawns ?? []
  if (spawns.length === 0) return ['a scene needs at least one spawn: { x, y, z, yaw }']
  const problems = []
  spawns.forEach(({ x, y, z, yaw = 0 }, index) => {
    const where = `spawn ${index} at (${x}, ${y}, ${z})`
    if (![x, y, z, yaw].every(Number.isFinite)) {
      problems.push(`${where}: x, y, z and yaw must be numbers`)
      return
    }
    const problem = roomToStand(collision, x, y, z)
    if (problem) problems.push(`${where}: ${problem}`)
  })
  return problems
}

/**
 * Every ladder is well formed, has a name of its own, stands on the
 * collision mesh, and leads somewhere (design.md D28):
 *   - the foot: ground right under `at`, at most CHARACTER_SKIN below it
 *     or GROUND_TOLERANCE above;
 *   - the top exit: LADDER_TOP_EXIT past the rungs, at `height` above the
 *     foot, there must be ground with room for a player, checked like a
 *     spawn. A ladder that goes nowhere on purpose (D28 names the alley's,
 *     up a wall to a bricked-up doorway) says `nowhere: true` and skips
 *     this; the climber hangs at its top (W presses them into the wall).
 *     Without the flag the most likely mistake, a `yaw` turned the wrong
 *     way, would look exactly like a ladder to nowhere.
 * The climb itself is not checked: the drawn ladder decides where a player
 * expects to climb, and the bake cannot see it.
 */
export function checkLadders(scene, collision) {
  const problems = []
  const names = new Set()
  ;(scene.ladders ?? []).forEach(({ name, at, yaw, width, height, nowhere }, index) => {
    const where = `ladder ${index} ('${name}')`
    if (typeof name !== 'string' || name === '') problems.push(`${where}: it needs a name`)
    else if (names.has(name)) problems.push(`${where}: the name is already taken`)
    names.add(name)
    if (!isPosition(at) || !Number.isFinite(yaw) || !(width > 0) || !(height > 0)) {
      problems.push(`${where}: needs at: [x, y, z], yaw, and width and height above 0`)
      return
    }
    const [x, y, z] = at
    const ground = probe(collision, x, z).filter((hit) => hit.up)
    // Up to GROUND_TOLERANCE above the foot is the foot zone, but below it
    // only CHARACTER_SKIN: ladderAt (src/shared/level.js) lets a standing
    // player's feet be no lower than that under the foot, so a foot 4 cm
    // above the floor could not be climbed from it.
    if (!ground.some((hit) => hit.y - y >= -CHARACTER_SKIN && hit.y - y <= GROUND_TOLERANCE)) {
      problems.push(`${where}: no ground at its foot (${ground.length > 0 ? `ground there is at y = ${ground.map((hit) => hit.y.toFixed(2)).join(', ')}` : 'there is none'})`)
    }
    // Straight ahead of a climber facing `yaw` is (sin yaw, 0, cos yaw), the
    // project's convention (src/shared/orientation.js, which the bake cannot
    // import: it pulls in three.js, which the bake's sandbox does not provide).
    if (nowhere === true) return
    const top = [x + Math.sin(yaw) * LADDER_TOP_EXIT, y + height, z + Math.cos(yaw) * LADDER_TOP_EXIT]
    const problem = roomToStand(collision, ...top)
    if (problem) problems.push(`${where}: its top exit at (${top.map(short).join(', ')}): ${problem} (a ladder that leads nowhere on purpose says nowhere: true)`)
  })
  return problems
}

/**
 * Null when a player can stand with their feet at (x, y, z), or a sentence
 * that says why not. A vertical line through the point must meet an
 * upward-facing triangle within GROUND_TOLERANCE of y: that is the ground.
 * Above it the line must be free up to the top of a player's head, and it
 * must not be INSIDE something taller than that either (the ground slab runs
 * on under a wall, so "there is ground here" does not mean "there is room
 * here"). A line is inside a solid when, going up, it leaves through more
 * tops than it enters through undersides. The same goes for four more
 * lines, one capsule radius away on each side; those allow the ground to be
 * up to one kerb step higher, which is what a ramp looks like half a metre
 * uphill. (checkSpawns says what five lines miss.)
 */
function roomToStand(collision, x, y, z) {
  const hits = probe(collision, x, z)
  if (!hits.some((hit) => hit.up && Math.abs(hit.y - y) <= GROUND_TOLERANCE)) {
    const heights = hits.filter((hit) => hit.up).map((hit) => hit.y.toFixed(2))
    return `no ground at that height (${heights.length > 0 ? `ground there is at y = ${heights.join(', ')}` : 'there is no ground below or above it'})`
  }
  const top = y + PLAYER_HEIGHT
  const lines = [
    [0, 0, GROUND_TOLERANCE],
    ...[[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dz]) => [dx * PLAYER_RADIUS, dz * PLAYER_RADIUS, CHARACTER_STEP_HEIGHT]),
  ]
  for (const [dx, dz, clearance] of lines) {
    const above = probe(collision, x + dx, z + dz).filter((hit) => hit.y > y + clearance)
    const blocker = above.find((hit) => hit.y < top)
    if (blocker) return `something at y = ${blocker.y.toFixed(2)} is in the 2 m a player needs above the ground`
    if (above.filter((hit) => hit.up).length > above.length / 2) return 'it is inside something solid, or less than a capsule radius from it'
  }
  return null
}

/**
 * No spawn, named point or camera target lies outside the box around the
 * scene's meshes, and each of them is three numbers. So is the position of a
 * camera view, which may be anywhere: a view is often from above the scene.
 */
export function checkBounds(scene, bounds) {
  const things = [
    ...(scene.spawns ?? []).map(({ x, y, z }, index) => [`spawn ${index}`, [x, y, z]]),
    ...Object.entries(scene.points ?? {}).map(([name, { x, y, z }]) => [`point '${name}'`, [x, y, z]]),
    ...(scene.cameraViews ?? []).flatMap(({ name, position, target }) => [
      [`the target of camera view '${name}'`, target],
      [`the position of camera view '${name}'`, position, true],
    ]),
  ]
  const problems = []
  for (const [what, position, anywhere] of things) {
    if (!isPosition(position)) {
      problems.push(`${what} must be three numbers, got (${position})`)
    } else if (!anywhere && !position.every((value, axis) => value >= bounds.min[axis] - GROUND_TOLERANCE && value <= bounds.max[axis] + GROUND_TOLERANCE)) {
      problems.push(`${what} at (${position}) is outside the scene, which spans (${bounds.min.map(short)}) to (${bounds.max.map(short)})`)
    }
  }
  return problems
}

/** Warnings, not problems: a mesh over its budget. Takes the scene's info (or any { triangles, collisionTriangles }). */
export function checkBudget({ triangles, collisionTriangles }) {
  const warnings = []
  if (triangles > VISUAL_TRIANGLE_BUDGET) {
    warnings.push(`${triangles} triangles to draw is over the budget of ${VISUAL_TRIANGLE_BUDGET}`)
  }
  if (collisionTriangles > COLLISION_TRIANGLE_BUDGET) {
    warnings.push(`${collisionTriangles} collision triangles is over the budget of ${COLLISION_TRIANGLE_BUDGET}`)
  }
  return warnings
}

// ---------------------------------------------------------------------------

// Two placements with the same key are copies of one baked asset.
function variantKey({ asset, params = {}, seed = DEFAULT_SEED }) {
  return JSON.stringify([asset, params, seed])
}

const short = (value) => Number(value.toFixed(2))

// [x, y, z] as real numbers: not text, which JSON would carry into the game as it is.
const isPosition = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)

// Where the vertical line through (x, z) meets a mesh: one { y, up } per
// surface it passes through, `up` saying whether the surface faces upward
// (something to stand on) or downward (a ceiling, or the underside of a slab).
function probe({ positions: p }, x, z) {
  const hits = []
  for (let i = 0; i < p.length; i += 9) {
    // Seen from above, the triangle a-b-c is a triangle in the XZ plane, and
    // (u, v, w) are the weights that make (x, z) out of its corners. All
    // three are positive exactly when the point is inside. `area` is twice
    // the triangle's area seen from above: zero for a vertical triangle,
    // which a vertical line cannot pass through, and positive for one that
    // faces up (counter-clockwise from outside, so from above).
    const ax = p[i] - p[i + 6]
    const az = p[i + 2] - p[i + 8]
    const bx = p[i + 3] - p[i + 6]
    const bz = p[i + 5] - p[i + 8]
    const area = az * bx - ax * bz
    if (area === 0) continue
    const px = x - p[i + 6]
    const pz = z - p[i + 8]
    const u = (pz * bx - px * bz) / area
    const v = (az * px - ax * pz) / area
    const w = 1 - u - v
    if (u < -EDGE_TOLERANCE || v < -EDGE_TOLERANCE || w < -EDGE_TOLERANCE) continue
    hits.push({ y: u * p[i + 1] + v * p[i + 4] + w * p[i + 7], up: area > 0 })
  }
  // A line through an edge or a corner meets every triangle around it, all
  // at the same point: that is one surface, counted once.
  return hits.filter((hit, i) => !hits.slice(0, i).some((other) => other.up === hit.up && Math.abs(other.y - hit.y) < 1e-6))
}

// Reorder a mesh so that the triangles of each CHUNK_SIZE square of the
// ground plane are together, and describe the runs. A triangle belongs to the
// square its centre is in; a large one reaches well outside it, which is why
// each run records the real box around its triangles and not the square.
// Runs go nearest first: by the distance of the chunk's centre from the
// scene's origin (the Root, the middle of the plaza), ties by z then x;
// inside a run triangles keep the order they came in, so the result is the
// same on every run. The world is one draw call in buffer order, so this is
// the order the GPU meets it in: near geometry first lets the depth test
// reject what is behind it. South to north put the skyline and the cliff
// (z down to -181) first, and everything nearer painted over them: ray-cast
// over the Sump's camera views, 2.17 shaded fragments per pixel against 1.79
// nearest first, 4.44 against 3.12 in the alley.
function sortIntoChunks(mesh) {
  const count = mesh.materials.length
  const cell = (t, axis) => {
    const i = t * 9 + axis
    return Math.floor((mesh.positions[i] + mesh.positions[i + 3] + mesh.positions[i + 6]) / 3 / CHUNK_SIZE)
  }
  const cellX = Int32Array.from({ length: count }, (_, t) => cell(t, 0))
  const cellZ = Int32Array.from({ length: count }, (_, t) => cell(t, 2))
  const order = Array.from({ length: count }, (_, t) => t)
  // Twice the centre's coordinates in chunks: integers, so the key is exact.
  const distance = (t) => (2 * cellX[t] + 1) ** 2 + (2 * cellZ[t] + 1) ** 2
  order.sort((a, b) => distance(a) - distance(b) || cellZ[a] - cellZ[b] || cellX[a] - cellX[b] || a - b)

  const positions = new Float32Array(count * 9)
  const materials = new Uint8Array(count)
  const ranges = []
  order.forEach((from, to) => {
    positions.set(mesh.positions.subarray(from * 9, from * 9 + 9), to * 9)
    materials[to] = mesh.materials[from]
    const previous = order[to - 1]
    if (to === 0 || cellX[from] !== cellX[previous] || cellZ[from] !== cellZ[previous]) ranges.push({ first: to, count: 0 })
    ranges.at(-1).count++
  })
  for (const range of ranges) {
    Object.assign(range, meshBounds({ positions: positions.subarray(range.first * 9, (range.first + range.count) * 9) }))
  }
  return { mesh: { positions, materials }, chunks: { size: CHUNK_SIZE, ranges } }
}
