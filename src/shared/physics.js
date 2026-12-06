// Shared physics world and player character creation.
//
// Both the client and the server build their Rapier world through this file,
// so the two worlds agree on everything that affects a player's motion: the
// fixed timestep, the static level, the player collider and the settings of
// the character controller. That agreement is what makes client-side
// prediction possible: the client moves its copy of the player with the same
// code and the same numbers, so it lands exactly where the server does.
//
// What a player is, physically
// ----------------------------
// A "character": a capsule on a KINEMATIC body. A kinematic body is not
// pushed around by the physics solver; it goes exactly where it is told.
// shared/movement.js works out where that is each tick by asking Rapier's
// KinematicCharacterController how far the capsule can travel through the
// static level (it slides along walls, climbs slopes and steps onto kerbs).
// Gravity is therefore not applied by Rapier either: the character carries
// its own velocity, and movement.js integrates it.
//
// The motion state of a character is its position plus that velocity:
// { x, y, z, vx, vy, vz }. It is what the server broadcasts, what the client
// stores per predicted tick, and what it restores before a replay. Read and
// write it only through getCharacterState / setCharacterState.
//
// What the two worlds do NOT share: the server world contains every player's
// character, a client world only its own (remote players are drawn from
// interpolated server snapshots). That difference must not affect motion,
// and two things make sure of it:
//
//   - A character only ever collides with the static level, never with
//     another character (see movement.js). Players pass through each other.
//   - The whole level is ONE collider. Rapier finds what a sweep hits by
//     walking a tree of all colliders, the other players' included, so that
//     tree has a different shape on the server. With one level collider the
//     shape cannot matter. With several it can: when a capsule touches two of
//     them at the same instant, the one the walk reaches first wins. Measured
//     with the test level as six separate boxes: in 5 of 20 two-minute random
//     walks among 40 other players the server and the client disagreed (by
//     up to 0.24 m in one tick, wedged between the floor and the underside of
//     a ramp). As one collider, compound or triangle mesh: 0 of 60 and 0 of 20.
//
// What the level is made of
// -------------------------
// createPhysicsWorld takes a level in one of two forms:
//
//   - a triangle mesh ({ vertices, indices }, built by shared/level.js from a
//     baked collision file). This is what the game runs on (design.md D9).
//   - a list of boxes ({ boxes }). The flat floor used when no baked level is
//     available is one box, and most tests build small levels this way.
//
// A character behaves the same on both. test/character.test.js runs every
// one of its checks on a box level and on the same geometry as a mesh.

import RAPIER from '@dimforge/rapier3d-compat'
import {
  GRAVITY, FLOOR_SIZE, FLOOR_THICKNESS, FIXED_DT,
  PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT,
  CHARACTER_SKIN, CHARACTER_MAX_CLIMB_ANGLE, CHARACTER_MIN_SLIDE_ANGLE,
  CHARACTER_STEP_HEIGHT, CHARACTER_STEP_MIN_WIDTH,
} from './constants.js'

/**
 * Static level geometry as a list of boxes. `halfExtents` and `position` are
 * [x, y, z]; a box is centred on its position. `rotation` is an optional
 * quaternion {x, y, z, w}, which is how a box becomes a ramp. `name` and
 * `hash` identify the level to a client (see the welcome message in
 * shared/protocol.js); a level made up in a test can leave them out.
 *
 * @typedef {object} BoxLevel
 * @property {string} [name]
 * @property {string} [hash]
 * @property {{ halfExtents: number[], position: number[], rotation?: {x:number,y:number,z:number,w:number} }[]} boxes
 * @property {import('./level.js').Ladder[]} [ladders]  as in a mesh level; a test level may have them too
 */

/** @typedef {BoxLevel | import('./level.js').MeshLevel} Level */

/**
 * The level used when none is given: one floor box whose TOP surface sits
 * exactly at y = 0, which is where the client draws its floor grid. A box is
 * centred on its position, so the centre is lowered by the half-thickness.
 * It has no content to fingerprint (it is made of constants that both sides
 * compile in), so its hash is a fixed word.
 * @type {BoxLevel}
 */
export const FLAT_FLOOR = {
  name: 'flat-floor',
  hash: 'built-in',
  boxes: [{ halfExtents: [FLOOR_SIZE, FLOOR_THICKNESS, FLOOR_SIZE], position: [0, -FLOOR_THICKNESS, 0] }],
}

/**
 * Initialise the Rapier WASM runtime. Idempotent, so both the client and
 * the server (and tests that create several worlds) can call it freely.
 */
export async function initRapier() {
  await RAPIER.init({})
}

function compoundOfBoxes(boxes) {
  return RAPIER.ColliderDesc.compound(
    boxes.map((box) => new RAPIER.Cuboid(...box.halfExtents)),
    boxes.map((box) => ({ x: box.position[0], y: box.position[1], z: box.position[2] })),
    boxes.map((box) => box.rotation ?? { x: 0, y: 0, z: 0, w: 1 })
  )
}

/**
 * The collider of a mesh level.
 *
 * A triangle mesh is a surface, not a solid: only its triangles collide, and
 * there is nothing "inside" a wall. That is enough for a character, which is
 * moved by sweeping its capsule and so never crosses a triangle.
 *
 * FIX_INTERNAL_EDGES is Rapier's answer to a known trimesh problem (design.md
 * R3): where two triangles of a flat surface meet, a body resting on the
 * shared edge can be given a contact that points along the edge's own
 * "corner" instead of straight up, and it bumps. With the flag Rapier looks
 * at the neighbouring triangles (found through the shared vertex numbers
 * that welding produced, see shared/level.js) and corrects such contacts.
 *
 * Measured, so nobody expects more of it than it does: for the player it
 * changes nothing. The character controller is made of shape casts, not of
 * contacts, and a walking capsule hovers CHARACTER_SKIN above the ground, so
 * it never touches an edge of the floor at all. On a 40 m floor cut into 0.5 m
 * and into 0.25 m squares, walking in 64 directions gave the same positions
 * to the last bit with and without the flag (and on the 0.5 m squares the
 * same bits as on the one-box floor). So did 20 random walks of 20 seconds
 * each over the ramps, the kerb and the walls of the test level
 * (test/helpers/level.js as a mesh): 12 000 ticks, not one bit of
 * difference. The flag is set for whatever is added later that the solver
 * does move (a crate, a ball). It costs about half as much again when the
 * mesh is built (53 ms instead of 32 ms for 80 000 triangles, once, at
 * start-up).
 */
function triangleMesh(level) {
  return RAPIER.ColliderDesc.trimesh(level.vertices, level.indices, RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES)
}

/**
 * Create a Rapier World containing the static level.
 *
 * @param {Level} [level]  defaults to the flat floor
 * @returns {RAPIER.World}  with `ladders`, the level's ladders ([] for none)
 */
export function createPhysicsWorld(level = FLAT_FLOOR) {
  const world = new RAPIER.World(new RAPIER.Vector3(GRAVITY.x, GRAVITY.y, GRAVITY.z))

  // Rapier is only deterministic when every step uses the same dt. The loop
  // code on both sides guarantees this by stepping in whole FIXED_DT chunks.
  world.timestep = FIXED_DT

  // The header explains why the level must be exactly one collider. A
  // triangle mesh cannot be put inside a compound (Rapier 0.20 aborts), so a
  // mesh level is that one collider by itself, with nothing beside it, and a
  // box level puts every box into a single compound.
  world.createCollider(level.boxes ? compoundOfBoxes(level.boxes) : triangleMesh(level))

  // The ladders are not colliders: a ladder is a volume that changes how a
  // player moves inside it (shared/movement.js, "Ladders"), looked up by
  // position. They ride on the world because the world is what every
  // character already holds, and a world is built from exactly one level.
  world.ladders = level.ladders ?? []

  // Shape queries (which the character controller is made of) search a tree
  // that Rapier only rebuilds inside step(). Without this step the first
  // movement in a new world would see no level at all and fall through it.
  world.step()

  return world
}

/**
 * A player's physical presence. See the header for what each part is for.
 *
 * @typedef {object} Character
 * @property {RAPIER.World} world
 * @property {RAPIER.RigidBody} body          kinematic; holds position and facing
 * @property {RAPIER.Collider} collider       the capsule
 * @property {RAPIER.KinematicCharacterController} controller
 * @property {{x:number, y:number, z:number}} velocity  units per second; y is exactly 0 while on the ground
 */

/**
 * Create a player character: capsule, kinematic body and controller.
 *
 * The capsule stands upright: a cylinder of half-height
 * PLAYER_CAPSULE_HALF_HEIGHT capped by two hemispheres of radius
 * PLAYER_CAPSULE_RADIUS. The client meshes use the same two constants so
 * what you see is what collides.
 *
 * @param {RAPIER.World} world
 * @param {number} x
 * @param {number} y
 * @param {number} z
 * @returns {Character}
 */
export function createCharacter(world, x = 0, y = 10, z = 0) {
  // "Position based" is the kind of kinematic body that is given its next
  // position each tick (the other kind is given a velocity). Its rotation is
  // written from the player's yaw by shared/movement.js and nothing else
  // turns it, which makes the body's quaternion the single source of truth
  // for which way the player faces.
  const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y, z))
  const collider = world.createCollider(
    RAPIER.ColliderDesc.capsule(PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS),
    body
  )

  // One controller per character. It holds only settings and the result of
  // its latest query, so nothing is shared between players.
  //
  // Its argument is the gap it keeps between the capsule and whatever it
  // slides along, measured at right angles to the surface. A standing
  // character hovers CHARACTER_SKIN above the ground, measured straight down
  // (movement.js). On the steepest walkable slope those two measures differ
  // by cos(CHARACTER_MAX_CLIMB_ANGLE), so that is the factor used here:
  //   - on any walkable slope the hovering capsule is never inside the
  //     controller's gap, which the controller would treat as a collision;
  //   - on flat ground it is clearly outside it (2 cm against 1.4 cm). With
  //     equal gaps, a sweep along the floor grazes the floor: measured, that
  //     cost up to 1 % of a step and a few millimetres of sideways drift;
  //   - against anything steeper the hover never lifts the capsule, so it
  //     cannot be used to creep up a slope that is too steep to climb.
  const controller = world.createCharacterController(CHARACTER_SKIN * Math.cos(CHARACTER_MAX_CLIMB_ANGLE))
  controller.setMaxSlopeClimbAngle(CHARACTER_MAX_CLIMB_ANGLE)
  controller.setMinSlopeSlideAngle(CHARACTER_MIN_SLIDE_ANGLE)
  controller.enableAutostep(CHARACTER_STEP_HEIGHT, CHARACTER_STEP_MIN_WIDTH, false) // false: never step onto moving bodies
  // Rapier's own snap-to-ground stays off; movement.js explains why and does it itself.

  return { world, body, collider, controller, velocity: { x: 0, y: 0, z: 0 } }
}

/** Remove a character from its world and free the controller's WASM memory. */
export function removeCharacter(character) {
  character.world.removeCharacterController(character.controller)
  character.world.removeRigidBody(character.body) // takes the collider with it
}

/**
 * Copy a character's motion state into a plain object.
 * @param {Character} character
 * @returns {{x:number, y:number, z:number, vx:number, vy:number, vz:number}}
 */
export function getCharacterState(character) {
  const t = character.body.translation()
  const v = character.velocity
  return { x: t.x, y: t.y, z: t.z, vx: v.x, vy: v.y, vz: v.z }
}

/**
 * Put a character somewhere with a given velocity: a respawn, or a rewind to
 * a server state. This is the only correct way to teleport one.
 *
 * @param {Character} character
 * @param {{x:number, y:number, z:number, vx:number, vy:number, vz:number}} state
 */
export function setCharacterState(character, state) {
  character.body.setTranslation({ x: state.x, y: state.y, z: state.z }, true)
  character.velocity = { x: state.vx, y: state.vy, z: state.vz }
  // The controller sweeps the COLLIDER, and Rapier only moves a collider to
  // its body inside step(). Do it now, or the next move would be worked out
  // from where the character was before the teleport.
  character.world.propagateModifiedBodyPositionsToColliders()
}
