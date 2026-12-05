// Planting for the roof garden's assets (zone G of scenes/sump.blockout.js):
// the brightest greens in the plaza, in shapes that read from the camera 8 m
// behind the player.
//
// This is a helper (the leading '_' means it is not an asset): the garden's
// planters and the greenhouse import it to fill their beds. Everything comes
// back as SDF nodes, so it is meshed and coloured with the asset that uses
// it, and everything is drawn from the asset's seeded `rng` so the same seed
// always grows the same bed.
//
// The style is flat colour per face, so a plant is a silhouette: a cluster of
// faceted balls (the mesher leaves them as low-poly lumps) in two or three
// greens, sunlit on top, with a few flower heads and the odd tall spike to
// break the line of the bed. Nothing here collides on its own account: the
// asset decides what a player bumps into.

import { sphere, translate, union } from '../../src/bake/sdf.js'
import { tube } from '../../src/bake/thin.js'

// From sun to shade, the greens a clump is built from. The first is the top.
const GREENS = [
  ['leaf.lime', 'leaf.sun', 'fern'],
  ['leaf.sun', 'grass', 'leaf.light'],
  ['moss.bright', 'leaf.lime', 'fern'],
  ['leaf.light', 'leaf.sun', 'leaf'],
]
const FLOWERS = ['flower.pink', 'flower.yellow', 'flower.white', 'flower.orange', 'flower.purple', 'flower.red']

// One clump of leaves standing on the point [x, y, z], about `size` metres
// across: a few overlapping balls, the lower ones darker, and sometimes a
// sprinkle of flowers on top.
export function clump(rng, [x, y, z], size) {
  const [top, mid, low] = rng.pick(GREENS)
  const r = size / 2
  const parts = [
    translate([x, y + r * 0.3, z], sphere(r * 0.9, low)),
    translate([x + rng.range(-0.3, 0.3) * r, y + r * 0.85, z + rng.range(-0.3, 0.3) * r], sphere(r * 0.7, mid)),
    translate([x + rng.range(-0.2, 0.2) * r, y + r * 1.3, z + rng.range(-0.2, 0.2) * r], sphere(Math.max(0.26, r * 0.45), top)),
  ]
  // Flower heads are 0.5 m across: big enough to survive a 0.25 m grid and
  // to read as colour from the camera, which is all a flower has to do here.
  if (rng.next() < 0.5) {
    const flower = rng.pick(FLOWERS)
    for (let i = 0; i < 2; i++) {
      const a = rng.range(0, Math.PI * 2)
      parts.push(translate([x + Math.cos(a) * r * 0.55, y + r * 1.1, z + Math.sin(a) * r * 0.55], sphere(0.25, flower)))
    }
  }
  return union(...parts)
}

// A tall spike (a cane, a sunflower, a reed) rising from [x, y, z]: a head
// on a stem. Breaks the flat top of a bed at head height. The head is SDF
// (part of the tree); the stem is far too thin for the grid, so it comes
// back as thin geometry for the asset to draw: { head, stem }.
export function spike(rng, [x, y, z], height) {
  const head = rng.pick(['flower.yellow', 'leaf.lime', 'flower.orange'])
  return {
    head: translate([x, y + height, z], sphere(0.375, head)),
    stem: tube([[x, y - 0.25, z], [x, y + height - 0.25, z]], 0.05, { material: 'fern', sides: 4 }),
  }
}

// A bed of planting along X: `length` by `depth` metres, its soil surface at
// height y, centred on x = 0 and z = z0. Clumps every metre or so, `growth`
// metres across (a [min, max] range), with a spike here and there when
// `spikes` (a share, 0 to 1) asks for them. Returns { tree, thin }: the
// SDF planting and the spikes' stems.
export function bed(rng, { length, depth, y, z0 = 0, growth = [1.2, 1.7], spikes = 0.18 }) {
  const parts = []
  const thin = []
  const count = Math.max(1, Math.round(length / 0.9))
  const step = length / count
  for (let i = 0; i < count; i++) {
    const x = -length / 2 + step * (i + 0.5) + rng.range(-0.15, 0.15)
    const z = z0 + rng.range(-0.15, 0.15) * depth
    parts.push(clump(rng, [x, y, z], rng.range(growth[0], growth[1])))
    if (rng.next() < spikes) {
      const { head, stem } = spike(rng, [x + step * 0.4, y, z], rng.range(1.2, 1.9))
      parts.push(head)
      thin.push(stem)
    }
  }
  return { tree: union(...parts), thin }
}
