// A crate, or what stands in a crate's place: the blockout's prop kind
// 'crate', nominal box 1 x 1 x 1 m (propKinds in scenes/sump.blockout.js),
// front +Z. The depot has seven in loose groups; other zones may pile more.
//
// The seed picks one of three, so a group of them never repeats:
//   wood     a timber crate: a frame round each face with the panel set
//            back 12.5 cm, planks drawn as thin dark lines, a stencil mark;
//   plastic  three stacked plastic bread crates with handle slots, the top
//            one full of fruit;
//   tarp     a timber crate under a tarpaulin with a rope round it.
// `kind` in params forces one of them.
//
// Every variant fills the same 1 m box and collides as it: a metre is too
// high to step on, which is what a crate in the player's way should be.

import { box, mirror, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const S = 1 // the side of the box
const KINDS = ['wood', 'plastic', 'tarp']

// A timber crate of side `s` standing on y = `y0`: a box with each face's
// panel set back, leaving a 12.5 cm frame.
function woodCrate(s, y0, material) {
  const solid = translate([0, y0 + s / 2, 0], box([s, s, s], material))
  const inset = s - 0.25
  // A 1 m cutter whose inner face is 12.5 cm inside the face, mirrored to
  // the opposite face; the bottom one is buried in the foundation.
  const reach = s / 2 + 0.5 - 0.125
  const cut = (axis) => {
    const size = axis === 'x' ? [1, inset, inset] : axis === 'z' ? [inset, inset, 1] : [inset, 1, inset]
    const at = axis === 'x' ? [reach, 0, 0] : axis === 'z' ? [0, 0, reach] : [0, reach, 0]
    return translate([0, y0 + s / 2, 0], mirror(axis, translate(at, box(size))))
  }
  return subtract(solid, cut('x'), cut('z'), cut('y'))
}

export default {
  cellSize: 0.0625,
  collisionCellSize: 0.25,

  build({ kind } = {}, rng) {
    const pick = kind ?? rng.pick(KINDS)
    if (!KINDS.includes(pick)) throw new Error(`props/crate: kind must be one of ${KINDS.join(', ')}, got '${kind}'`)
    const thin = []
    let tree

    if (pick === 'wood' || pick === 'tarp') {
      const s = pick === 'tarp' ? 0.875 : S
      const wood = rng.pick(['wood.pale', 'wood', 'plywood'])
      tree = union(woodCrate(s, 0, wood), translate([0, -0.25, 0], box([s - 0.125, 0.5, s - 0.125], 'wood.dark')))
      // Planks: dark lines across the set-back front and side panels.
      const back = s / 2 - 0.12
      for (let i = 1; i < 3; i++) {
        const y = 0.125 + i * (s - 0.25) / 3
        thin.push(panel([[-back, y - 0.01, back], [back, y - 0.01, back], [back, y + 0.01, back], [-back, y + 0.01, back]], { material: 'wood.dark', doubleSided: false }))
        thin.push(panel([[back, y - 0.01, back], [back, y - 0.01, -back], [back, y + 0.01, -back], [back, y + 0.01, back]], { material: 'wood.dark', doubleSided: false }))
      }
      if (pick === 'wood') {
        // A stencilled mark on the front panel.
        const mark = rng.pick(['paint.black', 'paint.red', 'hazard.yellow'])
        const z = back + 0.003
        thin.push(panel([[-0.2, 0.45, z], [0.2, 0.45, z], [0.2, 0.6, z], [-0.2, 0.6, z]], { material: mark, doubleSided: false }))
      } else {
        // The tarp: a sheet over the top hanging part way down every side,
        // and a rope round it.
        const cloth = rng.pick(['tarp.blue', 'tarp.green', 'tarp.orange', 'canvas'])
        tree = union(tree, translate([0, s + 0.03, 0], box([S, 0.125, S], cloth)))
        const h = S / 2
        const drop = s - rng.range(0.3, 0.5)
        for (const [a, b] of [[[-h, h], [h, h]], [[h, h], [h, -h]], [[h, -h], [-h, -h]], [[-h, -h], [-h, h]]]) {
          thin.push(panel([[a[0], drop, a[1]], [b[0], drop, b[1]], [b[0], s + 0.03, b[1]], [a[0], s + 0.03, a[1]]], { material: cloth, thickness: 0.02 }))
        }
        thin.push(tube([[-h - 0.01, s - 0.15, -h - 0.01], [h + 0.01, s - 0.15, -h - 0.01], [h + 0.01, s - 0.15, h + 0.01], [-h - 0.01, s - 0.15, h + 0.01], [-h - 0.01, s - 0.15, -h - 0.01]], 0.015, { material: 'canvas', sides: 4 }))
      }
    } else {
      // Three plastic crates, each a third of a metre, with a handle slot in
      // the front and back; slightly different colours.
      const colours = ['plastic.red', 'plastic.blue', 'plastic.yellow', 'plastic.green']
      const layers = []
      const h = S / 3
      for (let i = 0; i < 3; i++) {
        const c = rng.next() < 0.6 && i > 0 ? layers[i - 1].c : rng.pick(colours)
        layers.push({ c })
      }
      const crates = layers.map(({ c }, i) => {
        const y = i * h
        const shell = translate([0, y + h / 2, 0], box([S, h - 0.01, S], c))
        const handles = translate([0, y + h - 0.1, 0], box([0.375, 0.125, S + 0.5]))
        return subtract(shell, handles)
      })
      // The open top: the top crate hollow and filled with fruit to near the rim.
      const hollow = translate([0, 2.5 * h + 0.125, 0], box([S - 0.125, h, S - 0.125]))
      const fruit = translate([0, 2 * h + 0.1, 0], box([S - 0.125, 0.15, S - 0.125], rng.pick(['flower.orange', 'leaf.lime', 'flower.red', 'flower.yellow'])))
      tree = union(subtract(union(...crates), hollow), fruit, translate([0, -0.25, 0], box([S - 0.125, 0.5, S - 0.125], 'plastic.black')))
    }

    return {
      tree,
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (S - 0.5) / 2, 0], box([S, S + 0.5, S])),
    }
  },
}
