// A small tree grown up through broken paving: for the corners of the
// plaza, the edge of the promenade, the pocket yard and the beds.
//
// - The trunk and branches are thin tubes (bark), leaning and forking with
//   the seed. A trunk 0.3 m thick is under two cells of any grid a crown
//   can afford, so it is not part of the SDF tree.
// - The crown is the shrub's recipe on a bigger scale: soft, displaced
//   clumps of leaves at the ends of the branches, shade greens below and
//   sun greens on top, with leaves standing out of the surface (thin quads)
//   to rag the outline.
// - At its foot a low mound of dark soil and a few slabs of paving tipped
//   up by the roots (thin boxes), so the tree reads as having broken
//   through the floor rather than standing on it.
//
// Only the trunk collides: `collisionTree` is a 0.5 m square post up to the
// first fork. The crown never does (the camera and the player pass under
// and through it), so a tree is placed off the routes, with its crown
// above head height: the lowest leaves are at about 0.5 x height, 2.5 m
// for the 5 m default. Origin: the foot of the trunk, on the ground.

import { box, displace, smoothUnion, sphere, translate } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'
import { check, dome, leaf } from './_plant.js'

const PALETTES = {
  green: ['leaf.deep', 'leaf', 'leaf.sun'],
  light: ['leaf.dark', 'leaf.light', 'leaf.lime'],
  teal: ['leaf.deep', 'leaf.teal', 'leaf.light'],
  autumn: ['leaf.olive', 'leaf.autumn', 'leaf.yellow'],
}

export default {
  cellSize: 0.4,
  collisionCellSize: 0.25,
  soft: true,
  simplify: true, // merges the trunk post's flat sides; the round crown has none to merge

  build({ height = 5, palette = 'green', paving = true, trunk = 'bark' } = {}, rng) {
    check('tree', 'height', height, 3, 9)
    const [low, mid, high] = PALETTES[palette] ?? []
    if (!low) throw new Error(`foliage/tree: palette must be one of ${Object.keys(PALETTES).join(', ')}, got ${palette}`)
    const thin = []
    const lumps = []

    // Trunk: a slight lean in a seeded direction, up to the fork.
    const lean = rng.range(0, 2 * Math.PI)
    // The fork is low (0.42 x height) and the crown's lumps sit high on the
    // branch ends, so the limbs show between trunk and crown: without them
    // the tree read as a lollipop (a stick under a ball).
    const fork = height * 0.42
    const tilt = height * 0.06
    const top = [Math.cos(lean) * tilt, fork, Math.sin(lean) * tilt]
    const waist = [top[0] * 0.3, fork * 0.5, top[2] * 0.3]
    // Thicker below the middle than above it, and three roots flaring out
    // over the soil, so the foot grips the ground.
    thin.push(tube([[0, -0.3, 0], waist], 0.21, { material: trunk, sides: 6 }))
    thin.push(tube([waist, top], 0.15, { material: trunk, sides: 6 }))
    for (let k = 0; k < 3; k++) {
      const a = lean + (k / 3) * 2 * Math.PI + rng.range(-0.3, 0.3)
      thin.push(tube([[0, 0.45, 0], [Math.cos(a) * 0.35, 0.08, Math.sin(a) * 0.35], [Math.cos(a) * 0.7, -0.05, Math.sin(a) * 0.7]], 0.08, { material: trunk, sides: 4 }))
    }

    // Branches from the fork, each ending in a clump of the crown.
    const spread = height * 0.4
    const branches = 3 + Math.floor(rng.next() * 2)
    const turn = rng.range(0, 2 * Math.PI)
    for (let b = 0; b < branches; b++) {
      const a = turn + (b / branches) * 2 * Math.PI + rng.range(-0.4, 0.4)
      const r = spread * rng.range(0.5, 0.9)
      const end = [top[0] + Math.cos(a) * r, height * rng.range(0.62, 0.72), top[2] + Math.sin(a) * r]
      thin.push(tube([top, [(top[0] + end[0]) / 2, (fork + end[1]) / 2 + 0.2, (top[2] + end[2]) / 2], end], 0.1, { material: trunk, sides: 4 }))
      lumps.push(translate([end[0], end[1] + height * 0.04, end[2]], sphere(height * rng.range(0.15, 0.19), b % 2 ? low : mid)))
    }
    // The top of the crown, above the fork, in the sunlit green.
    lumps.push(translate([top[0], height * 0.8, top[2]], sphere(height * 0.2, high)))
    lumps.push(translate([top[0] + rng.range(-0.4, 0.4), height * 0.74, top[2] + rng.range(-0.4, 0.4)], sphere(height * 0.22, mid)))
    const crown = displace({ amplitude: height * 0.025, wavelength: height * 0.12, seed: Math.floor(rng.next() * 1000) }, smoothUnion(height * 0.05, ...lumps))

    // Leaves standing out of the crown, all round and mostly on top.
    for (let i = 0; i < Math.round(height * 10); i++) {
      const a = rng.range(0, 2 * Math.PI)
      const up = rng.range(-0.3, 1)
      const h = Math.sqrt(1 - up * up)
      const out = [Math.cos(a) * h, up, Math.sin(a) * h]
      const r = height * rng.range(0.44, 0.5)
      thin.push(leaf([top[0] + out[0] * r, height * 0.68 + out[1] * r * 0.5, top[2] + out[2] * r], {
        facing: [-Math.sin(a), 0.6, Math.cos(a)],
        up: out,
        length: rng.range(0.4, 0.6),
        width: rng.range(0.22, 0.32),
        material: up > 0.4 ? high : up > -0.1 ? mid : low,
        doubleSided: true,
      }))
    }

    if (paving) {
      // Soil and roots at the foot; slabs of paving tipped up around it.
      thin.push(dome(rng, { width: 1.6, depth: 1.6, base: 0.02, rise: 0.12, material: 'soil.dark' }))
      thin.push(dome(rng, { width: 1.1, depth: 1.1, base: 0.06, rise: 0.08, material: 'moss' }))
      for (let s = 0; s < 4; s++) {
        const a = (s / 4) * 2 * Math.PI + rng.range(-0.3, 0.3)
        const c = [Math.cos(a), Math.sin(a)]
        const t = [-c[1], c[0]]
        const r0 = rng.range(0.55, 0.75)
        const r1 = r0 + rng.range(0.4, 0.6)
        const w = rng.range(0.25, 0.4)
        const lift = rng.range(0.08, 0.2)
        thin.push(panel([
          [c[0] * r0 - t[0] * w, lift, c[1] * r0 - t[1] * w],
          [c[0] * r0 + t[0] * w, lift, c[1] * r0 + t[1] * w],
          [c[0] * r1 + t[0] * w, 0.02, c[1] * r1 + t[1] * w],
          [c[0] * r1 - t[0] * w, 0.02, c[1] * r1 - t[1] * w],
        ], { material: rng.pick(['paving', 'paving.dark', 'concrete.light']), thickness: 0.08 }))
      }
    }

    const collisionTree = translate([0, fork / 2 - 0.25, 0], box([0.5, fork + 0.5, 0.5], trunk))
    return { tree: crown, thin: mergeMeshes(thin), collisionTree }
  },
}
