// A raised planting bed that screens the depot's apron from the court
// (scenes/sump.blockout.js, zone D, volumes 'depot-bed-north' and
// 'depot-bed-south', 3 x 1 x 12 m, with the 4 m gate between them).
//
// A concrete trough 1 m tall, full of dark soil, overgrown: a seeded row of
// shrubs along it in several greens, a few flowering ones, ferns that spill
// over the edge and moss down the walls. The shrubs stop under 2 m above
// the ground, so the bed screens at the player's height but the camera,
// 3 m up, sees over it into the depot, and nothing here is taller than the
// player (the zone's brief).
//
// Frame: origin at the middle of the footprint on the ground, the long side
// along Z (as the blockout's volume, so it is placed with yaw 0). The trough
// reaches 0.5 m below the ground. Trough and shrubs are one SDF tree on a
// 0.25 m grid: the shrubs come out faceted, which is the style. Moss and
// fern fronds are thin geometry.
//
// Collision is the trough alone, a plain box 1 m tall (the greybox's):
// the plants do not stop anyone, they are drawn over the trough's top.
//
// Params: `length` (along Z, default 12, a multiple of 0.5), `bloom`
// (default 'flower.pink', the colour of the flowering shrubs).

import { box, sphere, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel } from '../../src/bake/thin.js'

const WIDTH = 3
const HEIGHT = 1
const WALL = 0.25
const SOIL = 0.875 // the soil's top, an eighth below the rim
const GREENS = ['leaf', 'leaf.sun', 'leaf.dark', 'leaf.teal', 'leaf.lime', 'fern']

export default {
  collisionCellSize: 0.5,

  build({ length = 12, bloom = 'flower.pink' } = {}, rng) {
    if (!(length >= 2 && Number.isInteger(length * 2))) throw new Error(`depot/planting-bed: length must be a multiple of 0.5 m, 2 or more, got ${length}`)
    const trough = subtract(
      translate([0, (HEIGHT - 0.5) / 2, 0], box([WIDTH, HEIGHT + 0.5, length], 'concrete.light')),
      translate([0, HEIGHT, 0], box([WIDTH - 2 * WALL, 2 * (HEIGHT - SOIL + 0.125), length - 2 * WALL])),
    )
    const soil = translate([0, SOIL - 0.25, 0], box([WIDTH - 2 * WALL, 0.5, length - 2 * WALL], 'soil.dark'))

    // Shrubs: one every 1.5 m or so along the bed, wandering across it, each
    // a cluster of two or three balls. Their tops stay under 1.9 m.
    const shrubs = []
    for (let z = -length / 2 + 1; z <= length / 2 - 1; z += 1.25 + rng.next() * 0.75) {
      const x = rng.range(-0.5, 0.5)
      const r = rng.range(0.55, 0.7)
      const green = rng.pick(GREENS)
      const flowering = rng.next() < 0.3
      shrubs.push(translate([x, SOIL + r * 0.5, z], sphere(r, green)))
      shrubs.push(translate([x + rng.range(-0.4, 0.4), SOIL + r * 0.4, z + rng.range(0.3, 0.6)], sphere(r * 0.7, flowering ? bloom : rng.pick(GREENS))))
      if (rng.next() < 0.5) shrubs.push(translate([x + rng.range(-0.3, 0.3), SOIL + r * 1.1, z - 0.2], sphere(r * 0.6, 'leaf.sun')))
    }

    // Thin: moss down the walls in seeded patches, and clumps of fern
    // fronds leaning out over the rim on both long sides.
    const thin = []
    const hw = WIDTH / 2
    for (const s of [-1, 1]) {
      for (let z = -length / 2 + 0.5; z < length / 2 - 0.5; z += 1.5 + rng.next()) {
        const h = rng.range(0.2, 0.7)
        const w = rng.range(0.5, 1.2)
        const x = s * (hw + 0.005)
        const quad = [[x, HEIGHT - h, z], [x, HEIGHT - h, z + w], [x, HEIGHT, z + w], [x, HEIGHT, z]]
        thin.push(panel(s > 0 ? quad.slice().reverse() : quad, { material: rng.pick(['moss', 'moss.dark', 'moss.wet']), doubleSided: false }))
      }
      for (let z = -length / 2 + 0.75; z < length / 2 - 0.75; z += 0.75 + rng.next() * 1.25) {
        // A clump of fronds: flat blades from inside the rim, leaning out
        // over it and drooping, each a little different.
        const material = rng.pick(['fern', 'fern.dark', 'leaf.lime', 'leaf.teal'])
        for (let i = 0; i < 3; i++) {
          const out = rng.range(0.4, 0.8)
          const dz = z + i * 0.25
          const droop = rng.range(0.05, 0.4)
          // A thin closed blade (2 cm), not a bare double-sided quad, whose
          // two faces would share one plane.
          thin.push(panel([
            [s * (hw - 0.4), HEIGHT + 0.15, dz],
            [s * (hw - 0.4), HEIGHT + 0.15, dz + 0.4],
            [s * (hw + out), HEIGHT - droop, dz + 0.25],
            [s * (hw + out), HEIGHT - droop, dz + 0.15],
          ], { material, thickness: 0.02 }))
        }
      }
    }

    return {
      tree: union(soil, trough, ...shrubs),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (HEIGHT - 0.5) / 2, 0], box([WIDTH, HEIGHT + 0.5, length])),
    }
  },
}
