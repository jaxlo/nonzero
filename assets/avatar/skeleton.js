// The player avatar's skeleton: 13 joints, as plain data (design.md D12, A4).
//
// Read src/bake/rig.js first for what a joint, the bind pose and character
// space are. In short: +Y up, the avatar faces +Z, its LEFT side is +X, the
// origin is on the ground between the feet, units are metres.
//
// The figure is drawn to fit the player's collision capsule: 2 m tall and
// 0.5 m in radius, standing on y = 0. The joints leave room for the parts
// that will be modelled around them (a head on top of the neck joint, feet
// under the ankles), so the tallest joint is well below 2 m:
//
//   y (m)   joint                         x (m)
//   1.58    head (base of the neck)       0
//   1.50    upperArmL / upperArmR         +0.23 / -0.23   shoulders
//   1.20    forearmL / forearmR           +0.23 / -0.23   elbows
//   1.16    chest (waist)                 0
//   1.00    hips (the root)               0
//   0.94    thighL / thighR               +0.11 / -0.11   hip joints
//   0.50    shinL / shinR                 +0.11 / -0.11   knees
//   0.08    footL / footR                 +0.11 / -0.11   ankles
//
// The bind pose is standing upright with straight legs and the arms hanging
// straight down. Arms down, not a T-pose, because the parts are modelled in
// the bind pose and must stay inside the 0.5 m capsule radius there; a
// T-pose would be 1.2 m wide.
//
// There are no hand or toe joints: a forearm part includes the hand, a foot
// part includes the toes. Thirteen bones is 26 texels per row of the pose
// texture, and fewer bones means fewer rigid parts for a crowd of 200.
//
// The upper arm and forearm are 0.30 m each, the thigh 0.44 m, the shin
// 0.42 m. The legs are a little long for the height (the hip joint is at
// half of a 1.88 m figure); a long-legged figure reads better from the
// third-person camera 8 m behind.

import { createRig } from '../../src/bake/rig.js'

export const JOINTS = [
  { name: 'hips', parent: null, offset: [0, 1.0, 0] },
  { name: 'chest', parent: 'hips', offset: [0, 0.16, 0] },
  { name: 'head', parent: 'chest', offset: [0, 0.42, 0] },

  { name: 'upperArmL', parent: 'chest', offset: [0.23, 0.34, 0] },
  { name: 'forearmL', parent: 'upperArmL', offset: [0, -0.3, 0] },
  { name: 'upperArmR', parent: 'chest', offset: [-0.23, 0.34, 0] },
  { name: 'forearmR', parent: 'upperArmR', offset: [0, -0.3, 0] },

  { name: 'thighL', parent: 'hips', offset: [0.11, -0.06, 0] },
  { name: 'shinL', parent: 'thighL', offset: [0, -0.44, 0] },
  { name: 'footL', parent: 'shinL', offset: [0, -0.42, 0] },
  { name: 'thighR', parent: 'hips', offset: [-0.11, -0.06, 0] },
  { name: 'shinR', parent: 'thighR', offset: [0, -0.44, 0] },
  { name: 'footR', parent: 'shinR', offset: [0, -0.42, 0] },
]

/** The joints above, validated and indexed for the kinematics. */
export const RIG = createRig(JOINTS)

// The corners of the soles: bind-pose points, in character space, that move
// with a foot bone. They mark where the underside of each foot is, 8 cm
// below the ankle, from 7 cm behind it (heel) to 17 cm in front (toe). The
// animations use them to keep the feet on the ground, the tests use them to
// check that, and the foot parts should be modelled to match: nothing on a
// foot bone below y = 0 in the bind pose.
export const SOLES = [
  { bone: 'footL', point: [0.11, 0, -0.07] },
  { bone: 'footL', point: [0.11, 0, 0.17] },
  { bone: 'footR', point: [-0.11, 0, -0.07] },
  { bone: 'footR', point: [-0.11, 0, 0.17] },
]

// The fingertips: where the hand of each forearm part ends in the bind pose,
// 0.41 m below the elbow (the hands of parts.js end at y = 0.79). The
// push-ups put them on the floor.
export const FINGERTIPS = [
  { bone: 'forearmL', point: [0.23, 0.79, 0.012] },
  { bone: 'forearmR', point: [-0.23, 0.79, 0.012] },
]
