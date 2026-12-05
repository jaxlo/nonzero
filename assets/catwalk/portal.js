// A support frame for the catwalk (zone K): two steel posts and a cross beam
// that carries the deck at +6 m, standing on the plaza.
//
//   { asset: 'catwalk/portal', at: [30.25, 0, -10], params: { span: 2 } }
//
// The origin is on the ground midway between the posts, which stand at
// x = -span/2 and +span/2; turn it with yaw to span the other way. The cross
// beam's top is at `height` (5.75 by default: the underside of a 0.25 m deck
// whose walking surface is at 6 m).
//
// Each post stands in a pale concrete sleeve 1 m tall, the scale the player
// reads up close; the steel above it is painted, with diagonal knee braces
// under the beam. `brace: true` adds a cross of rods between the posts from
// 2.5 m up (out of a walker's head, since rods do not collide): use it only
// where nobody walks between the posts, such as between two market stalls.
//
// What a player collides with: the posts and their sleeves.

import { box, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, tube } from '../../src/bake/thin.js'

const POST = 0.375 // three cells of the 0.125 m grid
const SLEEVE = 0.625
const BEAM = 0.25

export default {
  cellSize: 0.125,

  build({ span = 2, height = 5.75, brace = false, steel = 'steel.painted', sleeve = 'concrete.pale', rod = 'metal.dark' } = {}) {
    if (!(span >= 1 && Number.isInteger(span * 8))) throw new Error(`catwalk/portal: span must be at least 1 m, on the 0.125 m grid, got ${span}`)
    if (!(height >= 2 && height <= 12)) throw new Error(`catwalk/portal: height must be 2 to 12 m, got ${height}`)
    const half = span / 2
    const solid = []
    for (const x of [-half, half]) {
      solid.push(translate([x, (height - 0.5) / 2, 0], box([POST, height + 0.5, POST], steel)))
      solid.push(translate([x, 0.25, 0], box([SLEEVE, 1.5, SLEEVE], sleeve)))
    }
    const beam = translate([0, height - BEAM / 2, 0], box([span + POST, BEAM, POST], steel))

    const rods = []
    const knee = Math.min(1, half * 0.6)
    for (const s of [-1, 1]) rods.push(tube([[s * half, height - 1 - knee * 0.5, 0], [s * (half - knee), height - BEAM, 0]], 0.05, { material: rod, sides: 4 }))
    if (brace) {
      rods.push(tube([[-half, 2.5, 0], [half, height - BEAM - 0.25, 0]], 0.04, { material: rod, sides: 4 }))
      rods.push(tube([[half, 2.5, 0], [-half, height - BEAM - 0.25, 0]], 0.04, { material: rod, sides: 4 }))
    }

    return { tree: union(beam, ...solid), thin: mergeMeshes(rods), collisionTree: union(...solid) }
  },
}
