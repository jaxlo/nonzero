// The player avatar's body: a man in a suit and a fedora, one rigid part per
// bone (design.md D12, D26, A4).
//
// Read skeleton.js first: it lists the joints and where they are. Each part
// below is a mesh modelled in the BIND pose, directly in character space:
// metres, +Y up, the avatar faces +Z, its LEFT is +X, the origin is on the
// ground between the feet. PARTS maps a bone's name to its part. The bake
// (src/bake/avatar.js) gives all of a part's triangles that bone's index,
// which is the whole of the "skinning": a part moves rigidly with its bone,
// like a piece of an action figure.
//
// THE LOOK (D26). Inspired by Superhot: low poly and faceted, with natural
// proportions. Every piece is a loft (src/bake/thin.js): a solid through a
// few rings of eight corners, each ring a rectangle with its corners cut
// (ring() below). Changing a ring's width and depth from one to the next
// gives a limb that tapers, a jacket with a waist and padded shoulders, a
// head with a jaw; the quads between rings are not quite planar, and their
// two triangles are the facets. No grid and no mesher: the triangles are
// written directly, so every edge is crisp, and the figure costs what its
// rings say (the count is in design.md D26). Meshing boxes on a grid, the
// first figure, gave either bevelled blocks (soft) or plain boxes (sharp).
//
// HOW THE JOINTS STAY CLOSED. Nothing stretches, so a joint is closed by
// overlap: the part that hangs from a joint fills a ball around the joint,
// and the joint lies inside the parent part too. A part turning about a
// point inside it keeps that ball filled at every angle, so no gap can open;
// what shows at a sharp bend is one piece passing into the other, as at a
// toy figure's knee. test/avatar.test.js checks every joint.
//
// PIECES OVERLAP. A part may be several lofts laid over each other (the
// shirt, tie and lapels on the jacket's front, the cuff in the sleeve, the
// band on the hat). Each is a closed solid; where one shows in front of
// another it stands at least 5 mm proud, so the two never fight over depth.
//
// MATERIALS are palette names (src/bake/palette.js). Two are special: the
// avatar shader replaces 'player' with the player's own colour (the suit
// and the hat) and 'skin' with the player's skin tone (head, neck, hands).
// The shirt, tie, hat band and shoes are fixed entries.
//
// The figure is 1.95 m tall to the top of the hat and 0.58 m across the
// shoulders, inside the 2 m by 1 m capsule. Poses reach outside the capsule
// (a running leg, the arms in the fall); the capsule is what collides, the
// figure is only drawn.

import { loft, mergeMeshes } from '../../src/bake/thin.js'
import { RIG } from './skeleton.js'

const SUIT = 'player'
const SKIN = 'skin'
const SHIRT = 'paint.white'
const TIE = 'paint.black'
const SHOES = 'paint.black'

/**
 * A horizontal ring of eight corners at height y: a rectangle `hw` to each
 * side (x) and `hd` to front and back (z) around (cx, cz), with each corner
 * cut off by `cut` of the half sizes. 0.3 reads as a faceted round; the
 * front face stays flat and wide, which is where the shirt and tie sit.
 */
function ring(y, hw, hd, { cx = 0, cz = 0, cut = 0.3 } = {}) {
  const a = hw * (1 - cut)
  const b = hd * (1 - cut)
  return [
    [cx + hw, y, cz + b], [cx + a, y, cz + hd], [cx - a, y, cz + hd], [cx - hw, y, cz + b],
    [cx - hw, y, cz - b], [cx - a, y, cz - hd], [cx + a, y, cz - hd], [cx + hw, y, cz - b],
  ]
}

/** A flat piece on the front: a convex outline in x and y, from depth z0 to z1. */
function slab(outline, z0, z1, material) {
  return loft([outline.map(([x, y]) => [x, y, z0]), outline.map(([x, y]) => [x, y, z1])], { material })
}

/** The x of a bone's joint: arms and legs are modelled around it. */
const jointX = (bone) => RIG.bindPositions[RIG.index.get(bone)][0]

// ------------------------------------------------------------------ body --

// The jacket: hem, waist, chest, padded shoulders, the slope to the neck
// and a collar round it. The shoulder ring is 0.25 m to each side so that
// the shoulder joints (0.23 m out) lie inside it.
const jacket = loft([
  ring(0.93, 0.19, 0.125),
  ring(1.1, 0.165, 0.115),
  ring(1.32, 0.185, 0.13),
  ring(1.51, 0.25, 0.12, { cut: 0.4 }),
  ring(1.565, 0.17, 0.095),
  ring(1.62, 0.075, 0.07, { cut: 0.4 }),
], { material: SUIT })

// The front, over the jacket's flat front face (about z = 0.125 there): a
// V of shirt, a tie in front of it, and a lapel on each side of the V. A
// lapel is a triangle whose inner edge runs down the V and whose outer
// corner is the notch below the shoulder.
const shirt = slab([[-0.075, 1.5], [0.075, 1.5], [0, 1.27]], 0.08, 0.131, SHIRT)
const tie = slab([[-0.018, 1.49], [0.018, 1.49], [0.026, 1.31], [0, 1.27], [-0.026, 1.31]], 0.08, 0.145, TIE)
const lapel = (side) => slab([[side * 0.06, 1.52], [side * 0.135, 1.44], [side * 0.005, 1.27]], 0.09, 0.138, SUIT)

// The trousers' seat: hidden under the jacket except between the legs. Up to
// 1.2 m, so that the waist joint (1.16) lies inside it.
const pelvis = loft([ring(0.84, 0.18, 0.11), ring(1.0, 0.185, 0.12), ring(1.2, 0.155, 0.11)], { material: SUIT })

// ------------------------------------------------------------------ head --

// Neck and head on the head bone, the hat with them. The head is faceless
// (Superhot): chin forward, a jaw, cheekbones, a crown inside the hat. It is
// a little large for the height (0.18 m wide), which reads better at 8 m.
const neck = loft([ring(1.52, 0.055, 0.055), ring(1.66, 0.05, 0.05)], { material: SKIN })
const head = loft([
  ring(1.62, 0.05, 0.05, { cz: 0.035 }),
  ring(1.66, 0.075, 0.085, { cz: 0.02 }),
  ring(1.72, 0.09, 0.105, { cz: 0.005 }),
  ring(1.8, 0.092, 0.108, { cz: -0.005 }),
  ring(1.86, 0.07, 0.085, { cz: -0.01 }),
], { material: SKIN })

// The fedora. The brim is an oval of twelve corners, 1.5 cm thick, its sides
// turned up and its front dipped (the "snap" of a fedora's brim).
function brimRing(y) {
  return Array.from({ length: 12 }, (_, k) => {
    const angle = (k / 12) * 2 * Math.PI
    const x = Math.sin(angle) * 0.19
    const z = Math.cos(angle) * 0.215 - 0.005
    return [x, y + 0.025 * (x / 0.19) ** 2 - 0.012 * Math.max(0, z / 0.21), z]
  })
}
const brim = loft([brimRing(1.79), brimRing(1.805)], { material: SUIT })
// The crown narrows to the top, which is pinched at the front (its front
// corners pulled in) and dented along the middle (the fan of the top meets
// 2 cm below the rim of the top ring).
const crownTop = ring(1.945, 0.085, 0.105, { cz: -0.005 }).map(([x, y, z]) => [z > 0 ? x * 0.65 : x, y, z])
const crown = loft([
  ring(1.8, 0.112, 0.128, { cz: -0.005 }),
  ring(1.91, 0.102, 0.118, { cz: -0.005 }),
  crownTop,
], { material: SUIT, endCentre: [0, 1.925, -0.015] })
const band = loft([ring(1.805, 0.119, 0.135, { cz: -0.005 }), ring(1.84, 0.117, 0.133, { cz: -0.005 })], { material: TIE })

// ------------------------------------------------------------------ arms --

/** Shoulder to elbow: a sleeve whose top is the rounded cap of the shoulder. */
function upperArm(bone) {
  const cx = jointX(bone)
  return loft([
    ring(1.535, 0.045, 0.05, { cx }),
    ring(1.48, 0.064, 0.07, { cx }),
    ring(1.17, 0.05, 0.056, { cx }),
  ], { material: SUIT })
}

/**
 * Elbow to fingertips: the sleeve, a shirt cuff showing below it, and a
 * hand, flat across (its palm toward the body) and held a little forward.
 */
function forearm(bone) {
  const cx = jointX(bone)
  return mergeMeshes([
    loft([ring(1.24, 0.054, 0.058, { cx }), ring(0.97, 0.046, 0.05, { cx })], { material: SUIT }),
    loft([ring(0.985, 0.04, 0.044, { cx }), ring(0.95, 0.038, 0.042, { cx })], { material: SHIRT }),
    loft([
      ring(0.965, 0.025, 0.038, { cx, cz: 0.005 }),
      ring(0.9, 0.028, 0.048, { cx, cz: 0.012 }),
      ring(0.84, 0.022, 0.044, { cx, cz: 0.015 }),
      ring(0.79, 0.014, 0.03, { cx, cz: 0.012 }),
    ], { material: SKIN }),
  ])
}

// ------------------------------------------------------------------ legs --

/** Hip to knee: the trouser leg, widest at the top. */
function thigh(bone) {
  const cx = jointX(bone)
  return loft([ring(1.02, 0.085, 0.095, { cx }), ring(0.9, 0.088, 0.095, { cx }), ring(0.48, 0.062, 0.068, { cx })], { material: SUIT })
}

/** Knee to ankle: a straight trouser leg, ending inside the shoe. */
function shin(bone) {
  const cx = jointX(bone)
  return loft([ring(0.54, 0.064, 0.07, { cx }), ring(0.06, 0.058, 0.066, { cx })], { material: SUIT })
}

/**
 * A shoe, lofted from heel to toe through cross-sections of six corners (a
 * flat sole, upright sides, a bevelled top). The sole is on y = 0 and covers
 * the heel and toe points of SOLES in skeleton.js; the collar at the ankle
 * is the highest section, so the ankle joint (8 cm up) is well inside.
 */
function foot(bone) {
  const cx = jointX(bone)
  const section = (z, hw, h) => [
    [cx - hw, 0, z], [cx + hw, 0, z], [cx + hw, h * 0.7, z],
    [cx + hw * 0.6, h, z], [cx - hw * 0.6, h, z], [cx - hw, h * 0.7, z],
  ]
  return loft([
    section(-0.075, 0.042, 0.09),
    section(-0.02, 0.05, 0.15),
    section(0.06, 0.05, 0.1),
    section(0.15, 0.045, 0.06),
    section(0.2, 0.035, 0.035),
  ], { material: SHOES })
}

export const PARTS = {
  hips: pelvis,
  chest: mergeMeshes([jacket, shirt, lapel(1), lapel(-1), tie]),
  head: mergeMeshes([neck, head, brim, crown, band]),
  upperArmL: upperArm('upperArmL'),
  upperArmR: upperArm('upperArmR'),
  forearmL: forearm('forearmL'),
  forearmR: forearm('forearmR'),
  thighL: thigh('thighL'),
  thighR: thigh('thighR'),
  shinL: shin('shinL'),
  shinR: shin('shinR'),
  footL: foot('footL'),
  footR: foot('footR'),
}
