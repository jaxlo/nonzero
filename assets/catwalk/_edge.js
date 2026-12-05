// Helper for the catwalk group (zone K): the edge of a deck where it is open
// to a drop. Not an asset (the leading underscore); catwalk/deck and
// catwalk/landing import it.
//
// An edge is a straight, axis-aligned segment [x0, z0, x1, z1] at the
// walking surface (y = 0) of a deck centred on the origin, so its outward
// side is known from where it lies: a segment on x = +1.25 faces +X, one on
// z = -1.5 faces -Z. Each edge gets four things:
//
//   - an open railing (src/bake/thin.js), 1.1 m to the top rail, posts at
//     most 1.5 m apart, set 5 cm in from the edge. Drawn, never collided;
//   - a kick plate 15 cm tall along the foot of the railing, the one solid
//     line that tells the eye where the deck ends;
//   - a neon tube along the outside, 20 cm below the walking surface, so at
//     night the loop draws itself across the plaza as a line of light;
//   - a collision wall 0.25 m thick and 1.1 m tall just inside the edge, so
//     nobody walks or slides off. The camera is not stopped by thin bars,
//     only by this wall, and the wall is no taller than the rail, so the
//     camera can still hang outside it (docs/authoring.md section 9).
//
// Segments must be axis-aligned: the collision wall is a box, and boxes
// square to the grid are what the mesher keeps exact.

import { box, translate } from '../../src/bake/sdf.js'
import { panel, railing, tube } from '../../src/bake/thin.js'

export const RAIL_HEIGHT = 1.1
const WALL = 0.25 // collision wall thickness: two cells of the deck's 0.125 m grid
const KICK = 0.15 // kick plate height

// Outward unit normal of an edge segment of a deck centred on the origin.
function outward([x0, z0, x1, z1]) {
  if (x0 === x1 && z0 !== z1) return [Math.sign(x0), 0]
  if (z0 === z1 && x0 !== x1) return [0, Math.sign(z0)]
  throw new Error(`catwalk: an edge must be a straight segment along X or Z, got [${x0}, ${z0}, ${x1}, ${z1}]`)
}

/**
 * The railing, kick plate, neon and collision wall along each edge.
 * @returns {{ thin: object[], walls: object[] }}  thin meshes and SDF wall boxes
 */
export function edges(segments, { rail = 'paint.yellow', kick = 'paint.yellow', neon = 'neon.cyan' } = {}) {
  const thin = []
  const walls = []
  for (const segment of segments) {
    const [x0, z0, x1, z1] = segment
    const [nx, nz] = outward(segment)
    if (nx === 0 && nz === 0) throw new Error('catwalk: an edge must lie off the centre lines of its deck')
    // A point on the segment moved `d` metres outward, at height y.
    const at = (x, z, d, y) => [x + nx * d, y, z + nz * d]
    thin.push(railing([at(x0, z0, -0.05, 0), at(x1, z1, -0.05, 0)], { material: rail, height: RAIL_HEIGHT, spacing: 1.5 }))
    thin.push(panel([at(x0, z0, -0.02, 0), at(x1, z1, -0.02, 0), at(x1, z1, -0.02, KICK), at(x0, z0, -0.02, KICK)], { material: kick, thickness: 0.03 }))
    if (neon) thin.push(tube([at(x0, z0, 0.04, -0.2), at(x1, z1, 0.04, -0.2)], 0.025, { material: neon, sides: 4 }))
    const length = Math.hypot(x1 - x0, z1 - z0)
    const mid = at((x0 + x1) / 2, (z0 + z1) / 2, -WALL / 2, RAIL_HEIGHT / 2)
    walls.push(translate(mid, box(nx !== 0 ? [WALL, RAIL_HEIGHT, length] : [length, RAIL_HEIGHT, WALL])))
  }
  return { thin, walls }
}
