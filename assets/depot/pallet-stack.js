// A loaded pallet: the depot's clutter to weave through (scenes/sump.blockout
// .js, zone D: "stacked crates and pallets"), alongside the blockout's own
// crates, which the props fragment places.
//
// One wooden pallet (1.25 x 1 m, 0.25 m tall, with its two fork slots cut
// through) and a load on it, chosen by `load`:
//   'crates'   plastic crates three high, in seeded colours, some missing
//   'sacks'    sacks in staggered layers
//   'drums'    four steel drums
//   'wrapped'  one block shrink-wrapped in tarpaulin, with two straps
// Every load is 1 m or more tall, so the stack blocks a player cleanly
// instead of sitting in the 0.35 to 0.7 m band that looks climbable and is
// not (docs/authoring.md section 9), and every one is under 1.3 m: the
// depot's clutter stays lower than the player.
//
// Frame: origin at the middle of the footprint on the ground, front (the
// fork slots' long side) toward +Z. On a 6.25 cm grid so the pallet's
// boards and slots land exactly on it (a board is one cell, a slot two). No
// foundation: a pallet stands on the floor. Collides as one box of the
// footprint and the load's height.

import { box, cylinder, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel } from '../../src/bake/thin.js'

const PALLET = { width: 1.25, depth: 1, height: 0.25 }
const CRATE_COLOURS = ['plastic.blue', 'plastic.red', 'plastic.green', 'plastic.yellow', 'plastic.white']
const DRUM_COLOURS = ['metal.blue', 'paint.orange', 'rust', 'paint.red', 'metal.galvanised']
const SACK_COLOURS = ['canvas', 'sand', 'canvas', 'grass.dry']

// One pallet and its load, standing on y = 0; returns { parts, height }.
function loadedPallet(load, rng) {
  const { width, depth, height } = PALLET
  // The pallet: a box with its two fork slots cut along X, between the
  // bottom boards and the deck.
  // A bottom board one cell thick, a slot two cells tall, the deck one cell.
  const slot = box([width + 0.25, 0.125, 0.3125])
  const pallet = subtract(
    translate([0, height / 2, 0], box([width, height, depth], 'wood.pale')),
    translate([0, 0.125, 0.25], slot),
    translate([0, 0.125, -0.25], slot),
  )
  const parts = [pallet]
  const base = height
  let top = base
  if (load === 'crates') {
    // 2 x 2 crates per layer, three layers; the top layer loses a seeded one.
    const crate = [0.5625, 0.3125, 0.4375]
    const missing = Math.floor(rng.next() * 4)
    for (let layer = 0; layer < 3; layer++) {
      for (let i = 0; i < 4; i++) {
        if (layer === 2 && i === missing) continue
        const x = (i & 1 ? 1 : -1) * 0.3125
        const z = (i & 2 ? 1 : -1) * 0.25
        parts.push(translate([x, base + crate[1] * (layer + 0.5), z], box(crate, rng.pick(CRATE_COLOURS))))
      }
    }
    top = base + 3 * 0.3125
  } else if (load === 'sacks') {
    // Four layers of two sacks, laid crosswise on alternate layers; each
    // pair is a little narrower than the pallet, so the layers show.
    const h = 0.25
    for (let layer = 0; layer < 4; layer++) {
      const across = layer % 2 === 0
      for (const s of [-1, 1]) {
        const size = across ? [1.125, h, 0.4375] : [0.5625, h, 0.875]
        const at = across ? [0, base + h * layer + h / 2, s * 0.25] : [s * 0.3125, base + h * layer + h / 2, 0]
        parts.push(translate(at, box(size, rng.pick(SACK_COLOURS))))
      }
    }
    top = base + 4 * h
  } else if (load === 'drums') {
    const drumH = 0.875
    for (let i = 0; i < 4; i++) {
      const x = (i & 1 ? 1 : -1) * 0.3125
      const z = (i & 2 ? 1 : -1) * 0.25
      const material = rng.pick(DRUM_COLOURS)
      parts.push(translate([x, base + drumH / 2, z], cylinder(0.25, drumH, material)))
      // A rim round the top of each drum, two cells tall.
      parts.push(translate([x, base + drumH - 0.0625, z], cylinder(0.2625, 0.125, 'metal.dark')))
    }
    top = base + drumH
  } else if (load === 'wrapped') {
    parts.push(translate([0, base + 0.5, 0], box([1.1875, 1, 0.9375], rng.pick(['tarp.blue', 'tarp.green', 'plastic.white']))))
    top = base + 1
  } else {
    throw new Error(`depot/pallet-stack: load is 'crates', 'sacks', 'drums' or 'wrapped', not '${load}'`)
  }
  return { parts, height: top }
}

export default {
  cellSize: 0.0625,
  collisionCellSize: 0.25,

  build({ load = 'crates' } = {}, rng) {
    const { parts, height } = loadedPallet(load, rng)
    // Straps round a wrapped load: thin bands over the top and down the sides.
    const thin = []
    if (load === 'wrapped') {
      const y0 = PALLET.height
      const y1 = y0 + 1.006
      const z = 0.4688 + 0.006
      for (const x of [-0.3, 0.3]) {
        for (const sz of [1, -1]) thin.push(panel([[x - 0.03, y0, sz * z], [x + 0.03, y0, sz * z], [x + 0.03, y1, sz * z], [x - 0.03, y1, sz * z]], { material: 'paint.orange', thickness: 0.004 }))
        thin.push(panel([[x - 0.03, y1, -z], [x + 0.03, y1, -z], [x + 0.03, y1, z], [x - 0.03, y1, z]], { material: 'paint.orange', thickness: 0.004 }))
      }
    }
    return {
      tree: union(...parts),
      thin: thin.length > 0 ? mergeMeshes(thin) : undefined,
      collisionTree: translate([0, height / 2, 0], box([PALLET.width, height, PALLET.depth])),
    }
  },
}
