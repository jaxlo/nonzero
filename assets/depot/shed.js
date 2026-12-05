// The depot shed: the long, low building against the Sump's east wall
// (scenes/sump.blockout.js, zone D, volume 'depot-shed', 8 x 7 x 28 m). It
// is a facade, never entered; what matters is its west face, which the whole
// apron looks at, with the roller door on the Root's east-west axis.
//
// Built here facing +Z, 28 m along X and 8 m deep; the fragment turns it
// with yaw 90 degrees so the front faces west (+X in the Sump). The origin is
// the middle of the footprint on the ground; the walls reach 0.5 m below.
//
// The face, bottom to top, so that the eye gets something at three scales:
//   - mass: a pale rendered lower wall 4 m tall on a stained plinth, a dark
//     ledge at 4 m, galvanised cladding above it with vertical ribs, and a
//     pale cap at the top: three horizontal bands that make a 28 m wall read
//     as a building rather than a block;
//   - mid detail: the roller door (4 m by 3.5 m, its drum housing under the
//     ledge, hazard-striped jambs, raised 0.75 m over a lit gap), a row of
//     clerestory windows in the cladding with a gap in the middle for the
//     fragment's sign, a red side door, an electrical cabinet, and a lit
//     office window in each end wall;
//   - small detail: the door's slats, the warm light under it, sodium lamps
//     either side of it, downpipes, a drip line under the ledge, vines
//     hanging off the cap, and conduits that run from the cabinet along the
//     wall and drop to the charging posts (`drops`, local x of each post; the
//     fragment's posts stand there).
//
// How it is built: one solid block on a 0.25 m grid with the openings cut
// out of it, as docs/authoring.md section 4 recommends for architecture.
// Behind every opening is a core of dark glass (as in kit/shell): each cut
// goes deeper than the core's face so the core shows through. All parts are
// on the grid and at least two cells thick. Thin geometry (src/bake/thin.js)
// for the slats, the stripes, pipes, lamps' glow and stains.
//
// The roof is a shallow well inside a parapet, with a skylight and vents.
//
// Collision is one plain box, 28 x 8 m and 7 m tall: 12 triangles.
//
// Params: `walls` (the render, default 'concrete.pale'), `cladding`
// (default 'metal.galvanised'), `door` (default 'metal.blue'), `lit` (the
// share of clerestory windows lit, default 0.5), `drops` (default
// [-2.5, -5.5, -8.5]).

import { box, mirror, repeat, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, tube } from '../../src/bake/thin.js'

const WIDTH = 28
const DEPTH = 8
const HEIGHT = 7
const FOUNDATION = 0.5
// The walls stand 0.25 m inside the footprint; the plinth, the ledge, the
// cap and the cladding's ribs stand proud to the footprint's edge.
const HW = WIDTH / 2 - 0.25 // 13.75
const HD = DEPTH / 2 - 0.25 // 3.75
const CORE = HD - 0.5 // the dark glass behind every opening
const LEDGE = { bottom: 4, top: 4.5 }
const DOOR = { width: 4, height: 3.5, raised: 0.75 }
const SIDE_DOOR = { x: 10, width: 1.5, height: 2.5 }
const CABINET = { x: -11.5, width: 1, bottom: 0.75, top: 2.25 }
const WINDOW = { width: 1.5, height: 1, y: 5.5, spacing: 3.5, xs: [5.25, 8.75, 12.25] }
const END_WINDOW = { width: 2, height: 1.25, y: 2.5 }

export default {
  collisionCellSize: 0.5,

  build({ walls = 'concrete.pale', cladding = 'metal.galvanised', door = 'metal.blue', lit = 0.5, drops = [-2.5, -5.5, -8.5] } = {}, rng) {
    if (!Array.isArray(drops) || !drops.every((x) => Math.abs(x) < HW - 1)) throw new Error('depot/shed: drops must be a list of x positions within the front face')
    const below = (y0, y1) => [(y0 + y1) / 2, y1 - y0] // centre and height of a band
    const band = (y0, y1, w, d, material) => {
      const [y, h] = below(y0, y1)
      return translate([0, y, 0], box([w, h, d], material))
    }

    // --- The block --------------------------------------------------------
    const lower = band(-FOUNDATION, LEDGE.bottom, 2 * HW, 2 * HD, walls)
    const plinth = band(-FOUNDATION, 0.5, WIDTH, DEPTH, 'concrete.stained')
    const ledge = band(LEDGE.bottom, LEDGE.top, WIDTH, DEPTH, 'concrete.dark')
    const upper = band(LEDGE.top, HEIGHT - 0.5, 2 * HW, 2 * HD, cladding)
    const cap = band(HEIGHT - 0.5, HEIGHT, WIDTH, DEPTH, 'concrete.dark')
    // The cladding's ribs: 0.5 m wide every metre, standing 0.25 m out to
    // the footprint (and as deep again into the wall, so no part is thinner
    // than two cells), along the front and back (mirrored) and both ends.
    const ribH = HEIGHT - 0.5 - LEDGE.top
    const ribY = LEDGE.top + ribH / 2
    const ribsFB = mirror('z', translate([-13, ribY, HD], repeat('x', 1, 27, box([0.5, ribH, 0.5], cladding))))
    const ribsEnds = mirror('x', translate([HW, ribY, -3], repeat('z', 1, 7, box([0.5, ribH, 0.5], cladding))))

    // --- Openings ---------------------------------------------------------
    // Every cutter reaches from outside the footprint to 0.25 m past the core.
    const cutDepth = DEPTH / 2 - CORE + 0.5
    const cutZ = DEPTH / 2 + 0.25 - cutDepth / 2
    const opening = (x, y0, y1, w) => {
      const [y, h] = below(y0, y1)
      return translate([x, y, cutZ], box([w, h, cutDepth]))
    }
    const cuts = [
      opening(0, -1, DOOR.height, DOOR.width),
      opening(SIDE_DOOR.x, 0, SIDE_DOOR.height, SIDE_DOOR.width),
    ]
    // Clerestory windows, three each side of the middle, on the front only
    // (the back is a metre from the plaza's east wall).
    for (const x of WINDOW.xs) {
      for (const sx of [-1, 1]) {
        cuts.push(translate([sx * x, WINDOW.y, cutZ], box([WINDOW.width, WINDOW.height, cutDepth])))
      }
    }
    // An office window in each end wall, so the ends seen from the north and
    // south approaches are not blank (lit warm below, with the thin detail).
    for (const sx of [-1, 1]) {
      cuts.push(translate([sx * (WIDTH / 2 - cutDepth / 2 + 0.25), END_WINDOW.y, 0], box([cutDepth, END_WINDOW.height, END_WINDOW.width])))
    }
    // The roof: a well 0.5 m deep inside a parapet (the cap), so the roof
    // seen from the catwalks and the hab block has an edge, with a frosted
    // skylight strip and three vent boxes standing in it, below the 7 m top.
    cuts.push(translate([0, HEIGHT, 0], box([WIDTH - 1, 1, DEPTH - 1])))
    const block = subtract(union(lower, plinth, ledge, upper, cap, ribsFB, ribsEnds), ...cuts)
    const roofTop = HEIGHT - 0.5
    const skylight = translate([-2, roofTop, -1], box([18, 0.5, 1.5], 'glass.frosted')) // half sunk in the roof
    const vents = [-9, 4, 10].map((x) => translate([x, roofTop + 0.25, 1.75], box([1, 0.5, 1], 'metal.galvanised')))
    const core = band(-FOUNDATION, HEIGHT - 0.75, 2 * HW - 1, 2 * CORE, 'window.dark')

    // --- What fills the openings -------------------------------------------
    // The roller door: a slatted panel in the opening, raised over a dark gap,
    // and its drum housing above it, under the ledge. The gap shows the lit
    // inside of the shed (warm light under the door, day and night), listed
    // before the core so it wins their shared face.
    const doorZ = CORE // doors are 0.5 m thick, half inside the core: their faces 0.25 m in front of it
    const doorPanel = translate([0, (DOOR.raised + DOOR.height) / 2, doorZ], box([DOOR.width, DOOR.height - DOOR.raised, 0.5], door))
    const gap = translate([0, (DOOR.raised - FOUNDATION) / 2, CORE - 0.25], box([DOOR.width, DOOR.raised + FOUNDATION, 0.5], 'window.warm'))
    const drum = translate([0, (DOOR.height + LEDGE.bottom) / 2, HD - 0.125], box([DOOR.width + 1, LEDGE.bottom - DOOR.height, 0.75], 'metal.dark'))
    // Hazard-striped jambs either side of the door, standing out to the
    // footprint; the black stripes are thin panels on their faces.
    const jambs = mirror('x', translate([DOOR.width / 2 + 0.25, (DOOR.height - FOUNDATION) / 2, HD], box([0.5, DOOR.height + FOUNDATION, 0.5], 'hazard.yellow')))
    // The side door: painted, set in its opening 0.25 m behind the wall.
    const sideDoor = translate([SIDE_DOOR.x, (SIDE_DOOR.height - 0.25 - FOUNDATION) / 2, doorZ], box([SIDE_DOOR.width - 0.25, SIDE_DOOR.height - 0.25 + FOUNDATION, 0.5], 'paint.red'))
    // The electrical cabinet, half in the wall.
    const cabinet = translate([CABINET.x, (CABINET.bottom + CABINET.top) / 2, HD], box([CABINET.width, CABINET.top - CABINET.bottom, 0.5], 'metal.blue'))
    // Sodium lamps either side of the door, and one over the side door: a
    // dark housing half in the wall, lit on its face and underside (thin
    // panels, below).
    const LAMPS = [[-3.25, 3.25], [3.25, 3.25], [SIDE_DOOR.x, SIDE_DOOR.height + 0.5]]
    const lamps = LAMPS.map(([x, y]) => translate([x, y, HD], box([0.5, 0.5, 0.5], 'metal.dark')))

    const tree = union(gap, doorPanel, drum, jambs, sideDoor, cabinet, ...lamps, skylight, ...vents, block, core)

    // --- Thin detail ------------------------------------------------------
    const thin = []
    const face = (x0, y0, x1, y1, z, material) => panel([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], { material, doubleSided: false })
    // The door's slats: a dark line every 0.25 m, and a rubber bottom edge.
    const doorFace = doorZ + 0.25 + 0.005
    for (let y = DOOR.raised + 0.25; y < DOOR.height - 0.1; y += 0.25) thin.push(face(-DOOR.width / 2, y - 0.02, DOOR.width / 2, y + 0.02, doorFace, 'metal.dark'))
    thin.push(face(-DOOR.width / 2, DOOR.raised, DOOR.width / 2, DOOR.raised + 0.08, doorFace, 'rubber'))
    // Black stripes on the jambs, every 0.5 m.
    const jambFace = HD + 0.25 + 0.005
    for (const sx of [-1, 1]) {
      const x = sx * (DOOR.width / 2 + 0.25)
      for (let y = 0.25; y < DOOR.height; y += 0.5) thin.push(face(x - 0.25, y, x + 0.25, y + 0.25, jambFace, 'hazard.black'))
    }
    // Lit clerestory windows: a seeded share.
    for (const x of WINDOW.xs) {
      for (const sx of [-1, 1]) {
        if (rng.next() >= lit) continue
        thin.push(face(sx * x - WINDOW.width / 2, WINDOW.y - WINDOW.height / 2, sx * x + WINDOW.width / 2, WINDOW.y + WINDOW.height / 2, CORE + 0.01, 'window.cool'))
      }
    }
    // The end windows: lit warm on the core's end faces (corners
    // counter-clockwise seen from outside).
    for (const sx of [-1, 1]) {
      const x = sx * (HW - 0.5 + 0.01)
      const [y0, y1] = [END_WINDOW.y - END_WINDOW.height / 2, END_WINDOW.y + END_WINDOW.height / 2]
      const [z0, z1] = [-END_WINDOW.width / 2, END_WINDOW.width / 2]
      const quad = [[x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1]]
      thin.push(panel(sx > 0 ? quad : quad.slice().reverse(), { material: 'window.warm', doubleSided: false }))
    }
    // The lamps' light: the lower half of each housing's face, and its
    // underside (facing down: corners counter-clockwise seen from below).
    for (const [x, y] of LAMPS) {
      thin.push(face(x - 0.2, y - 0.25, x + 0.2, y, HD + 0.255, 'lamp.sodium'))
      thin.push(panel([[x - 0.2, y - 0.255, HD], [x + 0.2, y - 0.255, HD], [x + 0.2, y - 0.255, HD + 0.2], [x - 0.2, y - 0.255, HD + 0.2]], { material: 'lamp.sodium', doubleSided: false }))
    }
    // A wet drip line under the ledge, either side of the door's drum: it
    // gives the ledge a shadow to sit on. (Rust streaks under the windows were
    // tried: in flat colour a narrow one read as a pole holding up a sign,
    // and a short one as a plaque.)
    for (const [x0, x1] of [[-HW, -DOOR.width / 2 - 0.5], [DOOR.width / 2 + 0.5, HW]]) {
      thin.push(face(x0, LEDGE.bottom - 0.3, x1, LEDGE.bottom, HD + 0.005, 'concrete.wet'))
    }
    // Downpipes from the cap to the plinth, standing off the lower wall.
    for (const x of [-13.25, -7, 7, 13.25]) {
      thin.push(tube([[x, HEIGHT - 0.25, DEPTH / 2 + 0.1], [x, LEDGE.top + 0.1, DEPTH / 2 + 0.1], [x, LEDGE.bottom - 0.1, HD + 0.15], [x, 0.6, HD + 0.15], [x, 0.6, DEPTH / 2 + 0.2]], 0.07, { material: x > 0 ? 'copper.patina' : 'metal', sides: 6 }))
    }
    // Conduits: up out of the cabinet, along the wall under the ledge, and
    // down to each charging post's cap (1.5 m).
    const run = 3.5
    const cz = HD + 0.1
    const far = Math.max(...drops)
    thin.push(tube([[CABINET.x, CABINET.top, cz], [CABINET.x, run, cz], [far, run, cz]], 0.05, { material: 'metal.galvanised', sides: 6 }))
    for (const x of drops) {
      thin.push(tube([[x, run, cz], [x, 1.6, cz], [x, 1.5, cz + 0.2]], 0.04, { material: 'metal.galvanised', sides: 6 }))
    }
    // Vines hanging off the cap at a few seeded places: a clump of narrow
    // strips of different lengths, on the face of the cladding's ribs.
    const vineColours = ['vine', 'vine.dark', 'leaf', 'moss.bright']
    for (const x0 of [-12.5 + rng.next() * 3, -4 - rng.next() * 2, 4 + rng.next() * 2, 11 + rng.next() * 2]) {
      for (let i = 0; i < 6; i++) {
        const x = x0 + i * 0.25
        const length = 0.75 + rng.next() * (i % 3 === 1 ? 4 : 2)
        thin.push(face(x, HEIGHT - 0.25 - length, x + 0.25, HEIGHT - 0.25, DEPTH / 2 + 0.02 + i * 0.002, vineColours[(i + Math.floor(x0)) & 3]))
      }
    }
    // Stained foot: a band of wet moss on the plinth's front.
    // In three pieces, so it does not cross the two doorways.
    const doorEdge = DOOR.width / 2 + 0.5
    for (const [x0, x1] of [[-WIDTH / 2, -doorEdge], [doorEdge, SIDE_DOOR.x - SIDE_DOOR.width / 2], [SIDE_DOOR.x + SIDE_DOOR.width / 2, WIDTH / 2]]) {
      thin.push(face(x0, 0, x1, 0.2, DEPTH / 2 + 0.005, 'moss.wet'))
    }

    return {
      tree,
      thin: mergeMeshes(thin),
      collisionTree: translate([0, (HEIGHT - FOUNDATION) / 2, 0], box([WIDTH, HEIGHT + FOUNDATION, DEPTH])),
    }
  },
}
