// The single entry point that turns an InputSnapshot into motion of a player
// character. Both the client (prediction) and the server (authority) call
// this every tick, so the "input -> motion" path is identical on both sides.
//
// How the player moves: a kinematic character
// -------------------------------------------
// The player's body is kinematic (shared/physics.js): the physics solver
// never moves it, this file does. Each tick:
//
//   1. Horizontal velocity moves toward the WASD direction times
//      MOVEMENT_SPEED, by at most MOVEMENT_ACCELERATION * FIXED_DT. Setting
//      velocity (instead of adding impulses) gives a hard top speed and a
//      predictable stop when the keys are released.
//   2. Vertical velocity: gravity, but only while airborne. A player on the
//      ground is not pushed into it (see "Staying on the ground").
//   3. velocity * FIXED_DT is the move the player WANTS. Rapier's
//      KinematicCharacterController works out the move the player GETS: it
//      sweeps the capsule through the level, slides along what it hits,
//      walks up slopes below CHARACTER_MAX_CLIMB_ANGLE and steps onto
//      obstacles below CHARACTER_STEP_HEIGHT.
//   4. A ground check decides whether the player is standing or falling and
//      lowers a standing player onto the ground.
//   5. The body is told its next position; world.step() moves it there.
//
// The velocity kept in the character is the velocity the player is TRYING to
// move at, not what the level let them do. Running into a wall leaves it
// pointing at the wall; that costs nothing and keeps it a pure function of
// the inputs.
//
// Staying on the ground
// ---------------------
// A character is on the ground exactly when its vertical velocity is 0.
// Landing sets it to 0; the first airborne tick makes it negative. That one
// number is the whole "grounded" state, and it is already in every state
// message (vy), so nothing extra has to be stored, sent or restored on a
// rewind. (If jumping is ever added, an explicit flag will be needed: the
// top of a jump can also have a vertical velocity of exactly 0.)
//
// A grounded player moves horizontally only, and is then put back on the
// ground by one downward sweep of the capsule: if there is ground within
// CHARACTER_SNAP_DISTANCE, the player is placed CHARACTER_SKIN above it and
// stays grounded; otherwise they have walked off a ledge and start to fall.
// An airborne player lands when the ground is within one extra skin.
//
// Standing still is a fixed point: with no input, not one bit of the state
// changes from tick to tick. That is not automatic, because the downward
// sweep is slightly inexact, and re-placing the player by its answer every
// tick made the height cycle through two or three values 0.02 to 0.4 mm
// apart. So a player who was already standing is only moved when the height
// is off by more than CHARACTER_SNAP_TOLERANCE. It matters to the netcode:
// the server sometimes applies an input twice (a held input, see
// server/input-queue.js), and for a standing player that must change nothing.
// A landing is always placed exactly.
//
// Two things the ground check must not do, both found by walking into
// corners of the test level:
//   - Take any hit for ground. A capsule that overlaps the level (Rapier's
//     controller occasionally leaves it a few centimetres inside an edge)
//     gets a hit at distance 0 from the sweep, whatever it overlaps. Counted
//     as ground, the side of the floor slab held a falling player up and
//     lifted them 2 cm per tick. Only a surface that faces upward is ground.
//   - Raise the player into a ceiling. Where the underside of a ramp comes
//     down to the floor, the controller slides the capsule down along the
//     ceiling to its own, smaller gap above the floor. Raising it back to
//     one skin every tick pushed it into the ramp, 3.5 cm per tick, until it
//     came out on the other side. So the player is raised only when there is
//     room above (hasRoomAbove), and otherwise stands a few millimetres low.
//
// Checking the controller's step
// -------------------------------
// Rapier's auto-step (stepping onto anything up to CHARACTER_STEP_HEIGHT)
// makes two mistakes where a capsule slides along a block and rounds its
// corner, both found by walking at blocks from 72 directions
// (test/character.test.js):
//   - It lifts the capsule partway, onto the block's top edge, and the
//     rounded bottom then rides up the edge like a slope. Blocks of 0.36 to
//     0.45 m were climbed that way, although the step height is 0.35 m.
//   - On blocks of 0.45 to 0.7 m a step that fails leaves the capsule up to
//     5 cm inside the edge. The ground check then finds no ground and the
//     player "falls" for one tick or more (the fall animation flickers).
// Both are caught after the move: the capsule overlaps the level, or a
// standing player's ground check hits a point more than the step height
// above the ground they stood on. The move is then asked for again with
// auto-step switched off, which keeps the player on the floor, sliding along
// the block. A real kerb passes both checks, and a slope never needed
// auto-step, so neither notices the fallback. Measured on the baked test yard
// with random walks (2026-12-05): before, the capsule overlapped the level in
// 111 of 286 000 ticks, up to 5.3 cm deep; with the check, in none of 78 000.
//
// Why not the usual recipe (apply gravity every tick and let the controller
// stop it, with Rapier's snap-to-ground)? Both were measured on this floor:
//   - pushing a walking capsule into the floor every tick made it bob by up
//     to 4 cm and hitch about once a second;
//   - Rapier's snap-to-ground gives up whenever a move ended even slightly
//     upward, which is the case on every flat-to-downhill edge and at the top
//     of every ramp, so the player left the ground exactly where the design
//     needs them to stay on it.
//
// Players do not collide with each other
// --------------------------------------
// Every query below passes ONLY_FIXED: it sees the static level and nothing
// else (not even the player's own capsule, which a downward sweep would
// otherwise hit first). On the server, where every player's capsule is in
// the same world, this is what keeps one player from blocking another, and
// it is why the server computes exactly what a client predicts with only its
// own capsule.
//
// Orientation: the body's quaternion is the source of truth
// ---------------------------------------------------------
//   1. Write the input's yaw into the body's rotation, as a quaternion built
//      by orientation.js (the only place the angle convention lives). Pitch
//      is intentionally NOT written: the capsule only yaws; pitch is a
//      camera-only concern.
//   2. Read the rotation back and derive the ground movement basis from it.
//      Nothing else rotates a kinematic body, so what we read is what we wrote.
//   3. Hand the basis to inputToMoveDirection(), which knows nothing about
//      angles. It only combines forward/right with the WASD intents.
//
// The collider is turned in the same breath as the body. Rapier would do
// that by itself, but only inside world.step(), so without it the controller
// sweeps a capsule that still has the yaw of the PREVIOUS input. A capsule
// looks the same from every side, yet its yaw changes the last bits of the
// sweep, and on a kerb or a slope the last bits decide whether the capsule
// steps or slides this tick or the next. That made the previous yaw a piece
// of motion state outside { x, y, z, vx, vy, vz }: nothing sends it and a
// rewind does not restore it, so a correction replayed from the right state
// still missed the server (by up to 1.1 m in a test that turns while walking
// onto the kerb). With the collider turned here, a tick depends on the
// motion state and its own input and on nothing else.

import RAPIER from '@dimforge/rapier3d-compat'
import {
  orientationFromYawPitch,
  getGroundBasisFromQuaternion,
  assertValidBasis,
} from './orientation.js'
import { inputToMoveDirection } from './input.js'
import {
  MOVEMENT_SPEED, MOVEMENT_ACCELERATION, FIXED_DT, GRAVITY,
  CHARACTER_SKIN, CHARACTER_SNAP_DISTANCE, CHARACTER_STEP_HEIGHT, CHARACTER_STEP_MIN_WIDTH,
  PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS, CHARACTER_SNAP_TOLERANCE, CHARACTER_GROUND_MIN_NORMAL_Y,
} from './constants.js'

const LEVEL_ONLY = RAPIER.QueryFilterFlags.ONLY_FIXED
const DOWN = { x: 0, y: -1, z: 0 }
const UP = { x: 0, y: 1, z: 0 }
const STANDING_CENTRE = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN

/** True while the character stands on something. See "Staying on the ground". */
export function isGrounded(character) {
  return character.velocity.y === 0
}

/**
 * True if the capsule can be raised by `lift` from `position` and still be
 * clear of everything above it. "Clear" means one more skin of free space:
 * the controller keeps CHARACTER_SKIN * cos(climb limit) from a surface,
 * measured at right angles to it (physics.js), which under a ceiling as steep
 * as the climb limit is exactly one skin measured straight up. The last
 * argument of the sweep is false so that an overlap the capsule is moving
 * out of (a floor the controller pushed it into) does not count as a ceiling.
 */
function hasRoomAbove(character, position, rotation, lift) {
  const { world, collider } = character
  return world.castShape(position, rotation, UP, collider.shape, 0, lift + CHARACTER_SKIN, false, LEVEL_ONLY) === null
}

/** The controller's answer for this tick's move, as the position it ends at. */
function controllerMove(character, desired, from) {
  const { controller, collider } = character
  controller.computeColliderMovement(collider, desired, LEVEL_ONLY)
  const move = controller.computedMovement()
  return { x: from.x + move.x, y: from.y + move.y, z: from.z + move.z }
}

/**
 * Sweep the capsule straight down from `next`. time_of_impact is the
 * distance to the ground itself (the sweep moves one unit per unit of time),
 * so the skin is added to the reach. normal1 is the normal of the level's
 * surface at the hit, witness1 the point it hit (in world space: the level
 * collider sits at the origin).
 */
function groundBelow(character, next, rotation, wasGrounded) {
  const reach = wasGrounded ? CHARACTER_SNAP_DISTANCE : CHARACTER_SKIN
  return character.world.castShape(next, rotation, DOWN, character.collider.shape, 0, CHARACTER_SKIN + reach, true, LEVEL_ONLY)
}

/**
 * False when the controller's move shows one of the two auto-step mistakes
 * described under "Checking the controller's step": the capsule ends inside
 * the level, or a standing player ends on something that rises more than
 * CHARACTER_STEP_HEIGHT above the ground they stood on.
 */
function moveIsSound(character, next, rotation, ground, from, wasGrounded) {
  const { world, collider } = character
  if (world.intersectionWithShape(next, rotation, collider.shape, LEVEL_ONLY) !== null) return false
  if (!wasGrounded || !ground) return true
  const feet = from.y - STANDING_CENTRE // the height of the ground the player stood on
  return ground.witness1.y - feet <= CHARACTER_STEP_HEIGHT
}

/**
 * Apply one tick of a player's input to their character.
 *
 * Must be called before world.step(). Deterministic: the same character
 * state and the same input always produce the same result, which is what
 * lets the client predict and replay what the server will compute.
 *
 * @param {import('./physics.js').Character} character
 * @param {import('./input.js').InputSnapshot} input
 */
export function applyMovementInput(character, input) {
  const { world, body, collider, controller, velocity } = character

  // 1. Face the way the player is looking. Only yaw: the capsule never pitches.
  //    The second line turns the collider too, now instead of inside
  //    world.step(); see "Orientation" above for why that is not optional.
  const orientation = orientationFromYawPitch(input.yaw, 0)
  body.setRotation({ x: orientation.x, y: orientation.y, z: orientation.z, w: orientation.w }, true)
  world.propagateModifiedBodyPositionsToColliders()

  // 2. Derive the horizontal movement basis from the body's actual rotation,
  //    never from a separate yaw float that could drift out of sync.
  const rotation = body.rotation()
  const basis = getGroundBasisFromQuaternion(rotation)
  assertValidBasis(basis, 'movement') // dev-only: catches a broken convention immediately

  // 3. Move the horizontal velocity toward what the player wants, but by no
  //    more than one tick's worth of acceleration. The same rule covers
  //    speeding up, turning and braking, so releasing every key decelerates
  //    smoothly to a stop instead of freezing in place.
  const direction = inputToMoveDirection(input, basis)
  const targetVx = direction.x * MOVEMENT_SPEED
  const targetVz = direction.z * MOVEMENT_SPEED
  const dvx = targetVx - velocity.x
  const dvz = targetVz - velocity.z
  const needed = Math.hypot(dvx, dvz)
  const maxChange = MOVEMENT_ACCELERATION * FIXED_DT
  if (needed <= maxChange) {
    velocity.x = targetVx
    velocity.z = targetVz
  } else {
    velocity.x += dvx * (maxChange / needed)
    velocity.z += dvz * (maxChange / needed)
  }

  // 4. Gravity. A grounded player keeps the vertical velocity out of the
  //    move; if the ground check below finds no ground, it is already the
  //    velocity of the first tick of the fall.
  const wasGrounded = isGrounded(character)
  velocity.y += GRAVITY.y * FIXED_DT

  // 5. Ask the controller how far the capsule can actually go, and ask again
  //    without auto-step if its answer is one of auto-step's mistakes (see
  //    "Checking the controller's step"). The two calls use the same settings
  //    as shared/physics.js gives every controller.
  const desired = { x: velocity.x * FIXED_DT, y: wasGrounded ? 0 : velocity.y * FIXED_DT, z: velocity.z * FIXED_DT }
  const from = body.translation()
  let next = controllerMove(character, desired, from)
  let ground = groundBelow(character, next, rotation, wasGrounded)
  if (!moveIsSound(character, next, rotation, ground, from, wasGrounded)) {
    controller.disableAutostep()
    next = controllerMove(character, desired, from)
    controller.enableAutostep(CHARACTER_STEP_HEIGHT, CHARACTER_STEP_MIN_WIDTH, false)
    ground = groundBelow(character, next, rotation, wasGrounded)
  }

  // 6. Ground check, from where the capsule ended up (groundBelow). See
  //    CHARACTER_GROUND_MIN_NORMAL_Y for why the normal is looked at.
  if (ground && ground.normal1.y > CHARACTER_GROUND_MIN_NORMAL_Y) {
    velocity.y = 0
    // Place the player exactly one skin above the ground: lowered after
    // walking downhill, raised by a few millimetres after the controller
    // slid it along a slope, which it does at a smaller gap (physics.js).
    // Two exceptions, both explained under "Staying on the ground": a player
    // who was already standing at about that height is left alone, and
    // nobody is raised without room above.
    const lift = CHARACTER_SKIN - ground.time_of_impact
    const settled = wasGrounded && Math.abs(lift) <= CHARACTER_SNAP_TOLERANCE
    if (!settled && (lift < 0 || hasRoomAbove(character, next, rotation, lift))) next.y += lift
  }

  // 7. world.step() moves the body (and its collider) to this position.
  body.setNextKinematicTranslation(next)
}
