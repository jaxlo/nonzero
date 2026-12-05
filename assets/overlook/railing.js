// The overlook railing: the guard along the south edge of the plaza, where
// the ground stops and the fog starts (scenes/sump.blockout.js, zone O,
// 'overlook-railing').
//
//   { asset: 'overlook/railing', at: [x, 0, -21.75], yaw: 0, params: { length: 62 } }
//
// The railing runs along X, centred on the origin, and stands on a concrete
// kerb 0.5 m deep and 0.25 m tall. Its front (+Z) faces the plaza, so the
// drop is behind it (-Z): place it with the kerb's back on the slab's edge.
//
// What is solid and what is thin. The kerb is an SDF box (on a 0.125 m grid,
// reaching 0.5 m into the slab like every grounded thing). The steel is thin
// geometry from src/bake/thin.js: a painted railing with three rails, a pale
// handrail on top, and here and there (seeded) a missing mid rail with a
// sagging chain tied across the gap instead, and a few tufts of moss on the
// kerb. On the kerb's plaza face, under every other post, sits a small
// cyan marker light (thin, single-sided, a hair in front of the face): at
// night the edge of the world is a dotted line you can see from across the
// plaza, where otherwise the railing would vanish into the dark sky. Thin
// geometry never collides, so the asset returns a collisionTree:
// one plain box 1.1 m tall over the kerb. The player cannot fall off the
// overlook (the brief leaves that open; a wall is the simpler, safer choice,
// and the game's respawn below y = -20 still catches anyone who gets past).
//
// Heights: the top rail is 1.1 m above the plaza floor (docs/authoring.md,
// section 2), which is 0.85 m above the kerb it stands on.

import { box, translate, union } from '../../src/bake/sdf.js'
import { cablePath, mergeMeshes, panel, railing, tube } from '../../src/bake/thin.js'

const KERB = { height: 0.25, depth: 0.5 }
const FOUNDATION = 0.5
const TOP = 1.1 // top rail above the plaza floor
const POST_SPACING = 2
const MARKER = { every: 4, width: 0.4, height: 0.08 } // kerb lights: one per two bays; 8 cm reads from 30 m

export default {
  cellSize: 0.125,

  build({ length = 12, steel = 'steel.painted', handrail = 'metal.light', kerb = 'concrete.pale', light = 'neon.cyan' } = {}, rng) {
    if (!(length >= 2 && Number.isInteger(length * 4))) throw new Error(`overlook/railing: length must be a multiple of 0.25 m, at least 2, got ${length}`)
    const half = length / 2

    const kerbBox = translate([0, (KERB.height - FOUNDATION) / 2, 0], box([length, KERB.height + FOUNDATION, KERB.depth], kerb))
    // Moss in the joint between kerb and floor, on the plaza side: small
    // boxes two cells tall, half sunk into the floor and half into the kerb,
    // seeded along the length.
    const tufts = []
    for (let x = -half + 1; x < half - 1; x += 3) {
      if (rng.next() < 0.45) {
        const w = 0.25 * (2 + Math.floor(rng.next() * 6))
        tufts.push(translate([x, 0, KERB.depth / 2], box([w, 0.25, 0.25], rng.next() < 0.5 ? 'moss.bright' : 'moss')))
      }
    }
    const tree = tufts.length > 0 ? union(kerbBox, ...tufts) : kerbBox

    // The steel stands on the kerb's centre line. Two rails here; the third,
    // the middle one, is drawn per bay so that a bay can lose it.
    const y0 = KERB.height
    const rise = TOP - KERB.height
    const ends = [[-half + 0.125, y0, 0], [half - 0.125, y0, 0]]
    const parts = [railing(ends, { material: steel, height: rise, spacing: POST_SPACING, rails: 1, radius: 0.035 })]
    parts.push(tube(ends.map(([x]) => [x, y0 + rise * 0.25, 0]), 0.03, { material: steel, sides: 4 }))
    // The handrail: a fatter pale bar sitting on the posts.
    parts.push(tube(ends.map(([x]) => [x, TOP + 0.06, 0]), 0.05, { material: handrail, sides: 6 }))
    // The mid rail, bay by bay; about one bay in six has lost it to rust and
    // carries a sagging chain instead.
    const bays = Math.max(1, Math.round((length - 0.25) / POST_SPACING))
    const bay = (length - 0.25) / bays
    const mid = y0 + rise * 0.6
    for (let i = 0; i < bays; i++) {
      const a = -half + 0.125 + i * bay
      const b = a + bay
      if (rng.next() < 0.17) parts.push(tube(cablePath([a, mid + 0.1, 0], [b, mid + 0.1, 0], 0.25, 5), 0.02, { material: 'rust', sides: 4 }))
      else parts.push(tube([[a, mid, 0], [b, mid, 0]], 0.03, { material: steel, sides: 4 }))
    }

    // Marker lights on the kerb's front face, centred on every other post.
    const fz = KERB.depth / 2 + 0.01
    const my = KERB.height / 2
    for (let x = -half + 0.125; x <= half; x += MARKER.every) {
      const a = Math.max(-half, x - MARKER.width / 2)
      const b = Math.min(half, x + MARKER.width / 2)
      parts.push(panel([[a, my - MARKER.height / 2, fz], [b, my - MARKER.height / 2, fz], [b, my + MARKER.height / 2, fz], [a, my + MARKER.height / 2, fz]], { material: light, doubleSided: false }))
    }

    const collisionTree = translate([0, (TOP - FOUNDATION) / 2, 0], box([length, TOP + FOUNDATION, KERB.depth]))
    return { tree, thin: mergeMeshes(parts), collisionTree }
  },
}
