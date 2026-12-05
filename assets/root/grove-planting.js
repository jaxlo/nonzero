// The planting of one grove bed (assets/root/grove-bed.js): two small trees
// whose crowns break the view from the market into the court, and a bank of
// ferns and flowers along the bed (scenes/sump.blockout.js, zone C).
//
//   { asset: 'root/grove-planting', at: [23.5, 0, 7.5] }   on the bed's own spot
//
// The origin is the middle of the bed's footprint on the plaza; the soil is
// 0.75 m up. Trunks and branches are thin tubes (pale bark, too slender for
// the grid); crowns and shrubs are soft lumps on half-metre cells. The
// crowns start 3.5 m above the plaza and stay within the bed's outline give
// or take a metre, so the 3.5 m paths either side stay open overhead. One
// tree of each bed flowers (flower.pink), the saturated accent the grove
// adds to the court's greens. Nothing collides: the bed's wall stops a
// player before they reach any of it.

import { displace, smoothUnion, sphere, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, tube } from '../../src/bake/thin.js'

const SOIL = 0.75

export default {
  cellSize: 0.5,
  soft: true,
  collision: false,

  build(params, rng) {
    const { depth = 9 } = params
    const lumps = []
    const thin = []
    const trees = [
      { x: -0.5, z: -depth / 4, height: 5.5, flowering: false },
      { x: 0.4, z: depth / 4, height: 4.75, flowering: true },
    ]
    for (const t of trees) {
      const top = [t.x + rng.range(-0.3, 0.3), t.height - 0.75, t.z + rng.range(-0.3, 0.3)]
      thin.push(tube([[t.x, SOIL - 0.25, t.z], [t.x + 0.1, 2.5, t.z - 0.1], top], 0.14, { material: 'trunk.pale', sides: 5 }))
      const greens = t.flowering ? ['flower.pink', 'leaf.light', 'flower.pink', 'leaf'] : ['leaf.light', 'leaf.sun', 'leaf', 'leaf.lime']
      const crown = []
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * 2 * Math.PI + rng.range(-0.4, 0.4)
        const d = i === 0 ? 0 : rng.range(0.6, 1.2)
        const p = [top[0] + d * Math.sin(a), top[1] + rng.range(-0.4, 0.5), top[2] + d * Math.cos(a)]
        crown.push(translate(p, sphere(rng.range(0.8, 1.2), greens[i % greens.length])))
        // A branch out to each outer lump.
        if (i > 0) thin.push(tube([[t.x + 0.1, 2.75, t.z - 0.1], [p[0], p[1] - 0.6, p[2]]], 0.06, { material: 'trunk.pale', sides: 4 }))
      }
      lumps.push(smoothUnion(0.6, ...crown))
    }
    // Ferns and flowers along the bed, a little over its soil.
    const shrubs = []
    for (let i = 0; i < 8; i++) {
      const z = -depth / 2 + 1.5 + ((depth - 3) * (i + rng.range(0.2, 0.8))) / 8
      const x = rng.range(-0.75, 0.75)
      const material = rng.pick(['fern', 'leaf.teal', 'fern', 'fern.dark', 'leaf.lime', i % 3 ? 'fern' : rng.pick(['flower.yellow', 'flower.red', 'flower.white'])])
      shrubs.push(translate([x, SOIL + 0.1, z], sphere(rng.range(0.5, 0.7), material)))
    }
    lumps.push(union(...shrubs))
    const tree = displace({ amplitude: 0.12, wavelength: 1, seed: 5 }, union(...lumps))
    return { tree, thin: mergeMeshes(thin) }
  },
}
