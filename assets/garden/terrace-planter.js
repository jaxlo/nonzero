// A terraced planter for the roof garden (zone G, 'terrace-planter' in
// scenes/sump.blockout.js): a long bed stepping up in tiers from the walk,
// overflowing with the brightest planting in the plaza.
//
//   { asset: 'garden/terrace-planter', at: [x, 9, z], yaw, params: { length: 12, depth: 1 } }
//
// Origin: the middle of the footprint, on the roof. The FRONT (+Z) faces the
// walk; the tiers rise toward the back (-Z). Two uses in the garden:
//
//   - along the south edge of the podium roof, back to the drop: `spill`
//     (true, or the longest drop in metres) hangs a curtain of vines down
//     the podium's face, which is what tells a player in the plaza that
//     something grows up there;
//   - against the tower, back to its wall: `trellis` stands a bamboo frame
//     behind the bed with vines climbing it, a green wall at head height.
//
// Tier heights stay out of the 0.35 to 0.7 m band (docs/authoring.md,
// section 9): the lowest is 0.75 m, so the planter reads and acts as a low
// wall nobody tries to step onto. It collides as its plain stepped boxes;
// plants, vines and the trellis are drawn only.

import { box, translate, union } from '../../src/bake/sdf.js'
import { panel, tube } from '../../src/bake/thin.js'
import { bed } from './_plants.js'

const TRELLIS_HEIGHT = 3.5

// A 0.25 m grid: the planter is plain boxes and the planting is big faceted
// balls, and neither needs finer. (A 0.125 m grid cost three times the
// triangles in round leaves nobody sees at 8 m.) So nothing is hollowed: the
// soil is a flush inlay on top of each tier, a cell in from the rim.
export default {
  cellSize: 0.25,

  build({ length = 12, depth = 1, heights = [0.75, 1.25], spill = true, trellis = false, growth = [1.2, 1.7], spikes = 0.18, walls = 'concrete.pale' } = {}, rng) {
    if (!(length >= 1 && Number.isInteger(length * 4))) throw new Error(`garden/terrace-planter: length must be a multiple of 0.25 m, at least 1, got ${length}`)
    if (!Array.isArray(heights) || heights.length < 1 || heights.some((h) => !(h >= 0.75 && Number.isInteger(h * 4)))) throw new Error('garden/terrace-planter: heights is a list of tier heights on the 0.25 m grid, each at least 0.75 m (lower would be the 0.35 to 0.7 m trap)')
    const tierDepth = depth / heights.length
    if (!(tierDepth >= 0.5 && Number.isInteger(tierDepth * 4))) throw new Error(`garden/terrace-planter: each tier must be at least 0.5 m deep on the 0.25 m grid, got ${tierDepth} (depth ${depth} over ${heights.length} tiers)`)

    const solids = []
    const plants = []
    const collide = []
    const stems = []
    heights.forEach((h, i) => {
      // Tier 0 is at the front (+Z); later tiers step back and up.
      const z = depth / 2 - tierDepth * (i + 0.5)
      // Listed first, the soil wins the tie on the shared top face.
      // (The inlay is 0.5 m thick, two cells, though only its top shows.)
      solids.push(translate([0, h - 0.25, z], box([length - 0.5, 0.5, Math.max(0.5, tierDepth - 0.5)], 'soil.dark')))
      // The body reaches 0.5 m below the roof (the foundation), with a
      // stained band along its foot where water runs off.
      solids.push(translate([0, 0, z], box([length, 0.5, tierDepth], 'concrete.stained')))
      solids.push(translate([0, (h - 0.5) / 2, z], box([length, h + 0.5, tierDepth], walls)))
      const planting = bed(rng, { length: length - 0.5, depth: tierDepth, y: h, z0: z, growth, spikes })
      plants.push(planting.tree)
      stems.push(...planting.thin)
      collide.push(translate([0, (h - 0.5) / 2, z], box([length, h + 0.5, tierDepth])))
    })

    const thin = [...stems]
    const back = -depth / 2
    const top = heights[heights.length - 1]
    if (spill) {
      // A curtain of green down the back, hugging the wall below: strips of
      // growth hanging off the rim, longer and shorter, with vines trailing
      // below them. Thin slabs 0.1 m off the wall, staggered in depth so
      // neighbours never share a plane, and drawn only: in the Sump ramp R2
      // runs along the foot of that wall, and a curtain must not stand in
      // its way. `spill` is the longest drop, in metres below the rim.
      const longest = spill === true ? 3.5 : spill
      for (let x = -length / 2 + 0.25; x < length / 2 - 0.25; x += 0.5) {
        const drop = rng.range(0.25, 1) * longest
        const material = rng.pick(['leaf.lime', 'vine', 'moss.bright', 'leaf.sun', 'vine'])
        const z = back - rng.range(0.03, 0.1)
        const w = rng.range(0.3, 0.4)
        thin.push(panel([[x + w, top - drop, z], [x - w, top - drop, z], [x - w, top, z], [x + w, top, z]], { material, thickness: 0.04 }))
        if (rng.next() < 0.5) {
          const y0 = top - drop
          const y1 = y0 - rng.range(0.4, 1.2)
          thin.push(tube([[x, y0 + 0.1, back - 0.1], [x + rng.range(-0.2, 0.2), (y0 + y1) / 2, back - 0.12], [x + rng.range(-0.3, 0.3), y1, back - 0.1]], 0.035, { material: 'vine', sides: 4 }))
        }
      }
    }
    if (trellis) {
      // Bamboo poles every metre and three rails along the back of the bed
      // (inside the footprint, so the wall behind is untouched), with vines
      // climbing it: a green wall at head height.
      const z = back + 0.0625
      for (let x = -length / 2 + 0.25; x <= length / 2 - 0.25 + 1e-9; x += 1) {
        thin.push(tube([[x, top - 0.25, z], [x, top + TRELLIS_HEIGHT, z]], 0.04, { material: 'bamboo', sides: 5 }))
      }
      for (const y of [top + 1, top + 2.25, top + TRELLIS_HEIGHT - 0.1]) {
        thin.push(tube([[-length / 2 + 0.25, y, z + 0.06], [length / 2 - 0.25, y, z + 0.06]], 0.035, { material: 'bamboo', sides: 5 }))
      }
      // Leaves on the trellis: overlapping squares climbing from the bed,
      // thinning toward the top.
      for (let x = -length / 2 + 0.5; x < length / 2 - 0.25; x += 0.5) {
        const reach = rng.range(0.8, TRELLIS_HEIGHT)
        for (let y = top; y < top + reach; y += 0.4) {
          const s = rng.range(0.25, 0.4)
          const cx = x + rng.range(-0.15, 0.15)
          const m = rng.pick(['leaf.lime', 'vine', 'leaf.sun', 'leaf.light'])
          // Each leaf a thin slab at its own depth, so overlapping leaves
          // never share a plane and fight over which one is drawn.
          const lz = z + rng.range(0.1, 0.3)
          thin.push(panel([[cx - s, y, lz], [cx + s, y, lz], [cx + s, y + s * 1.5, lz], [cx - s, y + s * 1.5, lz]], { material: m, thickness: 0.02 }))
        }
        if (rng.next() < 0.25) {
          const y = top + rng.range(0.5, reach)
          const fz = z + 0.34
          thin.push(panel([[x - 0.15, y, fz], [x + 0.15, y, fz], [x + 0.15, y + 0.3, fz], [x - 0.15, y + 0.3, fz]], { material: rng.pick(['flower.pink', 'flower.white', 'flower.yellow']), thickness: 0.02 }))
        }
      }
    }

    return {
      tree: union(...solids, ...plants),
      thin,
      collisionTree: union(...collide),
    }
  },
}
