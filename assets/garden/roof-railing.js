// The open railing round the free edges of the roof garden (zone G,
// 'roof-railing' in scenes/sump.blockout.js).
//
//   { asset: 'garden/roof-railing', at: [x, 9, z], yaw, params: { length: 21 } }
//
// A straight run along X, `length` long, centred on the origin, standing on
// the roof's edge. White-painted steel to match the greenhouse, three rails
// and a posts every 1.5 m, with a kick plate at the foot and a planter box
// hung on the inside (+Z) every few metres, trailing green. It is open, as
// the level rules ask (docs/authoring.md, section 9: "railings, not walls"),
// so the camera can hang outside it and the player sees through it.
//
// What a player collides with: a slab 1.1 m tall and 0.25 m thick where the
// bars are, so nobody walks off the roof. The camera is not stopped by thin
// bars.

import { box, translate, union } from '../../src/bake/sdf.js'
import { railing } from '../../src/bake/thin.js'

const HEIGHT = 1.1

export default {
  cellSize: 0.125,

  build({ length = 21, rail = 'paint.white', boxes = 4 } = {}, rng) {
    if (!(length >= 1 && Number.isInteger(length * 4))) throw new Error(`garden/roof-railing: length must be a multiple of 0.25 m, at least 1, got ${length}`)
    const h = length / 2
    const thin = [railing([[-h, 0, 0], [h, 0, 0]], { material: rail, height: HEIGHT, spacing: 1.5, rails: 3, radius: 0.035 })]
    // The kick plate along the foot, and the hung planter boxes: a rail box
    // 1 m long on the inside face, its top at the top rail, spilling green
    // down both sides of the bars.
    const parts = [translate([0, 0.0625, 0.125], box([length, 0.375, 0.25], 'concrete.pale'))]
    for (let i = 0; i < boxes; i++) {
      const x = -h + ((i + 0.5) * length) / boxes + rng.range(-0.5, 0.5)
      parts.push(translate([x, HEIGHT - 0.25, 0.25], box([1, 0.375, 0.375], 'paint.green')))
      const material = rng.pick(['leaf.lime', 'moss.bright', 'leaf.sun'])
      parts.push(translate([x, HEIGHT - 0.0625, 0.25], box([1.25, 0.25, 0.5], material)))
      parts.push(translate([x + rng.range(-0.25, 0.25), HEIGHT - 0.6, -0.1875], box([0.5, rng.range(0.5, 1.0), 0.25], 'vine')))
      if (rng.next() < 0.6) parts.push(translate([x + rng.range(-0.375, 0.375), HEIGHT + 0.125, 0.25], box([0.25, 0.25, 0.25], rng.pick(['flower.pink', 'flower.yellow', 'flower.red', 'flower.white']))))
    }
    return {
      tree: union(...parts),
      thin,
      collisionTree: translate([0, HEIGHT / 2, 0], box([length, HEIGHT, 0.25])),
    }
  },
}
