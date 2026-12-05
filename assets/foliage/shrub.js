// A shrub: a lump of leaves for beds, wall corners and the edges of things,
// in any size from a 0.6 m clump to a 2.5 m thicket.
//
// It is the organic recipe of assets/boulder.js (a smoothUnion of seeded
// spheres, roughened with displace and cut flat at the ground) painted in
// greens instead of stone. A union shows the material of the nearest part,
// so the lumps placed high come out in the sunlit greens and the low ones
// in the shade greens: the shrub is lit from above without any lighting.
// `soft: true` keeps every facet, which is what reads as leaves.
//
// The grid is 0.25 m, coarse for a soft shape on purpose: a shrub is a
// silhouette, not a detail, and the facets are its texture. Leaves standing
// out of the surface (thin quads) rag the outline, and a few flowers can dot
// the top. A 1.5 m shrub is about 500 triangles. The smallest is 1 m:
// below that the lumps are under two cells; use a fern or weeds instead.
// The origin is the middle of its foot on the ground. Nothing collides: a shrub never narrows
// a route, and a player brushing through one is better than one snagging.

import { displace, halfSpace, smoothUnion, sphere, subtract, translate } from '../../src/bake/sdf.js'
import { check, leaf } from './_plant.js'
import { mergeMeshes } from '../../src/bake/thin.js'

const PALETTES = {
  green: { low: 'leaf.deep', mid: 'leaf', high: 'leaf.sun' },
  dark: { low: 'leaf.deep', mid: 'leaf.dark', high: 'leaf' },
  lime: { low: 'leaf.dark', mid: 'leaf.light', high: 'leaf.lime' },
  olive: { low: 'leaf.deep', mid: 'leaf.olive', high: 'leaf.light' },
  teal: { low: 'leaf.deep', mid: 'leaf.teal', high: 'leaf.light' },
  autumn: { low: 'leaf.olive', mid: 'leaf.yellow', high: 'leaf.autumn' },
}
const FLOWERS = ['flower.pink', 'flower.red', 'flower.white', 'flower.yellow', 'flower.purple', 'flower.orange']

export default {
  cellSize: 0.25,
  soft: true,
  collision: false,

  build({ size = 1.5, palette = 'green', flowers = 0 } = {}, rng) {
    check('shrub', 'size', size, 1, 4)
    check('shrub', 'flowers', flowers, 0, 40)
    const colours = PALETTES[palette]
    if (!colours) throw new Error(`foliage/shrub: palette must be one of ${Object.keys(PALETTES).join(', ')}, got ${palette}`)
    const lumps = []
    // A ring of clumps low down, a smaller ring above and one on top: a
    // mound of separate clumps, not a ball, so the outline stays bumpy.
    const rings = [[5, 0.34, 0.3, colours.low], [4, 0.2, 0.62, colours.mid], [1, 0, 0.85, colours.high]]
    for (const [count, out, height, material] of rings) {
      const turn = rng.range(0, 2 * Math.PI)
      for (let i = 0; i < count; i++) {
        const a = turn + (i / count) * 2 * Math.PI + rng.range(-0.3, 0.3)
        const radius = size * rng.range(0.26, 0.32)
        const r = size * out * rng.range(0.8, 1.15)
        lumps.push(translate([Math.cos(a) * r, size * height * rng.range(0.85, 1.05) - radius * 0.5, Math.sin(a) * r], sphere(radius, material)))
      }
    }
    // The upper clumps catch the sun: paint the top ring lighter.
    lumps.push(translate([0, size * 0.62, 0], sphere(size * 0.3, colours.high)))
    const body = smoothUnion(size * 0.06, ...lumps)
    const rough = displace({ amplitude: size * 0.06, wavelength: size * 0.3, seed: Math.floor(rng.next() * 1000) }, body)
    const tree = subtract(rough, halfSpace([0, 1, 0], 0))
    const thin = []
    // Sprigs: leaves standing out of the surface all round, so the outline
    // is ragged instead of a smooth lump.
    const sprigs = Math.round(14 * size)
    for (let i = 0; i < sprigs; i++) {
      const a = rng.range(0, 2 * Math.PI)
      const up = rng.range(0.15, 1)
      const out = [Math.cos(a) * Math.sqrt(1 - up * up), up, Math.sin(a) * Math.sqrt(1 - up * up)]
      const r = size * rng.range(0.58, 0.68)
      thin.push(leaf([out[0] * r, size * 0.3 + out[1] * r * 0.75, out[2] * r], {
        facing: [-Math.sin(a), 0.6, Math.cos(a)], // across the radius, never along it
        up: out,
        length: size * rng.range(0.18, 0.26),
        width: size * rng.range(0.1, 0.15),
        material: up > 0.6 ? colours.high : colours.mid,
        doubleSided: true,
      }))
    }
    for (let i = 0; i < flowers; i++) {
      const a = rng.range(0, 2 * Math.PI)
      const r = size * rng.range(0.1, 0.38)
      thin.push(leaf([Math.cos(a) * r, size * rng.range(0.55, 0.85), Math.sin(a) * r], {
        facing: [Math.cos(a), 1.5, Math.sin(a)],
        up: [-Math.sin(a), 0, Math.cos(a)],
        length: 0.2,
        width: 0.2,
        material: rng.pick(FLOWERS),
        doubleSided: true,
      }))
    }
    return { tree, thin: mergeMeshes(thin) }
  },
}
