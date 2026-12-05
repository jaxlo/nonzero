// What the hab block's pieces share (B3 in scenes/sump.blockout.js): the
// garden deck they carry, the columns that carry it, and the vines that hang
// off its edge. Not an asset (the "_" says so): hab/podium and hab/r2 import
// it, so the podium and the wing at the top of ramp R2 read as one building.
//
// The idea of the facade, in one sentence: the roof garden sits on a thick
// concrete deck, the deck sits on square columns with stepped capitals, and
// the walls between the columns stand back half a metre in the deck's
// shadow, so from the plaza you can see what holds the garden up.
//
// Heights (metres above the ground):
//   0 to 7.75     columns, and the walls set back between them
//   6.75 to 7.75  the stepped capitals that take the deck
//   7.75 to 9     the deck's edge (the fascia), with a dark reveal from 8
//                 to 8.5; its top is the garden floor, walked on at exactly 9

import { box, subtract, translate, union } from '../../src/bake/sdf.js'
import { panel } from '../../src/bake/thin.js'

export const FOUNDATION = 0.5
export const DECK_TOP = 9
export const DECK_BOTTOM = 7.75
export const SETBACK = 0.5 // how far the walls stand behind the columns and the deck edge
export const COLUMN = 1 // columns are 1 m square

export const MATERIALS = {
  wall: 'plaster.white',
  column: 'concrete.pale',
  deck: 'concrete.pale',
  reveal: 'concrete.dark',
  plinth: 'concrete.stained',
  glass: 'window.dark',
  door: 'paint.teal',
  shutter: 'metal.blue',
  lamp: 'lamp.sodium',
}

/**
 * The deck: a slab `width` by `depth` from DECK_BOTTOM to DECK_TOP, centred
 * on the origin in plan, with a dark reveal 0.5 m tall and 0.25 m deep cut
 * round its edge (so the edge reads as a 0.25 m lip, the reveal, and a
 * 0.5 m band). Every part is at least two 0.25 m cells.
 */
export function deck(width, depth) {
  const slab = translate([0, (DECK_BOTTOM + DECK_TOP) / 2, 0], box([width, DECK_TOP - DECK_BOTTOM, depth], MATERIALS.deck))
  const groove = translate([0, 8.25, 0], box([width + 1, 0.5, depth + 1]))
  const reveal = translate([0, 8.25, 0], box([width - 0.5, 0.5, depth - 0.5], MATERIALS.reveal))
  return union(subtract(slab, groove), reveal)
}

/**
 * A 1 m square column standing at (x, z), from the foundation to the deck, with a capital stepping out along `axis` ('x' or
 * 'z', the face it stands in): 0.25 m each side, then 0.5 m.
 */
export function column(x, z, axis) {
  const height = DECK_BOTTOM + FOUNDATION
  const shaft = translate([x, height / 2 - FOUNDATION, z], box([COLUMN, height, COLUMN], MATERIALS.column))
  const grow = (by) => (axis === 'x' ? [COLUMN + 2 * by, 0.5, COLUMN] : [COLUMN, 0.5, COLUMN + 2 * by])
  const step1 = translate([x, 7, z], box(grow(0.25), MATERIALS.column))
  const step2 = translate([x, 7.5, z], box(grow(0.5), MATERIALS.column))
  return union(shaft, step1, step2)
}

/**
 * Vines hanging off a deck edge: seeded strips from just above DECK_TOP down
 * 1 to `longest` metres. `spans` is the list of [u0, u1] stretches of the
 * face to fill, and `face(u, y)` maps a position along the face and a
 * height to a point in the asset (just in front of the face). `floor(u)` is
 * the height of whatever is walked on under u (a ramp), and no strip comes
 * lower than `clearance` above it: a strip that would is cut short, or left
 * out when that leaves under a metre.
 */
export function vines({ spans, face, rng, floor = () => -Infinity, clearance = 2.5, longest = 4 }) {
  const strips = []
  const greens = ['vine', 'vine.dark', 'leaf', 'leaf.lime', 'vine', 'moss.bright']
  for (const [u0, u1] of spans) {
    let u = u0
    while (u < u1 - 0.2) {
      const width = Math.min(rng.range(0.3, 0.9), u1 - u)
      const top = DECK_TOP + 0.2
      let bottom = top - rng.range(1, longest)
      const lowest = Math.max(floor(u), floor(u + width)) + clearance
      bottom = Math.max(bottom, lowest)
      if (top - bottom >= 1) {
        const material = rng.pick(greens)
        // Counter-clockwise seen from in front of the face.
        strips.push(panel([face(u, bottom), face(u + width, bottom), face(u + width, top), face(u, top)], { material, thickness: 0.04 }))
      }
      u += width + rng.range(0, 0.4)
    }
  }
  return strips
}
