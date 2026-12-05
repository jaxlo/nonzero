// The skyline: the rest of the city in silhouette beyond the fog, seen from
// the overlook (scenes/sump.blockout.js, zone O, 'skyline').
//
//   { asset: 'overlook/skyline', at: [-5, 0, -140], yaw: 0, seed: 3 }
//
// It is scenery nobody can reach, so it is the cheapest thing that makes a
// horizon: a few dozen towers written directly as triangles (thin geometry),
// no SDF and no collision. The bake therefore samples nothing for it. A tower
// is only the four faces anyone can see from the plaza, front, top and two
// sides, single-sided quads of two triangles each: 8 triangles, where a
// closed box would be 12. The whole asset is well under a thousand.
//
// Slim is what reads as far: the fog (src/client/world-material.js) leaves
// little of anything beyond about 140 m, so the skyline cannot be put much
// further than 100 to 130 m, and at that distance a tower 30 m wide looms like
// a building next door. Hence the widths.
//
// Layout, in the asset's frame (front +Z faces the plaza): two rows of
// towers across `width` metres. The near row stands at z = 0 and is lower
// and darker; the far row stands 30 m behind it and is taller and paler,
// because the fog (src/client/world-material.js) has eaten more of it. Every
// tower starts 100 m below the plaza, so its foot is lost in the void, and
// rises to a seeded height above it (near row -4 to 22 m, far row 12 to
// 48 m). The towers stand apart, 10 to 28 m in the near row and 6 to 20 m in
// the far one, so the sky shows between them: with gaps of 0 to 14 m and
// heights up to 80 m the rows read from the overlook as one solid wall from
// the foot of the view to the sky. Some towers get a set-back crown or a
// mast, and most (`lit`, 0.8) carry 6 to 13 lit windows on their front:
// those emit, so at night the skyline is a horizon of lit points through the
// fog rather than a blank dark band. The middle 30 m of the near row is kept
// low so the long view south from the Root's axis stays open.

import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const FOOT = -100 // every tower's foot, far below the plaza (y = 0)

// The visible faces of a box from its min and max corners: front (+Z), top,
// and the two sides, each wound counter-clockwise seen from outside.
function block(x0, x1, y0, y1, z0, z1, material) {
  const face = (corners) => panel(corners, { material, doubleSided: false })
  return mergeMeshes([
    face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]), // front
    face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]), // top
    face([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]), // +X side
    face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]), // -X side
  ])
}

export default {
  collision: false,

  build({ width = 360, lit = 0.8 } = {}, rng) {
    if (!(width >= 60)) throw new Error(`overlook/skyline: width must be at least 60 m, got ${width}`)
    const parts = []
    const rows = [
      { z: 0, depth: [8, 16], wide: [6, 14], gap: [10, 28], tall: [-4, 22], material: ['concrete.dark', 'concrete.black', 'stone.dark'] },
      { z: -30, depth: [12, 24], wide: [8, 20], gap: [6, 20], tall: [12, 48], material: ['concrete.cool', 'concrete', 'plaster.grey'] },
    ]
    for (const row of rows) {
      let x = -width / 2 + rng.range(0, 10)
      while (x < width / 2) {
        const w = Math.round(rng.range(...row.wide))
        const d = Math.round(rng.range(...row.depth))
        // Near the Root's axis the near row stays below the eye line.
        const axis = row.z === 0 && Math.abs(x + w / 2) < 15
        const h = axis ? rng.range(-6, 0) : Math.round(rng.range(...row.tall))
        const z0 = row.z - d / 2
        const z1 = row.z + d / 2
        const material = rng.pick(row.material)
        parts.push(block(x, x + w, FOOT, h, z0, z1, material))
        if (!axis && w >= 10 && rng.next() < 0.4) {
          // A set-back crown, a third narrower and a few metres taller.
          const inset = Math.round(w / 3)
          parts.push(block(x + inset / 2, x + w - inset / 2, h, h + Math.round(rng.range(4, 12)), z0 + 2, z1 - 2, material))
        } else if (!axis && rng.next() < 0.35) {
          // A mast with its tip lit red, for aircraft that no longer fly.
          const top = h + rng.range(8, 18)
          parts.push(tube([[x + w / 2, h, row.z], [x + w / 2, top, row.z]], 0.4, { material: 'metal.dark', sides: 3 }))
          parts.push(block(x + w / 2 - 0.6, x + w / 2 + 0.6, top, top + 1.2, row.z - 0.6, row.z + 0.6, 'led.red'))
        }
        // A few lit windows: single-sided quads just in front of the face.
        if (!axis && rng.next() < lit) {
          const count = 6 + Math.floor(rng.next() * 8)
          for (let i = 0; i < count; i++) {
            const wx = x + 1 + rng.next() * (w - 4)
            const wy = rng.range(Math.max(-10, h - 40), h - 3)
            const fz = z1 + 0.1
            parts.push(panel([[wx, wy, fz], [wx + 3, wy, fz], [wx + 3, wy + 2, fz], [wx, wy + 2, fz]], { material: rng.pick(['window.warm', 'window.cool', 'window.lit']), doubleSided: false }))
          }
        }
        x += w + rng.range(...row.gap)
      }
    }
    return { thin: mergeMeshes(parts) }
  },
}
