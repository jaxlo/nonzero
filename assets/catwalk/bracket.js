// A wall bracket for the catwalk (zone K): where the deck runs along a
// building (B1's south face, B2 in the alley) it hangs off the wall instead
// of standing on posts, so the lane below stays clear.
//
//   { asset: 'catwalk/bracket', at: [12, 6, 28], yaw: Math.PI, params: { reach: 2.5 } }
//
// The wall is the plane z = 0 and the bracket sticks out toward +Z; the
// origin is on the wall at the deck's walking surface (place it at y = 6).
// A horizontal arm runs under the deck for `reach` metres, its top just
// under the grating, and a strut climbs to its far end from a plate on the
// wall `drop` metres lower. Keep the plate above 4.5 m over a lane: its
// foot is `drop` + 0.25 under the deck, so the default drop of 1.25 puts it
// at exactly 4.5 m. (It once reached 4.44 m, 6 cm into the alley's lanes.)
//
// Nobody can reach it, so nothing collides.

import { box, translate, union } from '../../src/bake/sdf.js'
import { tube } from '../../src/bake/thin.js'

export default {
  cellSize: 0.125,
  collision: false,

  build({ reach = 2.5, drop = 1.25, steel = 'metal.dark', plate = 'rust' } = {}) {
    if (!(reach >= 0.5 && reach <= 4)) throw new Error(`catwalk/bracket: reach must be 0.5 to 4 m, got ${reach}`)
    if (!(drop >= 0.5 && drop <= 3)) throw new Error(`catwalk/bracket: drop must be 0.5 to 3 m, got ${drop}`)
    const top = -0.0625 // under the grating's bars
    const arm = translate([0, top - 0.125, reach / 2], box([0.25, 0.25, reach], steel))
    // The wall plate: half in the wall, a quarter proud of it, from just
    // under the arm (-0.125) down to exactly `drop` + 0.25 under the deck, so
    // with the default drop its foot is at 4.5 m and never inside a lane.
    const plateTop = -0.125
    const plateBottom = -(drop + 0.25)
    const wall = translate([0, (plateTop + plateBottom) / 2, 0], box([0.5, plateTop - plateBottom, 0.5], plate))
    const strut = tube([[0, top - drop + 0.1, 0.2], [0, top - 0.25, reach - 0.2]], 0.07, { material: steel, sides: 4 })
    return { tree: union(arm, wall), thin: strut }
  },
}
