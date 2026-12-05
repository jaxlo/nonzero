// Undergrowth in the sunken court: clumps of fern and small flowering shrub
// pushing out of the paving where the fig's roots shade it, so the court has
// saturated green at a player's own height and not only 12 m overhead
// (scenes/sump.blockout.js, zone C: "green against concrete").
//
//   { asset: 'root/undergrowth', at: [0, -1, 0] }   the court floor is at y = -1
//
// The origin is the stack's axis on the court floor (like root/stack and
// root/fig). Two rings of clumps, both clear of the ring of spawns at
// radius 8:
//   - at the stack's foot (radius 5.25), in the gaps between the fig's root
//     columns (assets/root/_plan.js, COLUMNS), skipping the shrine on the
//     south face and the sealed door on the east face;
//   - at the foot of the first riser (radius 10.4), off the axes (the ways
//     out stay plain) and off the diagonals (the drains and great roots).
// Each clump is three or four soft lumps, 1 to 1.7 m tall and 2 to 3 m
// across, some with a knot of flowers on top, on half-metre cells (every
// lump at least two cells across). Nothing collides: a player wades
// through them.

import { displace, smoothUnion, sphere, translate, union } from '../../src/bake/sdf.js'
import { COLUMNS } from './_plan.js'

const DEG = Math.PI / 180
const GREENS = ['fern', 'leaf.sun', 'fern.dark', 'leaf.lime', 'leaf.teal', 'fern']
const BLOOMS = ['flower.orange', 'flower.yellow', 'flower.pink']

export default {
  cellSize: 0.5,
  soft: true,
  collision: false,

  build(params, rng) {
    // The gaps between neighbouring columns, by bearing; not the shrine
    // (south, 180) nor the door (east, -90).
    const foot = []
    COLUMNS.forEach((b, i) => {
      let next = COLUMNS[(i + 1) % COLUMNS.length]
      if (next < b) next += 2 * Math.PI
      const mid = (b + next) / 2
      const deg = ((mid / DEG + 540) % 360) - 180
      if (Math.abs(Math.abs(deg) - 180) < 25 || Math.abs(deg + 90) < 20) return
      foot.push(mid)
    })
    const riser = [25, 65, 115, 155, -25, -65, -115, -155].map((d) => d * DEG)

    const clumps = []
    const clump = (bearing, d, bloom) => {
      const cx = d * Math.sin(bearing)
      const cz = d * Math.cos(bearing)
      const lumps = []
      const n = rng.next() < 0.5 ? 3 : 4
      for (let i = 0; i < n; i++) {
        const a = rng.range(0, 2 * Math.PI)
        const off = i === 0 ? 0 : rng.range(0.6, 1)
        const r = i === 0 ? rng.range(0.85, 1) : rng.range(0.6, 0.8)
        lumps.push(translate([cx + off * Math.sin(a), r * 0.7, cz + off * Math.cos(a)], sphere(r, rng.pick(GREENS))))
      }
      // A small knot of flowers on top of some: an accent, not a lump of colour.
      if (bloom) lumps.push(translate([cx + rng.range(-0.3, 0.3), 1.2, cz + rng.range(-0.3, 0.3)], sphere(0.5, rng.pick(BLOOMS))))
      clumps.push(smoothUnion(0.3, ...lumps))
    }
    foot.forEach((b, i) => clump(b, 5.25, i % 2 === 0))
    riser.forEach((b, i) => clump(b + rng.range(-5, 5) * DEG, 10.4, i % 3 === 0))

    return { tree: displace({ amplitude: 0.1, wavelength: 1, seed: 9 }, union(...clumps)) }
  },
}
