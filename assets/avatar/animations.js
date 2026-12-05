// The player avatar's animations: idle, run and fall (design.md D12, A4).
//
// Each clip is { name, loop, duration, pose }. `pose` is a pure function from
// a phase in [0, 1) to a pose: local joint rotations by joint name, plus an
// optional offset of the whole figure (see src/bake/rig.js for the format).
// The bake samples these into the pose texture; nothing here runs in the
// browser. All three clips loop, so every term below is a constant or a
// sine or cosine of a whole number of turns, which makes the pose at phase 1
// the pose at phase 0.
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
import { RIG, SOLES } from './skeleton.js'

/** Rows of the pose texture per clip. 32 rows over the 0.5 s run is one row per 60 Hz display frame. */
export const FRAMES_PER_CLIP = 32

const DEGREES = Math.PI / 180
const TURN = 2 * Math.PI
const rx = (degrees) => quatFromAxisAngle([1, 0, 0], degrees * DEGREES)
const ry = (degrees) => quatFromAxisAngle([0, 1, 0], degrees * DEGREES)
const rz = (degrees) => quatFromAxisAngle([0, 0, 1], degrees * DEGREES)

/**
 * The height of the lowest sole corner for these joint rotations, with the
 * figure at its bind height. 0 means a foot is exactly on the ground.
 */
function lowestSole(rotations) {
  const { q, t } = solvePose(RIG, { rotations })
  let lowest = Infinity
  for (const { bone, point } of SOLES) {
    const i = RIG.index.get(bone)
    lowest = Math.min(lowest, applyBone(q[i], t[i], point)[1])
  }
  return lowest
}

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

export const CLIPS = [
  { name: 'idle', loop: true, duration: 4, pose: idle },
  { name: 'run', loop: true, duration: 0.5, pose: run },
  { name: 'fall', loop: true, duration: 0.8, pose: fall },
]
