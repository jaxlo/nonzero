// The kit's pipe run: a bundle of pipes along a wall, on brackets, for the
// alley, the trench and the backs of buildings.
//
//   { asset: 'kit/pipe-run', at: [x, 2, z], yaw, params: { length: 8, pipes: 3 } }
//
// The run starts at the origin and goes `length` metres along +X (or up +Y
// with `vertical: true`). The wall it hangs on is the plane z = 0 and the
// pipes stand off it toward +Z, stacked one above the other (side by side
// for a vertical run), `spacing` metres apart centre to centre. Place `at` on
// the wall face where the run starts and turn it with yaw so that +Z points
// out of the wall.
//
// Pipes are tubes from src/bake/thin.js (8 sides), seeded: each pipe's
// radius is between 0.6 and 1 times `radius` and its material is picked from
// `materials`. A bracket (a thin box from the wall to the outermost pipe)
// stands every `bracketSpacing` metres. Nothing here collides: pipes on a
// wall are dressing; keep them inside the 0.5 m strip the blockout leaves
// for them, or give the zone a collision wall of its own.

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

export default {
  collision: false,

  build({ length = 8, pipes = 3, radius = 0.1, spacing = 0.3, standoff = 0.2, vertical = false, bracketSpacing = 2, materials = ['metal', 'rust', 'metal.dark', 'copper.patina'], bracket = 'metal.dark' } = {}, rng) {
    if (!(length > 0 && pipes >= 1 && radius > 0 && spacing > 2 * radius)) throw new Error('kit/pipe-run: needs length > 0, pipes >= 1 and spacing more than a pipe across')
    // Local frame: `along` is the run's direction, `across` stacks the pipes.
    const at = (s, k, out) => (vertical ? [k, s, out] : [s, k, out])
    const parts = []
    for (let i = 0; i < pipes; i++) {
      const k = i * spacing
      const r = radius * rng.range(0.6, 1)
      parts.push(tube([at(0, k, standoff + radius), at(length, k, standoff + radius)], r, { material: rng.pick(materials), sides: 8 }))
    }
    const brackets = Math.max(1, Math.round(length / bracketSpacing))
    const width = 0.06
    for (let b = 0; b <= brackets; b++) {
      const s = Math.min(length - width, Math.max(width, (b * length) / brackets))
      const low = -radius * 1.2
      const high = (pipes - 1) * spacing + radius * 1.2
      // A flat bar from the wall out past the pipes, its face across the run.
      const corners = vertical
        ? [[low, s, 0], [high, s, 0], [high, s, standoff + 2 * radius], [low, s, standoff + 2 * radius]]
        : [[s, low, 0], [s, high, 0], [s, high, standoff + 2 * radius], [s, low, standoff + 2 * radius]]
      parts.push(panel(corners, { material: bracket, thickness: width }))
    }
    return { thin: mergeMeshes(parts) }
  },
}
