// The roof garden's greenhouse (zone G, 'greenhouse' in
// scenes/sump.blockout.js): a small glazed house with a pitched glass roof
// and its door in the front.
//
//   { asset: 'garden/greenhouse', at: [x, 9, z], yaw: Math.PI }   // door to the south
//
// Origin: the middle of the footprint, on the roof; the door is in the
// FRONT (+Z) face, so the Sump turns it with yaw π to face the walk.
//
// The glass is opaque (the renderer has no transparency), so what makes it
// read as a greenhouse is the white frame drawn over it: thin square bars on
// a 0.75 m grid over the walls and the roof, a ridge running front to back
// (so the front is a glass gable), an open roof vent, a door with a pane lit
// from inside, and a violet grow-light bar under each eave for the night. The walls stand on a pale concrete plinth 0.5 m high,
// notched where the door is. On the gable, above the door, a small lime
// neon sign (the kit's) says this is a place that grows things, at night
// too. Soil sacks and potted plants by the door give the small scale.
//
// It is not entered: it collides as a plain box, plinth to ridge.

import { box, halfSpace, intersect, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, transformMesh, tube } from '../../src/bake/thin.js'
import sign from '../kit/neon-sign.js'
import { clump } from './_plants.js'

const PLINTH = 0.5
const EAVE = 2.5
const BAR = 0.04 // half-width of a frame bar
const PANE = 0.75 // the frame's grid

export default {
  cellSize: 0.125,
  collisionCellSize: 0.25,

  build({ width = 5, depth = 4, height = 3.5, frame = 'paint.white', glass = 'glass.green', roofGlass = 'glass', glow = 'neon.lime', growLight = 'neon.violet', doorPane = 'window.lit' } = {}, rng) {
    if (!(width >= 3 && depth >= 3 && Number.isInteger(width * 4) && Number.isInteger(depth * 4))) throw new Error(`garden/greenhouse: width and depth are multiples of 0.25 m, at least 3, got ${width} by ${depth}`)
    if (!(height >= EAVE + 0.5)) throw new Error(`garden/greenhouse: height must be at least ${EAVE + 0.5} m (the eaves are at ${EAVE}), got ${height}`)
    const hw = width / 2
    const hd = depth / 2
    const gw = hw - 0.125 // the glass walls stand a cell in from the plinth
    const gd = hd - 0.125
    const door = { w: 1.25, h: 2.25 }

    // The plinth, with a notch at the front for the door.
    const plinth = subtract(
      translate([0, (PLINTH - 0.5) / 2, 0], box([width, PLINTH + 0.5, depth], 'concrete.pale')),
      translate([0, PLINTH / 2 + 0.25, hd], box([door.w, PLINTH + 0.5, 0.75])),
    )
    // The glass walls; above them the gables (the walls' glass) and the
    // roof, a slab cut by two planes through the ridge, which runs front to
    // back (along Z) and overhangs the walls by a cell.
    const walls = translate([0, (PLINTH + EAVE) / 2, 0], box([2 * gw, EAVE - PLINTH, 2 * gd], glass))
    const rise = height - EAVE
    const run = hw
    const n = Math.hypot(1, rise / run)
    const pitch = [halfSpace([rise / run / n, 1 / n, 0], height / n), halfSpace([-rise / run / n, 1 / n, 0], height / n)]
    const prism = (size, material, drop = 0) => translate([0, -drop, 0], intersect(translate([0, (EAVE + height) / 2, 0], box(size, material)), ...pitch))
    // The roof is a shell 0.25 m thick (the same prism lowered and cut out),
    // so the gables under it are the walls' glass and the sign can hang on
    // the front one.
    const roof = subtract(prism([width, rise + 0.01, depth], roofGlass), prism([2 * gw, rise + 0.01, depth + 1], roofGlass, 0.25))
    const gables = prism([2 * gw, rise + 0.01, 2 * gd], glass, 0.125)
    // Soil sacks and potted plants either side of the door: the small scale.
    const fz = hd + 0.375
    const sacks = [-2.125, -1.5].map((x, i) => translate([x, i ? 0.375 : 0.25, fz], box([0.5, i ? 0.75 : 0.5, 0.5], i ? 'soil.red' : 'canvas')))
    const pots = [1.375, 2.125].map((x) => translate([x, 0.375, fz], box([0.5, 0.75, 0.5], 'soil.red')))
    const potPlants = [1.375, 2.125].map((x) => clump(rng, [x, 0.75, fz], 0.9))
    const tree = union(plinth, walls, gables, roof, ...sacks, ...pots, ...potPlants)

    // The white frame over every face, as thin square bars.
    const thin = []
    const bar = (a, b) => thin.push(tube([a, b], BAR, { material: frame, sides: 4 }))
    const out = 0.02 // how far the bars stand off the glass
    const steps = (half) => {
      const count = Math.round((2 * half) / PANE)
      return Array.from({ length: count + 1 }, (_, i) => -half + (i * 2 * half) / count)
    }
    const roofAt = (x) => EAVE + rise * (1 - Math.abs(x) / run)
    // Front and back walls: verticals up to the gable's slope, three rails
    // (broken by the door), and the gable's two edges.
    for (const side of [-1, 1]) {
      const z = side * (gd + out)
      for (const x of steps(gw)) {
        if (side > 0 && Math.abs(x) < door.w / 2 + 0.05) continue
        bar([x, PLINTH, z], [x, roofAt(x) - 0.1, z])
      }
      for (const y of [PLINTH + 0.05, 1.5, EAVE - 0.05]) {
        if (side > 0 && y < door.h) {
          bar([-gw, y, z], [-door.w / 2, y, z])
          bar([door.w / 2, y, z], [gw, y, z])
        } else bar([-gw, y, z], [gw, y, z])
      }
      bar([-gw, roofAt(gw) - 0.05, z], [0, roofAt(0) - 0.1, z])
      bar([0, roofAt(0) - 0.1, z], [gw, roofAt(gw) - 0.05, z])
    }
    // Side walls.
    for (const side of [-1, 1]) {
      const x = side * (gw + out)
      for (const z of steps(gd)) bar([x, PLINTH, z], [x, EAVE, z])
      for (const y of [PLINTH + 0.05, 1.5, EAVE - 0.05]) bar([x, y, -gd], [x, y, gd])
    }
    // Roof: rafters over the ridge, the ridge itself, and a purlin half way
    // down each slope.
    const lift = 0.06
    for (const z of steps(hd)) {
      bar([-hw, roofAt(hw) + lift, z], [0, roofAt(0) + lift, z])
      bar([0, roofAt(0) + lift, z], [hw, roofAt(hw) + lift, z])
    }
    for (const x of [-hw / 2, 0, hw / 2]) bar([x, roofAt(x) + lift, -hd], [x, roofAt(x) + lift, hd])
    // An open roof vent on the -X slope: a pane propped up on its high edge.
    const vx0 = -hw * 0.75
    const vx1 = -hw * 0.25
    thin.push(panel([[vx1, roofAt(vx1) + lift, 0.25], [vx1, roofAt(vx1) + lift, -1], [vx0, roofAt(vx0) + 0.4, -1], [vx0, roofAt(vx0) + 0.4, 0.25]], { material: 'glass.frosted', thickness: 0.03 }))

    // The door: a white frame, a pane lit from inside and a brass handle,
    // in the notch at the front; a warm lamp over it for the night.
    const dz = gd + 0.05
    thin.push(panel([[-door.w / 2, 0, dz], [door.w / 2, 0, dz], [door.w / 2, door.h, dz], [-door.w / 2, door.h, dz]], { material: frame, thickness: 0.05 }))
    thin.push(panel([[-door.w / 2 + 0.15, 0.9, dz + 0.03], [door.w / 2 - 0.15, 0.9, dz + 0.03], [door.w / 2 - 0.15, door.h - 0.15, dz + 0.03], [-door.w / 2 + 0.15, door.h - 0.15, dz + 0.03]], { material: doorPane, thickness: 0.01 }))
    thin.push(tube([[door.w / 2 - 0.15, 1.0, dz + 0.04], [door.w / 2 - 0.15, 1.0, dz + 0.12]], 0.03, { material: 'brass', sides: 4 }))
    thin.push(tube([[0, door.h + 0.12, gd + 0.02], [0, door.h + 0.12, gd + 0.25]], 0.05, { material: 'lamp.warm', sides: 4 }))

    // Grow lights: a violet bar under each eave, outside the glass (which is
    // opaque, so a light inside would never be seen). By day a thin purple
    // line; at night the brightest thing in the garden's far corner.
    for (const side of [-1, 1]) {
      const x = side * (gw + 0.1)
      thin.push(tube([[x, EAVE - 0.2, -gd + 0.25], [x, EAVE - 0.2, gd - 0.25]], 0.05, { material: growLight, sides: 4 }))
    }

    // The sign on the gable, above the door.
    const { thin: neon } = sign.build({ width: 1.25, height: 0.375, glow, accent: 'neon.white', lines: 1 }, rng)
    thin.push(transformMesh(neon, { translate: [0, EAVE + 0.3, gd + 0.03] }))

    return {
      tree,
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (height - 0.5) / 2, 0], box([width, height + 0.5, depth])),
    }
  },
}
