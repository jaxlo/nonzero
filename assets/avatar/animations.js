// The player avatar's animations: idle, run and fall (design.md D12, A4),
// the two emotes wave and pushups (D27), and climb (D28).
//
// Each clip is { name, loop, duration, pose }. `pose` is a pure function from
// a phase in [0, 1) to a pose: local joint rotations by joint name, plus an
// optional offset of the whole figure (see src/bake/rig.js for the format).
// The bake samples these into the pose texture; nothing here runs in the
// browser. Every clip but `wave` loops, so every term in a looping clip is a
// constant or a sine or cosine of a whole number of turns, which makes the
// pose at phase 1 the pose at phase 0. `wave` plays once (loop: false) and
// starts and ends in the idle's first pose, so switching to it and back to
// the idle does not jump.
//
// ANGLES are written in degrees through three helpers, one per axis. Which
// way is positive follows the right-hand rule in character space (+Y up,
// facing +Z, the avatar's LEFT is +X):
//   rx(a): an upright bone (hips, chest, head) leans FORWARD; a bone that
//          hangs down (arm, leg) swings BACK. Limbs swing forward with a
//          negative angle, knees bend with a positive one, elbows with a
//          negative one.
//   ry(a): turns to the avatar's left.
//   rz(a): a hanging limb swings toward +X: away from the body for the left
//          arm and leg, across the body for the right ones.
//
// LEFT AND RIGHT. A run is the same motion on both sides, half a cycle
// apart. To keep that true by construction, runLimb() below builds one
// side's arm and leg from a phase, and the run calls it twice: once with the
// phase for the left side, once with phase + 0.5 mirrored for the right.
// Mirroring left to right keeps rx angles and negates ry and rz angles.
// The middle bones (hips, chest, head) must then use rx terms that repeat
// every half cycle and ry / rz terms that change sign every half cycle.
//
// THE RUN. The player moves at MOVEMENT_SPEED = 10 m/s (shared/constants.js),
// which is a sprint. One cycle (a left step and a right step) lasts 0.5 s
// and so covers 5 m: two 2.5 m steps, four steps a second. A human sprinter
// at 10 m/s takes steps of about 2.2 m at about 4.5 a second, so this is a
// slightly long and slightly slow sprint stride, chosen because a slower
// cycle reads more clearly at a distance. Steps that long are mostly
// flight: no leg position reaches 2.5 m, and each foot is on the ground
// only briefly, under the body. If MOVEMENT_SPEED changes, keep
// duration = 5 m / speed, or the feet will visibly slide.
//
// FEET AND THE GROUND. The rig has no inverse kinematics, so nothing aims a
// foot at the floor. The idle never moves its legs. The run gives the hips a
// smooth bounce and then measures, once, how low the soles get over the
// whole cycle (lowestSole and RUN_GROUND below) and raises the figure by
// exactly that much. The lowest moment of each foot then touches y = 0 and
// nothing goes below it, whatever the joint angles are changed to.

import { quatFromAxisAngle, quatMultiply } from '../../src/bake/quat.js'
import { applyBone, solvePose } from '../../src/bake/rig.js'
import { FINGERTIPS, RIG, SOLES } from './skeleton.js'

/** Rows of the pose texture per clip. 32 rows over the 0.5 s run is one row per 60 Hz display frame. */
export const FRAMES_PER_CLIP = 32

const DEGREES = Math.PI / 180
const TURN = 2 * Math.PI
const rx = (degrees) => quatFromAxisAngle([1, 0, 0], degrees * DEGREES)
const ry = (degrees) => quatFromAxisAngle([0, 1, 0], degrees * DEGREES)
const rz = (degrees) => quatFromAxisAngle([0, 0, 1], degrees * DEGREES)

/**
 * Where marker points (SOLES or FINGERTIPS of skeleton.js) end up in a pose,
 * in character space.
 */
function markersIn(markers, pose) {
  const { q, t } = solvePose(RIG, pose)
  return markers.map(({ bone, point }) => {
    const i = RIG.index.get(bone)
    return applyBone(q[i], t[i], point)
  })
}

/**
 * The height of the lowest sole corner for these joint rotations, with the
 * figure at its bind height. 0 means a foot is exactly on the ground.
 */
const lowestSole = (rotations) => Math.min(...markersIn(SOLES, { rotations }).map((p) => p[1]))

// ------------------------------------------------------ reaching a point ----
// The emotes and the climb put a hand or a foot ON something (the floor, a
// rung), which joint angles alone cannot promise. reach() is the smallest
// inverse kinematics that can: two bones in the figure's side plane (y, z),
// a shoulder or hip at one end, and the angles that put the far end on a
// target. Everything it moves turns about X only, so a child's local angle
// is its world angle minus its parent's, and angles add up like numbers.

/** The rx angle (radians) that turns a hanging bone, (0, -1, 0), to point along (dy, dz): rx(a) gives (0, -cos a, -sin a). */
const hangAngle = (dy, dz) => Math.atan2(-dz, -dy)

/**
 * The world rx angles (radians) of an upper and a lower bone, of lengths
 * `upper` and `lower`, that reach from `joint` to `target` (both [y, z]).
 * `bend` +1 puts the middle joint behind the line from joint to target (an
 * elbow), -1 in front of it (a knee). A target out of reach gets the
 * straight limb pointing at it.
 */
function reach(joint, target, upper, lower, bend) {
  const dy = target[0] - joint[0]
  const dz = target[1] - joint[1]
  const distance = Math.min(Math.max(Math.hypot(dy, dz), Math.abs(upper - lower) + 1e-6), upper + lower)
  const cosine = (upper * upper + distance * distance - lower * lower) / (2 * upper * distance)
  const first = hangAngle(dy, dz) + bend * Math.acos(Math.min(1, Math.max(-1, cosine)))
  const middle = [joint[0] - upper * Math.cos(first), joint[1] - upper * Math.sin(first)]
  return [first, hangAngle(target[0] - middle[0], target[1] - middle[1])]
}

const rxRadians = (radians) => quatFromAxisAngle([1, 0, 0], radians)
const yz = (point) => [point[1], point[2]]
// Bone lengths, from skeleton.js; a forearm reaches 0.41 m to the
// fingertips (FINGERTIPS) and 0.33 m to the middle of the palm.
const UPPER_ARM = 0.3
const THIGH = 0.44
const SHIN = 0.42
const TO_FINGERTIPS = 0.41
const TO_PALM = 0.33

// ---------------------------------------------------------------- idle ----
// Standing, breathing once every 4 s. The legs and hips do not move at all,
// so the feet stay planted without any correction. The chest rocks by one
// and a half degrees, the head cancels most of it to keep the gaze level,
// and the arms hang slightly out and bent so the figure does not look like
// the bind pose.
function idle(phase) {
  const breath = Math.sin(phase * TURN)
  // The arms trail the chest by a quarter cycle, which reads as weight.
  const sway = Math.sin((phase - 0.25) * TURN)
  return {
    rotations: {
      chest: rx(1.5 * breath),
      head: rx(-1.2 * breath),
      upperArmL: quatMultiply(rz(5 + 0.8 * breath), rx(2 * sway)),
      upperArmR: quatMultiply(rz(-5 - 0.8 * breath), rx(2 * sway)),
      forearmL: rx(-10 - 1.5 * sway),
      forearmR: rx(-10 - 1.5 * sway),
    },
  }
}

// ----------------------------------------------------------------- run ----
// One side's leg and arm. `phase` is that side's own phase; `side` is +1 for
// the left and -1 for the right and flips the sideways (rz) angles.
//
// The leg's cycle, by its own phase: 0.25 thigh furthest forward with the
// knee high; 0.45 the foot comes down ahead of the hips; 0.55 it touches
// the ground under the hips, on the ball of the foot; 0.75 it is furthest
// behind, heel kicking up; 0.9 it is folded and swinging through.
function runLimb(phase, side) {
  const swing = Math.sin(phase * TURN)
  // The thigh swings from 26 degrees behind the hip to 70 in front, a
  // sprinter's range. The size of this swing sets how fast the foot travels
  // backward under the body: about 9 m/s when it touches down, close to the
  // 10 m/s at which the ground passes, so the planted foot barely slides.
  const thigh = 22 + 48 * swing
  // The knee is nearly straight while the foot carries weight (phase 0.55)
  // and folds to 110 degrees half a cycle later, while the leg swings
  // forward: a folded leg is short, so it clears the ground and swings fast.
  const knee = 15 + 95 * (0.5 + 0.5 * Math.cos((phase - 0.05) * TURN))
  // The ankle takes out half of the shin's tilt, so the sole stays closer
  // to level than the shin without ever being forced flat.
  const ankle = 0.5 * (thigh - knee)
  // The arm swings against the leg of the same side, elbow bent to about a
  // right angle and closing a little as the hand comes forward.
  const arm = -10 - 40 * swing
  const elbow = 90 - 15 * swing
  return {
    thigh: rx(-thigh),
    shin: rx(knee),
    foot: rx(ankle),
    upperArm: quatMultiply(rz(6 * side), rx(-arm)),
    forearm: rx(-elbow),
  }
}

function runRotations(phase) {
  const left = runLimb(phase, 1)
  const right = runLimb(phase + 0.5, -1)
  const swing = Math.sin(phase * TURN)
  // The hips turn toward the leg that is forward and the chest turns back
  // against them, as the arms do. Both lean into the run; the head tips
  // back up to look ahead.
  return {
    hips: quatMultiply(ry(-6 * swing), rx(8)),
    chest: quatMultiply(ry(12 * swing), rx(6)),
    head: quatMultiply(ry(-6 * swing), rx(-8)),
    thighL: left.thigh, shinL: left.shin, footL: left.foot,
    upperArmL: left.upperArm, forearmL: left.forearm,
    thighR: right.thigh, shinR: right.shin, footR: right.foot,
    upperArmR: right.upperArm, forearmR: right.forearm,
  }
}

// The hips rise and fall 6 cm, twice per cycle: lowest when a foot is under
// the body taking the weight (phase 0.05 for the right foot, 0.55 for the
// left), highest in the flight between two steps.
const runBounce = (phase) => -0.03 * Math.cos(2 * (phase - 0.05) * TURN)

// How far to raise the bouncing figure so that the lowest point any sole
// reaches in the whole cycle is exactly the ground. Measured at 256 phases,
// which include every phase the bake samples when FRAMES_PER_CLIP is a power
// of two up to 256.
const RUN_GROUND = (() => {
  let lowest = Infinity
  for (let i = 0; i < 256; i++) {
    lowest = Math.min(lowest, lowestSole(runRotations(i / 256)) + runBounce(i / 256))
  }
  return -lowest
})()

function run(phase) {
  return { rotations: runRotations(phase), root: [0, RUN_GROUND + runBounce(phase), 0] }
}

// ---------------------------------------------------------------- fall ----
// Dropping through the air: arms thrown up and out, knees drawn up, the
// legs pedalling slowly against each other. The body is not grounded; the
// capsule is in the air whenever this clip plays.
function fall(phase) {
  const flail = Math.sin(phase * TURN)
  const flutter = Math.cos(phase * TURN)
  return {
    rotations: {
      hips: rx(-6),
      chest: rx(-6),
      head: rx(14),
      upperArmL: quatMultiply(rz(115 + 10 * flail), rx(-15 * flutter)),
      upperArmR: quatMultiply(rz(-115 + 10 * flail), rx(15 * flutter)),
      forearmL: rx(-25 - 10 * flail),
      forearmR: rx(-25 + 10 * flail),
      thighL: quatMultiply(rz(10), rx(-30 - 12 * flail)),
      thighR: quatMultiply(rz(-10), rx(-30 + 12 * flail)),
      shinL: rx(45 + 15 * flutter),
      shinR: rx(45 - 15 * flutter),
      footL: rx(20),
      footR: rx(20),
    },
  }
}

// ---------------------------------------------------------------- wave ----
// Key 1 (design.md D27): the right hand goes up, waves four times, comes
// down; once, over 2 s. Everything but the right arm holds the idle's first
// pose, and the raise is 0 at both ends, so the clip starts and ends exactly
// where the idle starts. The upper arm goes out to the side, a little above
// the shoulder (110 degrees from hanging); the forearm stands up from the
// elbow (65 more, so it leans just past upright over the head) and swings
// 25 degrees either way, twice a second.
const smoothstep = (x) => {
  const t = Math.min(1, Math.max(0, x))
  return t * t * (3 - 2 * t)
}

function wave(phase) {
  const { rotations } = idle(0)
  // Up in the first 0.4 s, down in the last 0.4 s.
  const raise = smoothstep(phase / 0.2) * smoothstep((1 - phase) / 0.2)
  const shake = 25 * raise * Math.sin(4 * phase * TURN)
  return {
    rotations: {
      ...rotations,
      head: quatMultiply(rotations.head, rz(4 * raise)),
      // Turned on top of the idle's own angles, which they equal at raise 0.
      upperArmR: quatMultiply(rz(-105 * raise), quatMultiply(rotations.upperArmR, rx(-15 * raise))),
      forearmR: quatMultiply(rz(-65 * raise + shake), rotations.forearmR),
    },
  }
}

// ------------------------------------------------------------- pushups ----
// Key 2 (design.md D27): push-ups, one every 1.6 s, until the player moves.
// The capsule stays upright; only the drawing lies down. The whole figure
// leans forward about its hips (the root) from 71 degrees off upright with
// the arms nearly straight to 85 with them bent, and is then moved so that
// the tips of its shoes rest on the floor at TOE_Z; the arms are solved with reach() so the
// fingertips rest on the floor at HAND_Z, elbows going back toward the
// feet. Both are measured once, at the top of the push-up: there the hips
// are over the figure's origin (the capsule's axis) and the hands under
// the shoulders. The head points to +Z, the way the figure faces.
// The test checks that no part goes below the floor and the body is low.
// Measured: at a lean of 71 degrees the shoulders are 0.68 m above the
// toes, just under the arm's 0.71 m to the fingertips; at 85 they are
// 0.33 m up and the front of the jacket about 0.12 m off the floor.
const PUSHUP_UP = 71 // degrees off upright, at the top
const PUSHUP_DOWN = 85 // at the bottom

// The tip of each shoe: its last section (parts.js), 0.2 m in front of the
// ankle and 0 to 3.5 cm high. Leaning forward, the shoes point at the floor
// and these are what touch it.
const SHOE_TIPS = ['footL', 'footR'].flatMap((bone, k) => [0, 0.035].map((y) => ({ bone, point: [k === 0 ? 0.11 : -0.11, y, 0.2] })))

/** The pose of the body and legs at a lean, toes on the floor at z = toeZ; the arms are added by pushups(). */
function pushupBody(lean, toeZ) {
  const rotations = { hips: rx(lean), head: rx(-20) }
  const toes = markersIn(SHOE_TIPS, { rotations })
  const toe = toes.reduce((low, p) => (p[1] < low[1] ? p : low))
  return { rotations, root: [0, -toe[1], toeZ - toe[2]] }
}

const [TOE_Z, HAND_Z] = (() => {
  const { joints } = solvePose(RIG, pushupBody(PUSHUP_UP, 0))
  const hips = joints[RIG.index.get('hips')][2]
  return [-hips, joints[RIG.index.get('upperArmL')][2] - hips]
})()

function pushups(phase) {
  const down = 0.5 - 0.5 * Math.cos(phase * TURN) // 0 at the top, 1 at the bottom
  const lean = PUSHUP_UP + (PUSHUP_DOWN - PUSHUP_UP) * down
  const body = pushupBody(lean, TOE_Z)
  const { joints } = solvePose(RIG, body)
  const rotations = { ...body.rotations }
  for (const [side, sign] of [['L', 1], ['R', -1]]) {
    const shoulder = yz(joints[RIG.index.get(`upperArm${side}`)])
    const [upper, lower] = reach(shoulder, [0, HAND_Z], UPPER_ARM, TO_FINGERTIPS, 1)
    // The chest does not turn, so the upper arm's parent is at the lean.
    rotations[`upperArm${side}`] = quatMultiply(rxRadians(upper - lean * DEGREES), rz(8 * sign))
    rotations[`forearm${side}`] = rxRadians(lower - upper)
  }
  return { rotations, root: body.root }
}

// --------------------------------------------------------------- climb ----
// On a ladder (design.md D28), facing it: the ladder's rungs are in front
// of the figure, hands at z = 0.42 and feet at 0.25 (the capsule's radius
// is 0.5), RUNG = 0.3 m apart. The left hand and the right foot move
// together, then the right hand and the left foot. Each limb takes two
// rungs per cycle: half the cycle gripping, while the body climbs past it
// (in the figure's own space the hand slides DOWN by one rung's height,
// 0.3 m), half reaching up to the next grip (up by 0.3 m, pulled back from
// the ladder on the way). So one cycle is 0.6 m of climbing: the
// `duration` below is that at D28's climb speed of 3 m/s, and the runtime
// should advance the phase by the height climbed / 0.6 m, as the run does
// by distance. The feet stand 0.15 to 0.45 m above the figure's origin:
// where the figure is drawn on the ladder is the runtime's choice.
// reach() puts the hands and the ankles exactly on those points.
const RUNG = 0.3
const CLIMB_CYCLE_METRES = 2 * RUNG
const CLIMB_SPEED = 3 // metres per second, design.md D28

/** A limb's height in its own cycle: rising over the first half (reaching), falling over the second (gripping), 0 to 1. */
const climbHeight = (phase) => (phase < 0.5 ? 2 * phase : 2 - 2 * phase)
/** How far the limb is pulled back from the rungs: only while reaching. */
const climbPull = (phase) => Math.max(0, Math.sin(phase * TURN))

function climb(phase) {
  const lean = 6 // toward the ladder
  const rotations = { hips: rx(lean), head: rx(-20) }
  const { joints } = solvePose(RIG, { rotations })
  const at = (bone) => yz(joints[RIG.index.get(bone)])
  for (const [side, own, other] of [['L', 0, 0.5], ['R', 0.5, 0]]) {
    const hand = (phase + own) % 1
    const [upper, lower] = reach(at(`upperArm${side}`), [1.55 + RUNG * climbHeight(hand), 0.42 - 0.1 * climbPull(hand)], UPPER_ARM, TO_PALM, 1)
    rotations[`upperArm${side}`] = rxRadians(upper - lean * DEGREES)
    rotations[`forearm${side}`] = rxRadians(lower - upper)
    // The foot moves with the other side's hand.
    const foot = (phase + other) % 1
    const [thigh, shin] = reach(at(`thigh${side}`), [0.15 + RUNG * climbHeight(foot), 0.25 - 0.08 * climbPull(foot)], THIGH, SHIN, -1)
    rotations[`thigh${side}`] = rxRadians(thigh - lean * DEGREES)
    rotations[`shin${side}`] = rxRadians(shin - thigh)
    rotations[`foot${side}`] = rxRadians(-shin) // the sole level, on the rung
  }
  return { rotations }
}

export const CLIPS = [
  { name: 'idle', loop: true, duration: 4, pose: idle },
  { name: 'run', loop: true, duration: 0.5, pose: run },
  { name: 'fall', loop: true, duration: 0.8, pose: fall },
  // The emotes (design.md D27); their names are the emote ids of the wire
  // (EMOTES in src/shared/protocol.js).
  { name: 'wave', loop: false, duration: 2, pose: wave },
  { name: 'pushups', loop: true, duration: 1.6, pose: pushups },
  { name: 'climb', loop: true, duration: CLIMB_CYCLE_METRES / CLIMB_SPEED, pose: climb },
]
