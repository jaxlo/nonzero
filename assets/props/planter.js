// A raised planter with its plants: the blockout's prop kind 'planter',
// nominal box 2 x 1 x 2 m (propKinds in scenes/sump.blockout.js). Fifteen
// of them: the court's corners, the overlook, the pocket yard and two rows on
// the roof garden.
//
// The box is a heavy cast planter, walls half a metre thick (two cells of
// the 25 cm grid this asset uses), with a pale coping round the top and the
// soil 12.5 cm below it. It is 1 m tall, which stops a player (anything
// from 0.35 to 0.7 m would look climbable and not be).
//
// The plants are what the planter is for, so they are big: the green has to
// read from the camera, 8 m back and 3 m up. Three kinds, picked by the seed
// (or `plant` in params):
//   shrub  a cluster of faceted leaf balls with flowers dotted on them;
//   palm   a pale leaning trunk with a crown of fronds, ferns at its foot;
//   spiky  a burst of long blades (an agave, a cordyline) and flowers.
// Leaf balls are SDF spheres, faceted by the coarse grid, which suits the
// flat-colour style; blades and fronds are thin panels with a little
// thickness, so they show from both sides and cost 12 triangles each.
//
// Only the planter collides (a `collisionTree` of the box): plants overhang
// and must not snag the player.

import { box, sphere, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const SIZE = 2
const H = 1
const SOIL = 0.875
const PLANTS = ['shrub', 'palm', 'spiky']
const BODIES = ['concrete.pale', 'stone', 'tile.green', 'plaster.cream', 'tile.blue', 'concrete.pale']
const LEAVES = ['leaf.lime', 'leaf.sun', 'leaf', 'fern', 'leaf.teal', 'leaf.light']
const FLOWERS = ['flower.pink', 'flower.red', 'flower.orange', 'flower.yellow', 'flower.white', 'flower.purple']

// A blade: a long diamond from `base`, `length` long, leaving at `yaw` and
// rising at `pitch` (0 flat, PI/2 straight up), `width` across its middle.
function blade(base, yaw, pitch, length, width, material) {
  const dir = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]
  const side = [Math.cos(yaw) * width / 2, 0, -Math.sin(yaw) * width / 2]
  const at = (t) => base.map((b, i) => b + dir[i] * length * t)
  const mid = at(0.45)
  const tip = at(1)
  // Drooping tips: pull the tip down by a fifth of the length.
  tip[1] -= length * 0.2 * Math.cos(pitch)
  const a = base
  const b = mid.map((m, i) => m + side[i])
  const d = mid.map((m, i) => m - side[i])
  // The four corners are not quite planar once the tip droops; a panel with
  // thickness copes, and at this size nobody can tell.
  return panel([a, b, tip, d], { material, thickness: 0.02 })
}

export default {
  cellSize: 0.25,
  collisionCellSize: 0.5,

  build({ plant } = {}, rng) {
    const kind = plant ?? rng.pick(PLANTS)
    if (!PLANTS.includes(kind)) throw new Error(`props/planter: plant must be one of ${PLANTS.join(', ')}, got '${plant}'`)

    // The planter: a box down to the foundation, hollowed to the soil, its
    // top half metre a pale coping. (A coping proud of the body by less
    // than a cell bakes as a slant, so the two are flush.)
    const material = rng.pick(BODIES)
    const body = translate([0, 0, 0], box([SIZE, 1, SIZE], material))
    const coping = translate([0, H - 0.25, 0], box([SIZE, 0.5, SIZE], material === 'stone' ? 'concrete.light' : 'stone'))
    const well = translate([0, SOIL + 0.5, 0], box([SIZE - 1, 1, SIZE - 1]))
    const soil = translate([0, SOIL - 0.25, 0], box([SIZE - 0.5, 0.5, SIZE - 0.5], 'soil.dark'))
    const parts = [subtract(union(body, coping), well), soil]
    const thin = []

    // A band of wet moss round the foot of the body.
    const h = SIZE / 2 + 0.005
    const moss = rng.pick(['moss.wet', 'moss', 'algae'])
    for (const [a, b] of [[[-h, h], [h, h]], [[h, h], [h, -h]], [[h, -h], [-h, -h]], [[-h, -h], [-h, h]]]) {
      const top = rng.range(0.15, 0.4)
      thin.push(panel([[a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], top, b[1]], [a[0], top, a[1]]], { material: moss, doubleSided: false }))
    }

    // Two or three trailing vines over the rim, down a side.
    const vines = 2 + Math.floor(rng.range(0, 2))
    for (let i = 0; i < vines; i++) {
      const side = Math.floor(rng.range(0, 4))
      const along = rng.range(-0.7, 0.6)
      const low = rng.range(0.15, 0.5)
      const w = rng.range(0.15, 0.3)
      const out = SIZE / 2 + 0.03
      // Corners in (along, height) on the face; turned onto the chosen side.
      const face = [[along, low], [along + w, low], [along + w, H + 0.02], [along, H + 0.02]]
      const turn = ([u, y]) => [[u, y, out], [out, y, -u], [-u, y, -out], [-out, y, u]][side]
      thin.push(panel(face.map(turn), { material: rng.pick(['vine', 'vine.dark', 'moss.bright']), thickness: 0.03 }))
    }

    const leaf = rng.pick(LEAVES)
    const flower = rng.pick(FLOWERS)
    if (kind === 'shrub') {
      // Three to five leaf balls, the biggest in the middle.
      const balls = [translate([0, SOIL + 0.55, 0], sphere(0.7, leaf))]
      const n = 2 + Math.floor(rng.range(0, 3))
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + rng.range(-0.4, 0.4)
        const r = rng.range(0.4, 0.55)
        balls.push(translate([Math.sin(a) * 0.5, SOIL + 0.35 + rng.range(0, 0.5), Math.cos(a) * 0.5], sphere(r, rng.pick([leaf, 'leaf.dark', 'leaf.sun']))))
      }
      parts.push(...balls)
      // Flowers: small cubes on the upper surface of the cluster.
      for (let i = 0; i < 8; i++) {
        const a = rng.range(0, Math.PI * 2)
        const up = rng.range(0.3, 1.2)
        const r = 0.72 * Math.cos(up)
        const p = [Math.sin(a) * r, SOIL + 0.55 + 0.72 * Math.sin(up), Math.cos(a) * r]
        thin.push(panel([[p[0] - 0.07, p[1], p[2] - 0.07], [p[0] - 0.07, p[1], p[2] + 0.07], [p[0] + 0.07, p[1], p[2] + 0.07], [p[0] + 0.07, p[1], p[2] - 0.07]], { material: flower, thickness: 0.1 }))
      }
    } else if (kind === 'palm') {
      // A leaning pale trunk, a crown of drooping fronds, ferns at its foot.
      const lean = rng.range(0, Math.PI * 2)
      const top = [Math.sin(lean) * 0.35, SOIL + rng.range(2.2, 2.8), Math.cos(lean) * 0.35]
      thin.push(tube([[0, SOIL - 0.1, 0], [top[0] * 0.4, SOIL + 1.2, top[2] * 0.4], top], 0.11, { material: 'trunk.pale', sides: 6 }))
      for (let i = 0; i < 8; i++) {
        const yaw = (i / 8) * Math.PI * 2 + rng.range(-0.2, 0.2)
        thin.push(blade(top, yaw, rng.range(0.05, 0.45), rng.range(1.3, 1.8), 0.4, rng.pick([leaf, 'leaf.sun', 'leaf'])))
      }
      parts.push(translate(top, sphere(0.25, 'leaf.dark')))
      for (let i = 0; i < 7; i++) {
        const yaw = (i / 7) * Math.PI * 2 + rng.range(-0.3, 0.3)
        thin.push(blade([0, SOIL, 0], yaw, rng.range(0.6, 1.0), rng.range(0.7, 1.0), 0.25, rng.pick(['fern', 'fern.dark', 'leaf.lime'])))
      }
    } else {
      // A burst of long blades from the middle and a few flower spikes.
      for (let i = 0; i < 14; i++) {
        const yaw = (i / 14) * Math.PI * 2 + rng.range(-0.2, 0.2)
        thin.push(blade([0, SOIL - 0.05, 0], yaw, rng.range(0.7, 1.35), rng.range(1.1, 1.7), 0.2, rng.pick([leaf, leaf, 'leaf.lime', 'leaf.teal'])))
      }
      for (let i = 0; i < 3; i++) {
        const a = rng.range(0, Math.PI * 2)
        const x = Math.sin(a) * 0.3
        const z = Math.cos(a) * 0.3
        const tip = SOIL + rng.range(1.5, 2.1)
        thin.push(tube([[x, SOIL, z], [x * 1.4, tip, z * 1.4]], 0.02, { material: 'leaf.dark', sides: 4 }))
        thin.push(panel([[x * 1.4 - 0.08, tip - 0.3, z * 1.4], [x * 1.4 + 0.08, tip - 0.3, z * 1.4], [x * 1.4 + 0.08, tip + 0.05, z * 1.4], [x * 1.4 - 0.08, tip + 0.05, z * 1.4]], { material: flower, thickness: 0.12 }))
      }
    }

    return {
      tree: union(...parts),
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (H - 0.5) / 2, 0], box([SIZE, H + 0.5, SIZE])),
    }
  },
}
