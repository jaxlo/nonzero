// The hab block's big sign: a tall neon sign on the south face of the B3
// tower, the one piece of B3 that reads from the whole plaza at night.
//
//   { asset: 'hab/sign', at: [x, 15.5, z], yaw, params: { height: 13 } }
//
// Like any wall sign (kit/neon-sign) it hangs on the plane z = 0 and faces
// +Z, but its origin is the middle of its BOTTOM edge, so `at` says where it
// starts. Steel brackets hold a black plate 0.5 m off the wall; on the plate
// a border tube in `frame` and a column of glyphs in `glow`, one above the
// other like a vertical shop sign. The glyphs are seeded strokes on a 3 by 3
// grid of nodes (no real script: it should read as lettering, not say
// anything). All thin geometry; nothing collides. Keep it high: the tower
// places it 6.5 m over the garden walk.

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const STANDOFF = 0.5 // wall to the back of the plate
const PLATE = 0.2 // its thickness
const TUBE = 0.11 // radius of the tubes: thick enough to read across the plaza

// The strokes a glyph is drawn from: pairs of nodes on a 3 by 3 grid, node
// (i, j) with i across and j up, each 0, 1 or 2.
const STROKES = [
  [[0, 2], [2, 2]], [[0, 1], [2, 1]], [[0, 0], [2, 0]], // across: top, middle, bottom
  [[0, 0], [0, 2]], [[1, 0], [1, 2]], [[2, 0], [2, 2]], // up: left, middle, right
  [[0, 2], [1, 2]], [[1, 1], [2, 1]], [[1, 0], [2, 0]], [[0, 1], [1, 1]], // half across
  [[1, 1], [1, 2]], [[0, 0], [0, 1]], [[2, 1], [2, 2]], [[1, 0], [1, 1]], // half up
]

export default {
  collision: false,

  build({ width = 3.5, height = 13, glow = 'neon.pink', frame = 'neon.cyan', plate = 'metal.black', bracket = 'metal.dark' } = {}, rng) {
    if (!(width >= 1.5 && height >= width)) throw new Error('hab/sign: the sign is at least 1.5 m wide and taller than it is wide')
    const w = width / 2
    const front = STANDOFF + PLATE
    const quad = (x0, y0, x1, y1, z) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]
    const parts = [panel(quad(-w, 0, w, height, STANDOFF + PLATE / 2), { material: plate, thickness: PLATE })]

    // Brackets: a pair of arms near the top and near the bottom.
    for (const y of [0.5, height - 0.5]) {
      for (const x of [-w + 0.4, w - 0.4]) {
        parts.push(panel(quad(x - 0.06, y - 0.15, x + 0.06, y + 0.15, STANDOFF / 2), { material: bracket, thickness: STANDOFF }))
      }
    }

    // The border: one tube round the plate, 0.2 m in.
    const b = 0.2
    const z = front + TUBE
    parts.push(tube([[-w + b, b, z], [w - b, b, z], [w - b, height - b, z], [-w + b, height - b, z], [-w + b, b, z]], TUBE, { material: frame }))

    // The glyphs: square cells stacked up the plate.
    const cell = width - 1
    const gap = 0.4
    const count = Math.floor((height - 0.8 + gap) / (cell + gap))
    const spare = height - count * cell - (count - 1) * gap
    for (let g = 0; g < count; g++) {
      const bottom = spare / 2 + g * (cell + gap)
      const node = ([i, j]) => [-cell / 2 + (i * cell) / 2, bottom + (j * cell) / 2, z]
      // Four to six strokes, always at least one across and one up.
      const chosen = new Set([rng.pick([0, 1, 2]), rng.pick([3, 4, 5])])
      const more = 2 + Math.floor(rng.next() * 3)
      for (let k = 0; k < more; k++) chosen.add(Math.floor(rng.next() * STROKES.length))
      for (const s of chosen) parts.push(tube(STROKES[s].map(node), TUBE, { material: glow }))
    }
    return { thin: mergeMeshes(parts) }
  },
}
