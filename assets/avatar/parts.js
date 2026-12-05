// The player avatar's body: one solid part per bone (design.md D12, A4).
//
// Read skeleton.js first: it lists the joints and where they are. Each part
// below is an SDF tree (src/bake/sdf.js) modelled in the BIND pose, directly
// in character space: metres, +Y up, the avatar faces +Z, its LEFT is +X, the
// origin is on the ground between the feet. PARTS maps a bone's name to its
// part. The bake (src/bake/avatar.js) meshes every part on its own and gives
// all of a part's triangles that bone's index, which is the whole of the
// "skinning": a part moves rigidly with its bone, like a piece of an action
// figure.
//
// HOW THE JOINTS STAY CLOSED. Nothing stretches, so a joint is closed by
// overlap: the part that hangs from a joint reaches about half its own width
// PAST the joint, into the part above. A box turning around a point inside
// it always covers the ball around that point that fits in the box, so that
// ball stays filled whatever the angle, and as long as it reaches into the
// parent part no gap can open. What does show at a sharp bend is the corner
// of one box poking out of the other, which is how a toy figure's knee looks
// too. When changing a part, keep its end past the joint by half its width;
// `limb()` does that for the arms and legs, and test/avatar.test.js checks
// every joint.
//
// THE LOOK. Boxes, not capsules: the mesher rounds every box edge by about
// half a cell, so a box comes out as a bevelled block, and its flat faces are
// merged into few triangles afterwards (about 108 per box). That keeps the
// figure under the budget of 1500 triangles (a crowd of 200 is drawn every
// frame) and matches the flat-shaded world. The parts are chunky on purpose:
// the figure is seen from 8 m behind, where an arm 15 cm wide is a few
// pixels.
//
// MATERIALS are palette names (src/bake/palette.js). 'player' is special:
// the avatar shader replaces it with the player's own colour, so the jacket
// (chest and upper arms) tells players apart from any side. The dark visor
// marks the front of the head.
//
// The figure is 1.9 m tall and 0.61 m wide, inside the 2 m by 1 m capsule.
// Poses reach outside the capsule (a running leg, the arms in the fall);
// the capsule is what collides, the figure is only drawn.

import { box, translate, union } from '../../src/bake/sdf.js'
import { RIG } from './skeleton.js'

/**
 * Grid cell for meshing the parts, in metres. It sets how wide the bevel on
 * every box edge is (about half a cell). The thinnest parts are 14 cm, close
 * to three cells, and the mesher needs two to hold a shape at all.
 */
export const CELL_SIZE = 0.05

/** A box given by its two corners instead of a centre and a size. */
function block(min, max, material) {
  const size = max.map((v, i) => v - min[i])
  const centre = max.map((v, i) => (v + min[i]) / 2)
  return translate(centre, box(size, material))
}

/**
 * A limb segment that hangs straight down from `bone`'s joint to `child`'s:
 * a box `width` wide and deep around the line between the two joints,
 * reaching half its width past each (see "how the joints stay closed").
 */
function limb(bone, child, width, material) {
  const [x, top, z] = RIG.bindPositions[RIG.index.get(bone)]
  const bottom = RIG.bindPositions[RIG.index.get(child)][1]
  const h = width / 2
  return block([x - h, bottom - h, z - h], [x + h, top + h, z + h], material)
}

/**
 * Forearm and hand in one box. The forearm bone has no child joint, so the
 * length is given here: 36 cm below the elbow, the lowest 12 cm of it a dark
 * mitten. The mitten is a second box exactly flush with the first and listed
 * first, so it changes the material there and not the shape.
 */
function forearm(bone) {
  const [x, elbow] = RIG.bindPositions[RIG.index.get(bone)]
  return union(
    block([x - 0.07, elbow - 0.36, -0.07], [x + 0.07, elbow - 0.24, 0.07], 'metal.dark'),
    block([x - 0.07, elbow - 0.36, -0.07], [x + 0.07, elbow + 0.07, 0.07], 'paint.white'),
  )
}

/** A boot: the sole is on y = 0 and covers the heel and toe points of SOLES in skeleton.js. */
function foot(bone) {
  const [x] = RIG.bindPositions[RIG.index.get(bone)]
  return block([x - 0.09, 0, -0.1], [x + 0.09, 0.14, 0.2], 'paint.white')
}

export const PARTS = {
  hips: block([-0.2, 0.86, -0.12], [0.2, 1.12, 0.12], 'metal.dark'),
  // From 10 cm below the waist joint (so it stays inside the hips when the
  // chest leans and twists) up to the shoulders.
  chest: block([-0.2, 1.06, -0.13], [0.2, 1.58, 0.13], 'player'),
  // A helmet with no neck: it starts 5 cm below the neck joint, inside the
  // chest, so that nodding (14 degrees in the fall) opens no gap behind it.
  // The visor is flush with the front (+Z) face, like the mitten above.
  head: union(
    block([-0.12, 1.69, 0], [0.12, 1.81, 0.15], 'glass.dark'),
    block([-0.15, 1.53, -0.14], [0.15, 1.9, 0.15], 'paint.white'),
  ),

  upperArmL: limb('upperArmL', 'forearmL', 0.15, 'player'),
  upperArmR: limb('upperArmR', 'forearmR', 0.15, 'player'),
  forearmL: forearm('forearmL'),
  forearmR: forearm('forearmR'),

  thighL: limb('thighL', 'shinL', 0.19, 'metal.dark'),
  thighR: limb('thighR', 'shinR', 0.19, 'metal.dark'),
  shinL: limb('shinL', 'footL', 0.16, 'metal.dark'),
  shinR: limb('shinR', 'footR', 0.16, 'metal.dark'),
  footL: foot('footL'),
  footR: foot('footR'),
}
