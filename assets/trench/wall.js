// Dressing for a stretch of the trench's retaining wall: what turns the bare
// 3 m face of a ground slab into a wall that has held back earth and water
// for decades (scenes/sump.blockout.js, zone T: "pipes along the walls,
// moss").
//
//   { asset: 'trench/wall', at: [x, -3, 18], yaw: 0 }       // the south wall, facing north
//   { asset: 'trench/wall', at: [x, -3, 24], yaw: Math.PI } // the north wall, facing south
//
// The wall is the plane z = 0 (the slab's face, which is not this asset's:
// zone 'site' owns the slabs) and the dressing stands off it toward +Z. The
// origin is the middle of the stretch at the foot of the wall, on the trench
// floor; the rim (plaza level) is `height` above it. A stretch is `length`
// metres along X; place them end to end.
//
// What it is made of, from big to small (the three scales the camera reads):
//   - a pilaster in the middle, 0.5 m wide and 0.25 m proud, and a coping
//     along the top, 0.25 proud, in pale concrete: the rhythm of the wall;
//   - a stained plinth 1 m tall and 0.125 m proud along the foot, where the
//     wall stays damp;
//   - a weep hole either side of the pilaster: a dark square with a stub of
//     drain pipe and a dark seeded drip of stain narrowing down from it;
//     a dark joint line 2 m up between two pours;
//   - seeded streaks of soot and algae running down from under the coping,
//     and vines hanging over the rim from a strip of moss on the coping's top
//     (the plaza's planting spilling over the edge).
// Solid parts are boxes on a 0.125 m grid (meshed at 0.0625 so the plinth is two cells); stains, holes and vines are thin
// panels a few millimetres off the wall. The solid parts collide (they are
// all against the wall and the pipes along the foot keep the player off them
// anyway); the thin parts never do.

import { box, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, tube } from '../../src/bake/thin.js'
import { decal } from './_decal.js'

const PROUD = 0.25 // how far the pilaster and the coping stand off the wall
const PLINTH = 1 // the plinth's height above the floor
const WEEP_Y = 1.375 // the middle of a weep hole, above the plinth

export default {
  cellSize: 0.0625, // the plinth is 0.125 m proud: two cells

  build({ length = 6, height = 3, vines = 3, streaks = 2 } = {}, rng) {
    if (!(length >= 2 && height >= 2)) throw new Error('trench/wall: length and height must be 2 m or more')
    const foot = -0.5 // the foundation: down into the floor, as every standing thing does
    const pilaster = translate([0, (foot + height - PROUD) / 2, PROUD / 2], box([0.5, height - PROUD - foot, PROUD], 'concrete.pale'))
    const coping = translate([0, height - PROUD / 2, PROUD / 2], box([length, PROUD, PROUD], 'concrete.pale'))
    const plinth = translate([0, (foot + PLINTH) / 2, 0.0625], box([length, PLINTH - foot, 0.125], 'concrete.stained'))
    const tree = union(coping, pilaster, plinth)

    // Thin parts lie this far off the wall, in front of the plinth where
    // they cross it, so they never share a plane with a solid face.
    const off = (z) => z + 0.006
    // A quad on the wall: x0..x1 at the top (y1), x2..x3 at the bottom (y0).
    const onWall = (top, bottom, y1, y0, z, material) =>
      decal([[bottom[0], y0, z], [bottom[1], y0, z], [top[1], y1, z], [top[0], y1, z]], [0, 0, 1], material)
    const thin = []

    for (const side of [-1, 1]) {
      const x = side * length / 4
      // The hole: a small dark square and a stub of plastic drain pipe in it.
      thin.push(onWall([x - 0.1, x + 0.1], [x - 0.1, x + 0.1], WEEP_Y + 0.1, WEEP_Y - 0.1, off(0), 'void'))
      thin.push(tube([[x, WEEP_Y - 0.03, -0.05], [x, WEEP_Y - 0.03, 0.15]], 0.05, { material: rng.pick(['rust', 'metal.dark', 'plastic.black']), sides: 6 }))
      // A drip of stain under the hole, as wide as the hole where it leaves
      // it and narrowing as it runs down, dark like the hole, so hole and
      // stain read as one wet mark. Two earlier versions read as people from
      // the plaza: a fan widening under the dark square was a hooded figure,
      // and a narrow rust strip to the floor under it, with a white pipe
      // stub, was a small figure with a head and an arm. Anything that
      // widens downward under a dark square does; this narrows.
      // It runs down the wall to the plinth and on down the plinth's face.
      const top = WEEP_Y - 0.1
      const end = PLINTH - rng.range(0.25, 0.55)
      const lean = rng.range(-0.04, 0.04)
      const at = (y) => { const k = (top - y) / (top - end); return [x + lean * k - 0.1 + 0.07 * k, x + lean * k + 0.1 - 0.07 * k] }
      const stain = rng.pick(['concrete.black', 'algae', 'moss.wet'])
      thin.push(onWall(at(top), at(PLINTH), top, PLINTH, off(0), stain))
      thin.push(onWall(at(PLINTH), at(end), PLINTH, end, off(0.125), stain))
    }
    // The joint between two lifts of the pour, 2 m up: a dark line along
    // the stretch, broken by the pilaster.
    for (const side of [-1, 1]) {
      thin.push(onWall([side * 0.25, side * length / 2], [side * 0.25, side * length / 2], 2.02, 1.98, off(0), 'concrete.dark'))
    }

    // Streaks down from under the coping, clear of the pilaster. They narrow
    // only a little: tapered to a point they read as hanging pennants.
    const clearOf = (x, half) => Math.abs(x) > 0.25 + half + 0.05
    for (let i = 0; i < streaks; i++) {
      const w = rng.range(0.15, 0.35)
      const x = rng.range(-length / 2 + w + 0.1, length / 2 - w - 0.1)
      if (!clearOf(x, w)) continue
      const bottom = rng.range(PLINTH + 0.25, height - 1)
      thin.push(onWall([x - w, x + w], [x - w * 0.7, x + w * 0.5], height - PROUD - 0.01, bottom, off(0), rng.pick(['concrete.black', 'algae', 'concrete.stained', 'rust.streak'])))
    }

    // Moss along the coping's top, a hair above the plaza.
    thin.push(decal([[-length / 2, height + 0.012, 0], [-length / 2, height + 0.012, PROUD], [length / 2, height + 0.012, PROUD], [length / 2, height + 0.012, 0]], [0, 1, 0], rng.pick(['moss.bright', 'moss', 'grass'])))
    // Vines hanging over the rim: a mat over the coping's face, and from its
    // lower edge a fringe of narrow strands of different lengths, in two tones.
    for (let i = 0; i < vines; i++) {
      const w = rng.range(0.3, 0.7)
      const x = rng.range(-length / 2 + w, length / 2 - w)
      if (!clearOf(x, w)) continue
      const tones = rng.pick([['vine', 'vine.dark'], ['vine.dark', 'leaf'], ['fern', 'vine']])
      const under = height - PROUD - 0.02
      thin.push(onWall([x - w, x + w], [x - w * 0.9, x + w * 0.9], height, under, off(PROUD), tones[0]))
      const strands = Math.max(2, Math.round(w / 0.12))
      for (let k = 0; k < strands; k++) {
        const sx = x - w * 0.85 + (k + 0.5) * (1.7 * w / strands)
        const half = rng.range(0.04, 0.08)
        const drop = rng.range(0.4, 1.9)
        const drift = rng.range(-0.1, 0.1)
        thin.push(onWall([sx - half, sx + half], [sx + drift - half * 0.4, sx + drift + half * 0.4], under, under - drop, off(PROUD + 0.01 + 0.002 * k), tones[k % 2]))
      }
    }

    return { tree, thin: mergeMeshes(thin) }
  },
}
