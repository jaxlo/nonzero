// The kit's building shell: a facade block of any size, for the Sump's 20 to
// 40 m buildings (B1 to B3, the depot shed), made to be dressed by the zone
// that owns it.
//
//   { asset: 'kit/shell', at: [x, 0, z], yaw, seed,
//     params: { width: 12, depth: 8, floors: 6, windows: 'grid' } }
//
// What it is: a solid block `floors` storeys of 3.5 m tall, with
//   - windows recessed `recess` metres into every face, in a pattern:
//       'grid'    a window every `spacing` metres on every floor (the default)
//       'ribbon'  one long band per floor
//       'none'    blank walls (a party wall, the back of something)
//     The back of every recess is the dark glass of the block's core
//     (window.dark), and a seeded fraction `lit` of the grid windows glows
//     (window.warm, emissive), different for every seed;
//   - on the ground floor, `ground`: 'shop' (one wide opening in the front
//     face, +Z), 'same' (the pattern of the floors above) or 'blank';
//   - a ledge round the building at every floor line, 0.5 m tall, 0.25 m
//     proud of the walls (`ledges: false` leaves them off);
//   - a parapet `parapet` metres tall round a sunken roof (0 for none).
//
// Units and the grid: everything is axis-aligned and on the 0.25 m grid the
// mesher is exact on, which is why sizes are checked: width, depth and the
// window sizes must be multiples of 0.5 m. Turn the building with the
// placement's yaw, never inside the asset. The origin is the middle of its
// footprint at ground level; it reaches 0.5 m below the ground like every
// asset that stands on it.
//
// Cost, measured: a 12 x 21 x 8 m block bakes in well under a second; a
// 38 x 39.5 x 20 m one (B1, 11 floors) in about 2 s, most of it sampling the
// grid (measured with scripts/look.mjs on the development machine).
// What a player collides with is a plain box (`collisionTree`) on a 0.5 m
// grid: 12 triangles, whatever the windows.
//
// To dress it in another asset, call the module's build from yours and add
// to the tree:
//
//   import shell from '../kit/shell.js'
//   const { tree, thin, collisionTree } = shell.build({ width: 20, floors: 8 }, rng)
//   return { tree: union(tree, myBalconies), thin, collisionTree }
//
// (and copy `cellSize` and `collisionCellSize` from this module onto yours).

import { box, mirror, repeat, subtract, translate, union } from '../../src/bake/sdf.js'
import { panel } from '../../src/bake/thin.js'

const FOUNDATION = 0.5 // metres below the ground
const STOREY = 3.5
const LEDGE = { height: 0.5, proud: 0.25 }
const PARAPET_WALL = 0.5 // thickness of the parapet
const EDGE = 0.75 // no window is closer than this to a corner
// How far a window's cutter reaches past the glass, into the core. Were the
// cut to stop exactly at the glass, the cut wall and the core would have a
// face in the same plane there, and the wall (listed first) would win it:
// the windows would come out wall-coloured.
const PAST_GLASS = 0.25

export default {
  collisionCellSize: 0.5,

  build({
    width = 12, depth = 8, floors = 6,
    windows = 'grid', windowWidth = 1.5, windowHeight = 1.5, sill = 1, spacing = 3, recess = 0.5,
    ground = 'shop', ledges = true, parapet = 1, lit = 0.25,
    walls = 'concrete.pale', trim = 'concrete', glass = 'window.dark', light = 'window.warm',
  } = {}, rng) {
    for (const [name, value] of Object.entries({ width, depth, windowWidth, windowHeight, spacing })) {
      if (!(value > 0 && Number.isInteger(value * 2))) throw new Error(`kit/shell: ${name} must be a positive multiple of 0.5 m, got ${value}`)
    }
    if (!(Number.isInteger(floors) && floors >= 1)) throw new Error(`kit/shell: floors must be a whole number, 1 or more, got ${floors}`)
    if (!['grid', 'ribbon', 'none'].includes(windows)) throw new Error(`kit/shell: windows is 'grid', 'ribbon' or 'none', not '${windows}'`)
    if (!['shop', 'same', 'blank'].includes(ground)) throw new Error(`kit/shell: ground is 'shop', 'same' or 'blank', not '${ground}'`)
    if (sill + windowHeight > STOREY - LEDGE.height) throw new Error('kit/shell: a window must end below the ledge of its floor')

    const height = floors * STOREY
    const top = height + parapet
    const body = translate([0, (top - FOUNDATION) / 2, 0], box([width, top + FOUNDATION, depth], walls))
    const cuts = []
    if (parapet > 0) cuts.push(translate([0, top, 0], box([width - 2 * PARAPET_WALL, 2 * parapet, depth - 2 * PARAPET_WALL])))

    // The rows of windows: every floor, or every floor but the ground one.
    const firstRow = ground === 'same' ? 0 : 1
    const rows = floors - firstRow
    const rowY = firstRow * STOREY + sill + windowHeight / 2 // centre of the lowest row
    const across = (length) => Math.max(0, Math.floor((length - 2 * EDGE) / spacing)) // windows along a face
    const nx = across(width)
    const nz = across(depth)
    const lights = []
    if (windows !== 'none' && rows > 0) {
      if (windows === 'grid') {
        // One window of each face, repeated along the face and up the floors
        // (one evaluation however many windows: sdf.js, repeat), then mirrored
        // onto the opposite face.
        if (nx > 0) {
          const row = repeat('y', STOREY, rows, repeat('x', spacing, nx, box([windowWidth, windowHeight, 2 * recess + PAST_GLASS])))
          cuts.push(mirror('z', translate([-(nx - 1) * spacing / 2, rowY, depth / 2 - PAST_GLASS / 2], row)))
        }
        if (nz > 0) {
          const row = repeat('y', STOREY, rows, repeat('z', spacing, nz, box([2 * recess + PAST_GLASS, windowHeight, windowWidth])))
          cuts.push(mirror('x', translate([width / 2 - PAST_GLASS / 2, rowY, -(nz - 1) * spacing / 2], row)))
        }
        lights.push(...litWindows({ width, depth, nx, nz, rows, rowY, spacing, windowWidth, windowHeight, recess, lit, rng, light }))
      } else {
        // A band along each face, per floor.
        const band = (length) => length - 2 * EDGE
        cuts.push(mirror('z', translate([0, rowY, depth / 2 - PAST_GLASS / 2], repeat('y', STOREY, rows, box([band(width), windowHeight, 2 * recess + PAST_GLASS])))))
        cuts.push(mirror('x', translate([width / 2 - PAST_GLASS / 2, rowY, 0], repeat('y', STOREY, rows, box([2 * recess + PAST_GLASS, windowHeight, band(depth)])))))
      }
    }
    if (ground === 'shop') {
      // A shop front: most of the ground floor of the front face, 3 m tall.
      cuts.push(translate([0, 1.5, depth / 2 - PAST_GLASS / 2], box([width - 2 * EDGE - 1, 3, 2 * recess + PAST_GLASS])))
    }

    // Behind every recess: the dark glass of the core, which is the rest of
    // the block shrunk by the recess. It stops half a metre under the roof so
    // the roof well stays the wall's material.
    const core = translate([0, (height - 0.5 - FOUNDATION) / 2, 0], box([width - 2 * recess, height - 0.5 + FOUNDATION, depth - 2 * recess], glass))
    const parts = [subtract(body, ...cuts), core]
    if (ledges && floors > 1) {
      const ledge = box([width + 2 * LEDGE.proud, LEDGE.height, depth + 2 * LEDGE.proud], trim)
      parts.push(translate([0, STOREY - LEDGE.height / 2, 0], repeat('y', STOREY, floors - 1, ledge)))
    }
    return {
      tree: union(...parts),
      thin: lights.length > 0 ? lights : undefined,
      collisionTree: translate([0, (top - FOUNDATION) / 2, 0], box([width, top + FOUNDATION, depth])),
    }
  },
}

// A glowing pane at the back of a seeded share of the grid windows: a panel
// 1 cm in front of the glass, facing out. Each face is walked window by
// window, row by row, and every window draws one number from the generator,
// so the same seed lights the same windows.
function litWindows({ width, depth, nx, nz, rows, rowY, spacing, windowWidth, windowHeight, recess, lit, rng, light }) {
  if (!(lit > 0)) return []
  const panels = []
  const w = windowWidth / 2
  const h = windowHeight / 2
  // Each face: how far out its glass is, its outward direction (sign, axis),
  // and how many windows run along it.
  const faces = [
    { axis: 'z', sign: 1, count: nx, glass: depth / 2 - recess + 0.01 },
    { axis: 'z', sign: -1, count: nx, glass: depth / 2 - recess + 0.01 },
    { axis: 'x', sign: 1, count: nz, glass: width / 2 - recess + 0.01 },
    { axis: 'x', sign: -1, count: nz, glass: width / 2 - recess + 0.01 },
  ]
  for (const { axis, sign, count, glass } of faces) {
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < count; i++) {
        if (rng.next() >= lit) continue
        const along = -(count - 1) * spacing / 2 + i * spacing
        const y = rowY + row * STOREY
        // Corners counter-clockwise seen from outside the face.
        const corners = axis === 'z'
          ? [[along - w * sign, y - h, glass * sign], [along + w * sign, y - h, glass * sign], [along + w * sign, y + h, glass * sign], [along - w * sign, y + h, glass * sign]]
          : [[glass * sign, y - h, along + w * sign], [glass * sign, y - h, along - w * sign], [glass * sign, y + h, along - w * sign], [glass * sign, y + h, along + w * sign]]
        panels.push(panel(corners, { material: light, doubleSided: false }))
      }
    }
  }
  return panels
}
