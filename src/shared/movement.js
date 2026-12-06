// The single entry point that turns an InputSnapshot into motion of a player
// character. Both the client (prediction) and the server (authority) call
// this every tick, so the "input -> motion" path is identical on both sides.
//
// How the player moves: a kinematic character
// -------------------------------------------
// The player's body is kinematic (shared/physics.js): the physics solver
// never moves it, this file does. Each tick (unless the player is on a
// ladder, which replaces all of this; see "Ladders"):
//
//   1. Horizontal velocity moves toward the WASD direction times
//      MOVEMENT_SPEED, by at most MOVEMENT_ACCELERATION * FIXED_DT. Setting
//      velocity (instead of adding impulses) gives a hard top speed and a
//      predictable stop when the keys are released.
//   2. Vertical velocity: a jump if Space was pressed on the ground (see
//      "Jumping"), then gravity, but only while airborne. A player on the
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
// rewind. A jump does not change that: JUMP_SPEED is chosen so that no tick
// of a jump has a vertical velocity of exactly 0 (shared/constants.js), and
// a rising player is never given ground.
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
// Jumping
// -------
// Space on the ground sets the vertical velocity to JUMP_SPEED (design.md
// D23): a hop of 0.6 m, which must not clear a railing, a wall 1.1 m tall.
// The jump is a one-shot input flag like R, so a held input (the server
// re-applying a late player's last input) never jumps again. Nothing new is
// stored: the jump is just a vertical velocity, already part of the state.
//
// Three rules keep the jump at 0.6 m, all found by jumping at blocks from 72
// directions (test/character.test.js):
//   - A rising player has no ground. The downward sweep reaches one skin
//     below the capsule, so on the take-off tick it would find the floor and
//     land the player again.
//   - Auto-step is off in the air. Left on, it lifted a jumping capsule a
//     further 0.35 m onto anything it met: blocks of 1.05 m were cleared.
//   - A rising capsule may not ride up an edge. Rapier's controller lets a
//     character that moves upward slide up any surface it meets, however
//     steep, so a capsule rising against the top edge of a wall slid up its
//     round bottom, up to 0.5 m higher than the jump: a 1.1 m wall was
//     exactly at the limit. When a rising move ends more than
//     JUMP_RIDE_TOLERANCE higher than the jump alone would take it AND
//     touched a surface steeper than CHARACTER_MAX_CLIMB_ANGLE, it is asked
//     for again straight up: the player rises beside the edge and comes over
//     it only if the jump is high enough. The steepness test is what lets a
//     jump up a ramp keep going: the slope lifts a rising capsule too, and
//     without the test that counted as a ride, and the player hung in the
//     air for 7 of the jump's 11 rising ticks (2.3 m lost on the 30 degree
//     ramp). A rule on height gained per distance moved instead let edges
//     through: sliding up a steep face also moves the capsule forward.
// What is left is what the design expects of a 0.6 m jump plus the step
// height: a falling capsule whose bottom catches the top edge of a block
// "stands" on it (any upward-facing hit is ground) and may step 0.35 m from
// there. Blocks up to 0.9 m are reached that way, 0.95 m never, so a 1.1 m
// railing has 0.15 m of margin. A falling player who keeps pushing into such
// an edge can also hang on it, vertical velocity still growing, until they
// let go; that is Rapier's controller, and it happened to falling players
// before there was a jump.
//
// Ladders
// -------
// A ladder is a volume in the level (design.md D28; ladderAt in
// shared/level.js). A player inside one climbs instead of walking: W moves
// them up and S down at CLIMB_SPEED, A and D along the ladder's width at the
// same speed (left and right as seen by someone facing it, wherever the
// camera looks), and with no key they hang still. While moving they are
// drawn in to the ladder (LADDER_HOLD); going down, only until the capsule's
// front is at the rungs (see "The ends"). There is no gravity on a ladder and
// no ground check, and the controller still keeps the capsule out of the
// wall. W means up whichever way the player looks (design.md D28).
// Nothing new is stored: whether a player climbs is decided afresh every
// tick from the position (and the input), as standing is decided from vy.
// The velocity while climbing is what the keys ask for, so it is (0, 0, 0)
// while hanging: a hanging player counts as "grounded" (vy === 0), which is
// harmless, since nothing below reads it before the ladder has taken over.
//
// The ends follow from the volume:
//   - The bottom is floor. Within LADDER_FOOT of the foot a player walks as
//     usual, and only W while facing the ladder starts a climb. So walking
//     past a ladder does not lift anybody, and a climber who comes down
//     walks away with S like anyone else (the last tick of the climb leaves
//     them falling 3 m/s for one tick, which the ground check ends).
//   - The top: the volume reaches LADDER_OVER_TOP above `height`, and once
//     the feet are past `height` W stops lifting the climber and carries
//     them forward, level, over the edge (their feet clear it by up to a
//     tick of climbing). Out of the volume they have velocity.y 0, so they
//     are standing, and the ground sweep puts them on the floor at once.
//     The first try let the climber leave the top still rising at
//     CLIMB_SPEED; they then flew 0.6 s, rose 0.41 m and came down over
//     4 m past the rungs, past a small floor like the garden's rain tank.
//     A ladder with no floor at the top ("nowhere", src/bake/scene.js) is
//     the same: W presses the climber into the wall, and they hang there.
//     Going down, a player standing on the very edge above a ladder is in
//     its volume (S climbs down), and one who backs off the edge falls
//     into it and is caught. A climber going down is drawn back until the
//     capsule's front is at the rungs (PLAYER_CAPSULE_RADIUS behind them),
//     not to LADDER_HOLD: the rain tank's rungs stand 0.07 m in front of its
//     collision box, and a capsule held at LADDER_HOLD reached 0.13 m into
//     it, so its lower half rested on the tank's top edge and a climber
//     holding S hung there for good (found walking the baked Sump in Node,
//     scripts/walk.mjs). Drawn back, they slide off the edge.
//   - Sideways: A or D carries the climber out of the volume's side, and
//     they fall. That is the way to let go half way up. With A or D alone
//     the climb leaves velocity.y at one tick of gravity, not 0, so the
//     player who lets go is falling, not standing in mid-air (where Space
//     would have jumped them 0.6 m up; found with scripts/walk.mjs).
// Space on a ladder does nothing `DEFAULT`: a jump that pushed off would
// land back in the volume a tick later and be caught, unless being on a
// ladder were remembered, and that would be new motion state. A jump at the
// foot of a ladder lifts the player past LADDER_FOOT, and the ladder catches
// them; they climb on or come down with S.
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
  getBasis,
  orientationFromYawPitch,
  getGroundBasisFromQuaternion,
  assertValidBasis,
} from './orientation.js'
import { inputToMoveDirection } from './input.js'
import { ladderAt } from './level.js'
import {
  MOVEMENT_SPEED, MOVEMENT_ACCELERATION, FIXED_DT, GRAVITY, JUMP_SPEED,
  CHARACTER_SKIN, CHARACTER_SNAP_DISTANCE, CHARACTER_STEP_HEIGHT, CHARACTER_STEP_MIN_WIDTH,
  PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS, CHARACTER_SNAP_TOLERANCE, CHARACTER_GROUND_MIN_NORMAL_Y,
  CHARACTER_MAX_CLIMB_ANGLE, CLIMB_SPEED, LADDER_FOOT, LADDER_START_ANGLE, LADDER_HOLD,
} from './constants.js'

const LEVEL_ONLY = RAPIER.QueryFilterFlags.ONLY_FIXED
const DOWN = { x: 0, y: -1, z: 0 }
const UP = { x: 0, y: 1, z: 0 }
const STANDING_CENTRE = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN
// How much higher than the jump itself a rising player's move may end before
// it counts as riding up an edge (see "Jumping"). 1 mm: far above rounding,
// far below the centimetres a ride adds per tick.
const JUMP_RIDE_TOLERANCE = 0.001
// The steepest surface a player may climb, as the y of its normal: a rising
// move that touched anything steeper than this was riding up an edge.
const MIN_CLIMB_NORMAL_Y = Math.cos(CHARACTER_MAX_CLIMB_ANGLE)
// The least cosine between the player's facing and a ladder's at which W
// starts a climb from the foot (see "Ladders").
const MIN_START_COSINE = Math.cos(LADDER_START_ANGLE)

/**
 * The ladder this player climbs this tick, or null (see "Ladders"): the one
 * whose volume holds the capsule, unless the feet are still at its foot and
 * the player is not pressing W toward it.
 */
function climbedLadder(character, from, input, basis) {
  const ladder = ladderAt(character.world.ladders, from)
  if (!ladder) return null
  if (from.y - STANDING_CENTRE - ladder.at[1] >= LADDER_FOOT) return ladder
  const facing = getBasis(ladder.yaw).forward
  const toward = basis.forward.x * facing.x + basis.forward.z * facing.z
  return input.forward === true && input.backward !== true && toward >= MIN_START_COSINE ? ladder : null
}

/**
 * One tick on a ladder: W up, S down, A and D along the ladder (to its
 * right and left, whichever way the camera looks), at CLIMB_SPEED; no
 * gravity, no ground check. While moving, the climber is also drawn toward
 * LADDER_HOLD behind the rungs, at up to CLIMB_SPEED, so someone who started
 * the climb at arm's length ends up against the ladder (and, for a ladder
 * on a wall, a hair off the wall); going down, only until the capsule's
 * front is at the rungs. Over the top, W moves them forward
 * instead, level, onto the floor above. A climber who wants to go nowhere is not
 * moved at all, so hanging still is a fixed point without asking the
 * controller, which could nudge a capsule that touches the wall.
 */
function climb(character, ladder, input, from) {
  const { velocity } = character
  const up = (input.forward === true ? 1 : 0) - (input.backward === true ? 1 : 0)
  const side = (input.right === true ? 1 : 0) - (input.left === true ? 1 : 0)
  if (up === 0 && side === 0) {
    velocity.x = velocity.y = velocity.z = 0
    return { x: from.x, y: from.y, z: from.z }
  }
  const { forward, right } = getBasis(ladder.yaw)
  const ahead = (from.x - ladder.at[0]) * forward.x + (from.z - ladder.at[2]) * forward.z
  // Over the top (the feet above `height`, in the LADDER_OVER_TOP band), W
  // carries the climber forward over the edge instead of further up.
  const overTop = up > 0 && from.y - STANDING_CENTRE - ladder.at[1] > ladder.height
  // Going down, drawn only as far in as the capsule's front at the rungs, so
  // the edge of the floor above cannot hold the capsule (see "The ends").
  const hold = up < 0 ? PLAYER_CAPSULE_RADIUS : LADDER_HOLD
  const pull = overTop ? CLIMB_SPEED : Math.max(-CLIMB_SPEED, Math.min(CLIMB_SPEED, (-hold - ahead) / FIXED_DT))
  velocity.x = (right.x * side) * CLIMB_SPEED + forward.x * pull
  velocity.y = overTop ? 0 : up * CLIMB_SPEED
  velocity.z = (right.z * side) * CLIMB_SPEED + forward.z * pull
  const desired = { x: velocity.x * FIXED_DT, y: velocity.y * FIXED_DT, z: velocity.z * FIXED_DT }
  // Moving only sideways, the climber leaves the volume with the velocity of
  // the first tick of a fall, never exactly 0: vy === 0 is standing, and a
  // player who let go in mid-air must not count as standing (or jump) on the
  // next tick. Inside the volume the next tick overwrites it unread.
  if (up === 0) velocity.y = GRAVITY.y * FIXED_DT
  return controllerMove(character, desired, from, false)
}

/**
 * True when the controller's last move rose further than the jump alone,
 * and touched a surface too steep to climb on the way: it rode up an edge
 * (see "Jumping"). Rising along a walkable slope also gains height, but
 * every surface it touches is within the climb angle.
 */
function rodeUpAnEdge(character, from, next, desired) {
  if (next.y - from.y <= desired.y + JUMP_RIDE_TOLERANCE) return false
  const { controller } = character
  for (let i = 0; i < controller.numComputedCollisions(); i++) {
    if (controller.computedCollision(i).normal1.y < MIN_CLIMB_NORMAL_Y) return true
  }
  return false
}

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

/**
 * The controller's answer for this tick's move, as the position it ends at.
 * With `autostep` false the controller's auto-step is switched off for this
 * one call; it is switched back on with the settings shared/physics.js gives
 * every controller.
 */
function controllerMove(character, desired, from, autostep) {
  const { controller, collider } = character
  if (!autostep) controller.disableAutostep()
  controller.computeColliderMovement(collider, desired, LEVEL_ONLY)
  if (!autostep) controller.enableAutostep(CHARACTER_STEP_HEIGHT, CHARACTER_STEP_MIN_WIDTH, false)
  const move = controller.computedMovement()
  return { x: from.x + move.x, y: from.y + move.y, z: from.z + move.z }
}

/**
 * Sweep the capsule straight down from `next`. time_of_impact is the
 * distance to the ground itself (the sweep moves one unit per unit of time),
 * so the skin is added to the reach. normal1 is the normal of the level's
 * surface at the hit, witness1 the point it hit (in world space: the level
 * collider sits at the origin). Null when nothing is hit, or the player is
 * rising.
 */
function groundBelow(character, next, rotation, wasGrounded) {
  // A rising player has no ground: the sweep reaches one skin below the
  // capsule, so it would find the floor they just jumped off and land them.
  if (character.velocity.y > 0) return null
  const reach = wasGrounded ? CHARACTER_SNAP_DISTANCE : CHARACTER_SKIN
  return character.world.castShape(next, rotation, DOWN, character.collider.shape, 0, CHARACTER_SKIN + reach, true, LEVEL_ONLY)
}

/**
 * False when the controller's move shows one of the two auto-step mistakes
 * described under "Checking the controller's step": the capsule ends inside
 * the level, or a standing player ends on something that rises more than
 * CHARACTER_STEP_HEIGHT above the ground they stood on.
 */
function moveIsSound(character, next, rotation, ground, from) {
  const { world, collider } = character
  if (world.intersectionWithShape(next, rotation, collider.shape, LEVEL_ONLY) !== null) return false
  if (!ground) return true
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

  // On a ladder the player climbs, and none of the walking below applies.
  const from = body.translation()
  const ladder = climbedLadder(character, from, input, basis)
  if (ladder) {
    body.setNextKinematicTranslation(climb(character, ladder, input, from))
    return
  }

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

  // 4. Jump and gravity. A grounded player keeps the vertical velocity out of
  //    the move; if the ground check below finds no ground, it is already the
  //    velocity of the first tick of the fall. A jump (see "Jumping") sets
  //    the vertical velocity before gravity, so from here on a player taking
  //    off is treated as one who was already in the air.
  if (isGrounded(character) && input.jump === true) velocity.y = JUMP_SPEED
  const wasGrounded = isGrounded(character)
  velocity.y += GRAVITY.y * FIXED_DT

  // 5. Ask the controller how far the capsule can actually go. Auto-step is
  //    for walking: in the air it is off (see "Jumping"). A walking player's
  //    move is asked for again without it if the answer is one of
  //    auto-step's mistakes (see "Checking the controller's step").
  const desired = { x: velocity.x * FIXED_DT, y: wasGrounded ? 0 : velocity.y * FIXED_DT, z: velocity.z * FIXED_DT }
  let next = controllerMove(character, desired, from, wasGrounded)
  if (velocity.y > 0 && rodeUpAnEdge(character, from, next, desired)) {
    next = controllerMove(character, { x: 0, y: desired.y, z: 0 }, from, false)
  }
  let ground = groundBelow(character, next, rotation, wasGrounded)
  if (wasGrounded && !moveIsSound(character, next, rotation, ground, from)) {
    next = controllerMove(character, desired, from, false)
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
