// The retaining wall under the overlook: the old fill the plaza stands on,
// falling away from the south edge in overgrown terraces into the fog
// (scenes/sump.blockout.js, zone O: "a drop into fog").
//
//   { asset: 'overlook/cliff', at: [-5, -0.25, -22], yaw: Math.PI, params: { length: 140 } }
//
// This asset hangs: its origin is the middle of its TOP edge, and everything
// is below y = 0. The plane z = 0 is the edge of the plaza slab, and the
// terraces step out toward +Z (turned to face south with yaw pi). Nothing is
// walked on or reached, so nothing collides: a player who somehow gets over
// the railing falls through it and the game's respawn below y = -20 catches
// them.
//
// Why terraces and not one wall. A face that drops straight down under the
// railing cannot be seen from the railing: its front looks away from you, so
// all you see is fog. What the eye CAN see from above is anything facing up.
// So the fill falls in four walls and three shelves, each shelf deeper than
// the one above, and the shelves carry moss and seeded shrubs: from the
// railing the void below is green steps going down into the fog, and from
// the south (the overview camera, the gondola) the walls show their
// pilasters, drains, culverts and lamps.
//
//   wall A   y 0 .. -9      face 1 m proud of the slab edge (it hides the
//                           slab's greybox face), pilasters every 8 m, a
//                           string course at the slab's underside (-4), drains
//                           with rust streaks under them
//   shelf 1  y -9           out to z = 8
//   wall B   y -9 .. -22    face at z = 8: buttresses every 15 m, culvert
//                           mouths with sodium lamps over them
//   shelf 2  y -22          out to z = 20
//   wall C   y -22 .. -38   face at z = 20, buttresses
//   shelf 3  y -38          out to z = 36
//   wall D   y -38 .. -depth  face at z = 36, on down into the fog
//
// Cost. The walls and shelves are big boxes (two triangles a face) on a 1 m
// grid, which keeps the bake quick over 140 x 100 x 38 m; every face sits on
// the grid. The small things are thin geometry, which costs no sampling:
// drains, streaks, vines, lamps, and the shrubs (boxes written as triangles,
// panel() with a thickness).

import { box, repeat, subtract, translate, union } from '../../src/bake/sdf.js'
import { cablePath, mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const BACK = -1 // the walls' hidden back face, inside the slab's footprint
const SHELF = 3 // thickness of a shelf's lip

// The terraces: each wall's face (z), and the top of the shelf at its foot.
// The last wall runs down to `depth`.
const WALLS = [
  { face: 1, foot: -9, material: 'concrete.cool' },
  { face: 8, foot: -22, material: 'concrete.stained' },
  { face: 20, foot: -38, material: 'concrete.cool' },
  { face: 36, foot: null, material: 'concrete.dark' },
]
const SHELF_TOPS = ['moss.bright', 'moss', 'moss.dark']
const SHRUBS = [['leaf.sun', 'leaf', 'fern', 'leaf.lime'], ['leaf', 'fern', 'leaf.dark', 'leaf.teal'], ['leaf.dark', 'fern.dark', 'leaf.deep']]

// A box given by its min and max corners: easier to read for architecture
// that is placed by its faces than box() and translate() by centre and size.
function slab([x0, y0, z0], [x1, y1, z1], material) {
  return translate([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], box([x1 - x0, y1 - y0, z1 - z0], material))
}

// The same as thin geometry: a closed box of 12 triangles.
function block([x0, y0, z0], [x1, y1, z1], material) {
  const z = (z0 + z1) / 2
  return panel([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], { material, thickness: z1 - z0 })
}

// A flat strip hanging on a face that looks toward +Z, `z` in front of it:
// a streak of rust or a curtain of vine. Single-sided (it is seen only from
// the front), corners counter-clockwise from +Z.
function strip(x, top, width, height, z, material) {
  return panel([[x - width / 2, top - height, z], [x + width / 2, top - height, z], [x + width / 2, top, z], [x - width / 2, top, z]], { material, doubleSided: false })
}

export default {
  cellSize: 1,
  collision: false,

  build({ length = 140, depth = 100 } = {}, rng) {
    if (!(length >= 30 && Number.isInteger(length / 2))) throw new Error(`overlook/cliff: length must be an even number of metres, at least 30, got ${length}`)
    if (!(depth >= 60)) throw new Error(`overlook/cliff: depth must be at least 60 m (four walls), got ${depth}`)
    const L = length / 2
    const solids = []
    const thin = []

    // Walls and shelves. Each wall runs from the shelf above it (or the top)
    // to the next shelf's underside; each shelf is a lip SHELF thick whose
    // top carries a 1 m layer of moss, reaching back to the wall above.
    let top = 0
    WALLS.forEach(({ face, foot, material }, i) => {
      const bottom = foot ?? -depth
      solids.push(slab([-L, bottom, BACK], [L, top, face], material))
      if (foot !== null) {
        const next = WALLS[i + 1].face
        // (The moss is modelled 2 m thick, two cells, and the concrete is
        // listed first so it wins the lower metre of the lip where they meet.)
        solids.push(slab([-L, foot - SHELF, BACK], [L, foot - 1, next], 'concrete.light'))
        solids.push(slab([-L, foot - 2, face], [L, foot, next], SHELF_TOPS[i]))
        // Shrubs on the shelf: seeded clumps. One box reads as a crate from
        // above, so a clump is a wide, low mound with a smaller, taller crown
        // set off its centre in a second shade: two boxes that overlap make
        // a lumpy outline, which is what reads as a bush at 20 m and more.
        for (let x = -L + 1; x < L - 2; x += rng.range(2, 5)) {
          const w = rng.range(1.5, 4)
          const d = rng.range(1.5, 3)
          const h = rng.range(0.5, 1.25)
          const z = rng.range(face + 1 + d / 2, next - 1 - d / 2)
          thin.push(block([x, foot - 0.25, z - d / 2], [x + w, foot + h, z + d / 2], rng.pick(SHRUBS[i])))
          const cw = w * rng.range(0.4, 0.6)
          const cx = x + rng.range(0, w - cw)
          const cz = z + rng.range(-d / 4, d / 4)
          thin.push(block([cx, foot + h - 0.25, cz - cw / 2], [cx + cw, foot + h + rng.range(0.5, 1.5), cz + cw / 2], rng.pick(SHRUBS[i])))
        }
        // Vines down the wall below from the lip, toward +Z.
        for (let x = -L + 1; x < L - 1; x += rng.range(1.5, 4.5)) {
          if (rng.next() < 0.45) continue
          thin.push(strip(x, foot - 0.5, rng.range(0.5, 2), rng.range(2, 10), next + 0.05, rng.pick(['vine', 'vine.dark', 'leaf.dark'])))
        }
      }
      top = foot - SHELF + 1 // the next wall starts inside this shelf
    })

    // Wall A: pilasters, a string course at the slab's underside, drains.
    const faceA = WALLS[0].face
    solids.push(translate([-L + 5, -4.5, faceA], repeat('x', 8, Math.floor(length / 8), box([2, 9, 2], 'concrete.light'))))
    solids.push(slab([-L, -5, faceA - 1], [L, -3, faceA + 1], 'concrete.stained'))
    for (let x = -L + 9; x < L - 1; x += 8) {
      if (rng.next() < 0.6) {
        const y = -6 - 0.5 * Math.floor(rng.next() * 3)
        thin.push(tube([[x, y, 0], [x, y, faceA + 0.8], [x, y - 0.3, faceA + 1]], 0.18, { material: rng.next() < 0.5 ? 'rust' : 'metal.dark', sides: 6 }))
        thin.push(strip(x, y - 0.2, rng.range(0.5, 1), rng.range(2, 3), faceA + 0.02, 'rust.streak'))
      }
    }

    // Wall B: buttresses, and culvert mouths between them, dark inside, a
    // caged sodium lamp over each and a trickle of algae below.
    const faceB = WALLS[1].face
    solids.push(translate([-L + 8, -16, faceB], repeat('x', 15, Math.floor(length / 15), box([2, 12, 2], 'concrete.cool'))))
    const culverts = []
    for (let x = -L + 15; x < L - 5; x += 15) if (rng.next() < 0.6) culverts.push(x)
    const cutters = culverts.map((x) => slab([x - 2, -21, faceB - 2], [x + 2, -16, faceB + 1]))
    for (const x of culverts) {
      solids.push(slab([x - 2, -21, faceB - 4], [x + 2, -16, faceB - 2], 'void'))
      thin.push(block([x - 0.3, -15.2, faceB], [x + 0.3, -14.8, faceB + 0.4], 'lamp.sodium'))
      thin.push(strip(x, -21, 2, rng.range(3, 8), faceB + 0.02, 'algae'))
    }

    // Walls C and D: plain buttresses, fewer, broader.
    solids.push(translate([-L + 10, -30, WALLS[2].face], repeat('x', 20, Math.floor(length / 20), box([4, 16, 2], 'concrete'))))
    solids.push(translate([-L + 10, (-38 - depth) / 2, WALLS[3].face], repeat('x', 20, Math.floor(length / 20), box([4, depth - 38, 2], 'concrete.cool'))))

    // A few loose cables strung across wall A under the railing.
    for (let x = -L + 10; x < L - 20; x += rng.range(25, 40)) {
      thin.push(tube(cablePath([x, -2.5, faceA + 0.2], [x + 12, -2, faceA + 0.2], 1.5, 6), 0.05, { material: 'rubber', sides: 4 }))
    }

    const walls = union(...solids)
    const tree = cutters.length > 0 ? subtract(walls, ...cutters) : walls
    return { tree, thin: mergeMeshes(thin) }
  },
}
