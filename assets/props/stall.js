// A market stall: the blockout's prop kind 'stall', nominal box 3 x 3 x 2.5 m
// (propKinds in scenes/sump.blockout.js), front +Z toward the lane. Twelve
// line the market lane, six a side, backs to the walls.
//
// A booth built by cutting: a block 1.75 m deep at the back of the
// footprint, hollowed from the front to leave a back wall, two side walls
// and a roof slab, each two cells (25 cm) thick, with a counter across the
// opening at 1 m. The front 0.75 m of the footprint is the awning's: thin
// geometry sloping from the roof's edge down to 2.3 m at the front, on two
// poles, with a valance, so it stays over the stall's own footprint as
// design.md wants (nothing over the lane below 4.5 m). Also thin: a string
// of bulbs, a lit name board standing on the roof, goods on the counter and
// the back shelves, ribs and posters on the back (the east row's backs face
// the court).
//
// Some stalls are shut: a ribbed roller shutter fills the opening, with a
// padlock and a tag sprayed on it. `shut` in params forces it; otherwise the
// seed shuts about one in three. The seed also picks the awning and booth
// colours, the board's glow and the goods.
//
// The stall collides as its nominal box, open or shut: the counter keeps
// players out anyway, and the blockout's checks were proved with the box.

import { box, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const W = 3
const H = 3
const D = 2.5
const ROOF = 2.75 // top of the booth's roof slab
const WALL = 0.25
const FRONT = D / 2
const BOOTH_D = 1.75 // the booth's depth; the front 0.75 m is under the awning only
const BOOTH_Z = -D / 2 + BOOTH_D / 2
const OPENING = BOOTH_Z + BOOTH_D / 2 // z of the booth's open front

const AWNINGS = ['awning.red', 'awning.orange', 'awning.yellow', 'awning.green', 'awning.teal', 'awning.blue', 'awning.purple', 'tarp.blue']
const BOOTHS = ['plywood', 'metal.blue', 'paint.teal', 'plaster.cream', 'wood.weathered', 'paint.cream', 'metal.galvanised']
const GLOWS = ['neon.pink', 'neon.cyan', 'neon.amber', 'neon.lime', 'neon.magenta', 'neon.orange', 'screen.blue']
const GOODS = ['flower.orange', 'flower.red', 'leaf.lime', 'flower.yellow', 'plastic.blue', 'plastic.white', 'paint.purple', 'leaf.sun', 'canvas', 'copper']

// A thin upright quad facing +Z at depth z, from (x0, y0) to (x1, y1).
const front = (x0, y0, x1, y1, z, material, thickness = 0) =>
  panel([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], { material, thickness, doubleSided: false })

// The same facing -Z (the back of the stall).
const rear = (x0, y0, x1, y1, z, material) =>
  panel([[x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z]], { material, doubleSided: false })

// A small box of goods centred on (x, y, z): a horizontal quad given thickness.
const lump = (x, y, z, sx, sy, sz, material) =>
  panel([[x - sx / 2, y, z - sz / 2], [x - sx / 2, y, z + sz / 2], [x + sx / 2, y, z + sz / 2], [x + sx / 2, y, z - sz / 2]], { material, thickness: sy })

export default {
  cellSize: 0.125,
  collisionCellSize: 0.5,

  build({ shut } = {}, rng) {
    const closed = shut ?? rng.next() < 0.33
    const booth = rng.pick(BOOTHS)
    const awning = rng.pick(AWNINGS)
    const stripe = rng.pick(['plastic.white', 'canvas', 'paint.cream'])
    const glow = rng.pick(GLOWS)

    // The booth, from the foundation to the roof, hollowed from the front
    // up to the underside of the roof slab; a concrete floor inside.
    const block = translate([0, (ROOF - 0.5) / 2, BOOTH_Z], box([W, ROOF + 0.5, BOOTH_D], booth))
    const hollow = translate([0, (ROOF - WALL) / 2, BOOTH_Z + WALL + 0.5], box([W - 2 * WALL, ROOF - WALL, BOOTH_D + 1]))
    const floor = translate([0, -0.1875, BOOTH_Z + WALL / 2], box([W - 2 * WALL, 0.625, BOOTH_D - WALL], 'concrete.dark'))
    const parts = [subtract(block, hollow), floor]
    const thin = []

    if (closed) {
      // The shutter fills the opening, set back a cell from the front.
      const metal = rng.pick(['metal.galvanised', 'metal.blue', 'paint.grey', 'metal'])
      parts.push(translate([0, (ROOF - WALL) / 2, OPENING - 0.25], box([W - 2 * WALL, ROOF - WALL, 0.25], metal)))
      const z = OPENING - 0.12
      for (let y = 0.35; y < ROOF - 0.3; y += 0.2) thin.push(front(-W / 2 + WALL, y, W / 2 - WALL, y + 0.03, z, 'metal.dark'))
      // The bottom rail and a padlock.
      thin.push(front(-W / 2 + WALL, 0.15, W / 2 - WALL, 0.25, z + 0.005, 'metal.dark'))
      thin.push(lump(rng.range(-0.3, 0.3), 0.08, z + 0.05, 0.1, 0.12, 0.06, 'brass'))
      // A sprayed tag.
      const tx = rng.range(-0.9, 0.2)
      thin.push(front(tx, rng.range(0.8, 1.3), tx + rng.range(0.5, 0.9), rng.range(1.5, 1.9), z + 0.008, rng.pick(['paint.pink', 'paint.lime', 'paint.orange', 'paint.white', 'paint.purple'])))
    } else {
      // The counter across the opening, 1 m tall.
      parts.push(translate([0, 0.25, OPENING - 0.25], box([W - 2 * WALL, 1.5, 0.5], rng.pick(['wood.pale', 'paint.white', 'plywood', 'tile.white']))))
      // The inside: a dark back wall, two shelves of goods.
      const back = -D / 2 + WALL + 0.003
      thin.push(front(-W / 2 + WALL, 0.25, W / 2 - WALL, ROOF - WALL, back, 'void'))
      for (const y of [1.3, 1.85]) {
        thin.push(lump(0, y, back + 0.2, W - 2 * WALL, 0.05, 0.4, 'wood'))
        const goods = rng.pick(GOODS)
        for (let x = -1.05; x <= 1.05; x += 0.3) {
          const h = rng.range(0.15, 0.35)
          thin.push(lump(x, y + 0.025 + h / 2, back + 0.2, 0.22, h, 0.3, rng.next() < 0.7 ? goods : rng.pick(GOODS)))
        }
      }
      // Goods in trays along the counter top.
      for (let x = -0.95; x <= 0.95; x += 0.475) {
        thin.push(lump(x, 1.04, OPENING - 0.25, 0.42, 0.08, 0.42, 'plastic.black'))
        thin.push(lump(x, 1.12, OPENING - 0.25, 0.36, 0.1, 0.36, rng.pick(GOODS)))
      }
      // A string of bulbs along the awning's front edge.
      const sag = 2.1
      const zb = FRONT - 0.1
      thin.push(tube([[-1.4, 2.3, zb], [0, sag, zb], [1.4, 2.3, zb]], 0.008, { material: 'rubber', sides: 3 }))
      for (let i = 0; i < 7; i++) {
        const x = -1.2 + i * 0.4
        const y = 2.3 - (2.3 - sag) * (1 - Math.abs(x) / 1.4) - 0.06
        thin.push(lump(x, y, zb, 0.1, 0.12, 0.1, 'lamp.warm'))
      }
      // A crate of produce on the ground beside the counter, under the awning.
      const side = rng.next() < 0.5 ? -1 : 1
      thin.push(lump(side * 1.05, 0.2, FRONT - 0.35, 0.6, 0.4, 0.5, rng.pick(['plastic.red', 'plastic.blue', 'wood.pale', 'plastic.green'])))
      thin.push(lump(side * 1.05, 0.43, FRONT - 0.35, 0.5, 0.06, 0.4, rng.pick(GOODS)))
    }

    // The awning: striped, from just under the roof's front edge sloping
    // down to the front of the footprint at 2.3 m, held by two poles at its
    // corners; a valance hangs from its edge.
    const stripes = 6
    const z1 = FRONT - 0.03
    for (let i = 0; i < stripes; i++) {
      const x0 = -W / 2 + (i * W) / stripes
      const x1 = x0 + W / stripes
      const m = i % 2 ? stripe : awning
      thin.push(panel([[x0, ROOF - 0.1, OPENING], [x0, 2.3, z1], [x1, 2.3, z1], [x1, ROOF - 0.1, OPENING]], { material: m, thickness: 0.03 }))
      thin.push(front(x0, 2.05, x1, 2.3, z1, m, 0.03))
    }
    for (const x of [-W / 2 + 0.05, W / 2 - 0.05]) {
      thin.push(tube([[x, 0, z1 - 0.03], [x, 2.3, z1 - 0.03]], 0.03, { material: 'metal.dark', sides: 4 }))
    }

    // The name board stands on the roof's front edge, above the awning.
    const bw = rng.range(1.4, 2.4)
    thin.push(front(-bw / 2, ROOF, bw / 2, H, OPENING - 0.1, 'metal.black', 0.06))
    thin.push(front(-bw / 2 + 0.06, ROOF + 0.04, bw / 2 - 0.06, H - 0.04, OPENING - 0.065, glow))
    // Dark "letters" on the glow: blocks of seeded widths with gaps, so the
    // board reads as a name from the lane instead of a blank light.
    for (let x = -bw / 2 + 0.16; ; ) {
      const w = rng.range(0.06, 0.2)
      if (x + w > bw / 2 - 0.16) break
      thin.push(front(x, ROOF + 0.09, x + w, H - 0.09, OPENING - 0.06, 'metal.black'))
      x += w + rng.range(0.05, 0.1)
    }

    // The back faces the wall or the court: ribs on the sheet and a poster
    // or two, so it is not blank.
    const bz = -D / 2 - 0.005
    for (let x = -1.35; x <= 1.35; x += 0.3) thin.push(rear(x, 0, x + 0.04, ROOF, bz, 'metal.dark'))
    const posters = 1 + Math.floor(rng.range(0, 3))
    for (let i = 0; i < posters; i++) {
      const x = rng.range(-1.2, 0.7)
      const y = rng.range(0.8, 1.6)
      const c = rng.pick(['paint.pink', 'plastic.white', 'paint.yellow', 'awning.teal', 'paint.red', 'tarp.orange'])
      thin.push(rear(x, y, x + 0.5, y + 0.7, bz - 0.004 * (i + 1), c))
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (H - 0.5) / 2, 0], box([W, H + 0.5, D])),
    }
  },
}
