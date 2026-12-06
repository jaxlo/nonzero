// Facade dressing for the Sump's housing (zones B1 and B2), shared by the
// building assets of this group. Not an asset itself: the leading '_' tells
// the bake to skip it.
//
// WHY THIN GEOMETRY. A building here is a kit shell (assets/kit/shell.js), a
// solid block that the mesher samples on a 0.25 m grid. Everything hung on
// it (balconies, railings, washing, pipes, vines, a fire escape) is thinner
// than two cells, so the grid would lose it, and it is numerous, so meshing
// it would cost seconds. src/bake/thin.js writes such parts as triangles
// directly: a box is 12 triangles and costs no bake time. None of it
// collides: the building collides as one plain box (the shell's
// collisionTree), and everything here is out of reach anyway.
//
// WALL COORDINATES. Every function below builds in the frame of ONE wall:
// the wall is the plane z = 0, the outside is +Z, x runs along the wall and
// y is height above the ground. `onFace` then moves a part onto one face of
// a building of width W (along X) and depth D (along Z), whose origin is
// the middle of its footprint:
//
//   'front' +Z face    'back' -Z face    'right' +X face    'left' -X face
//
// For the front, wall x is building x; for the others it is whatever the
// turn makes it (onFace documents which). Sizes are in metres; parts are
// axis-aligned in wall coordinates, as the authoring guide asks.
//
// Every function that varies takes the asset's seeded `rng` and draws from it
// in a fixed order, so the same seed gives the same building (design.md D8).

import { mergeMeshes, panel, railing, transformMesh, tube, cablePath } from '../../src/bake/thin.js'
import { box, translate } from '../../src/bake/sdf.js'
import { along, leaf, stem, stemPath, weighted } from '../foliage/_plant.js'

// A closed box from thin geometry: centre and full size, in wall
// coordinates. panel() extrudes a quad in the XY plane by `thickness` along
// Z, which is exactly an axis-aligned box.
export function tbox([cx, cy, cz], [sx, sy, sz], material) {
  const x0 = cx - sx / 2
  const x1 = cx + sx / 2
  const y0 = cy - sy / 2
  const y1 = cy + sy / 2
  return panel([[x0, y0, cz], [x1, y0, cz], [x1, y1, cz], [x0, y1, cz]], { material, thickness: sz })
}

// A flat, one-sided quad on the wall, facing out (+Z), `out` metres proud.
export function flat(x0, y0, x1, y1, out, material) {
  return panel([[x0, y0, out], [x1, y0, out], [x1, y1, out], [x0, y1, out]], { material, doubleSided: false })
}

// Move parts built in wall coordinates onto one face of a W x D building.
// Wall x maps to: front +X, back -X, right -Z, left +Z.
export function onFace(face, W, D, meshes) {
  const mesh = mergeMeshes([meshes].flat())
  const at = {
    front: { yaw: 0, translate: [0, 0, D / 2] },
    back: { yaw: Math.PI, translate: [0, 0, -D / 2] },
    right: { yaw: Math.PI / 2, translate: [W / 2, 0, 0] },
    left: { yaw: -Math.PI / 2, translate: [-W / 2, 0, 0] },
  }[face]
  if (!at) throw new Error(`blocks: no face '${face}'; use front, back, right or left`)
  return transformMesh(mesh, at)
}

// Where the kit shell puts its grid windows along a face of `length`
// metres: the centres, the same arithmetic as assets/kit/shell.js.
export function windowColumns(length, spacing) {
  const n = Math.max(0, Math.floor((length - 2 * 0.75) / spacing))
  return Array.from({ length: n }, (_, i) => -(n - 1) * spacing / 2 + i * spacing)
}

const PLANTS = ['leaf', 'leaf.lime', 'fern', 'leaf.teal', 'leaf.sun', 'flower.pink', 'flower.red', 'flower.yellow']
const CLOTH = ['paint.white', 'canvas', 'awning.red', 'awning.blue', 'awning.yellow', 'tarp.blue', 'flower.pink', 'awning.teal', 'plastic.white']
const TUBS = ['plastic.blue', 'plastic.red', 'plastic.white', 'plastic.green', 'plastic.yellow']

// A balcony on the wall, centred at wall x, its floor at height y: a slab
// `depth` deep, a front that is either open railing or a solid screen, and
// seeded clutter (pots with plants, an AC unit, a washing rack, tubs, a tarp
// shade). `depth` 0.5 gives a shallow "French" balcony with no clutter but
// pots.
export function balcony(x, y, rng, { width = 2.5, depth = 1, slab = 'concrete.light', screens = ['plaster.white', 'metal.blue', 'paint.cream', 'plaster.teal'], rail = 'metal.dark' } = {}) {
  const w = width / 2
  const parts = [tbox([x, y - 0.125, depth / 2], [width, 0.25, depth], slab)]
  if (depth >= 1 && rng.next() < 0.5) {
    // A stain run down the wall from the slab's drain: in the middle of a
    // wide balcony, near the end of a narrow one, which is where the wall
    // between two windows is.
    const sx = width >= 4 ? x : x + w - 0.3
    parts.push(flat(sx - 0.1, y - rng.range(1.5, 3.5), sx + 0.1, y - 0.25, 0.01, rng.pick(['rust.streak', 'concrete.stained', 'algae'])))
  }
  if (depth >= 1 && rng.next() < 0.45) {
    // A solid screen: the front and both ends, 1 m tall, with a rail on top.
    const screen = rng.pick(screens)
    parts.push(tbox([x, y + 0.5, depth - 0.05], [width, 1, 0.1], screen))
    parts.push(tbox([x - w + 0.05, y + 0.5, depth / 2], [0.1, 1, depth - 0.1], screen))
    parts.push(tbox([x + w - 0.05, y + 0.5, depth / 2], [0.1, 1, depth - 0.1], screen))
    parts.push(tbox([x, y + 1.05, depth - 0.05], [width + 0.1, 0.1, 0.15], rail))
  } else {
    parts.push(railing([[x - w + 0.05, y, 0], [x - w + 0.05, y, depth - 0.05], [x + w - 0.05, y, depth - 0.05], [x + w - 0.05, y, 0]], { material: rail, height: 1.05, spacing: 2.5, rails: 2, sides: 3 }))
  }
  // Clutter, standing on the slab, each piece kept inside the railing.
  let free = x - w + 0.35
  const end = x + w - 0.35
  const depthIn = Math.min(depth, 1) - 0.35
  while (free < end - 0.3) {
    const r = rng.next()
    if (r < 0.3) {
      // A pot and the plant spilling out of it, taller than the railing.
      const h = rng.range(0.6, 1.6)
      parts.push(tbox([free + 0.2, y + 0.2, depthIn * 0.6], [0.4, 0.4, 0.4], rng.pick(['soil.red', 'plastic.green', 'stone'])))
      parts.push(tbox([free + 0.2, y + 0.4 + h / 2, depthIn * 0.6], [rng.range(0.5, 0.9), h, 0.6], rng.pick(PLANTS)))
      free += 0.7
    } else if (r < 0.45 && depth >= 1) {
      parts.push(tbox([free + 0.4, y + 0.3, 0.3], [0.8, 0.6, 0.45], rng.pick(['plastic.white', 'metal.light', 'metal.galvanised'])))
      parts.push(tbox([free + 0.4, y + 0.3, 0.535], [0.5, 0.45, 0.02], 'metal.dark'))
      free += 1
    } else if (r < 0.65 && depth >= 1) {
      // A washing rack: two uprights and three lines of cloth.
      const span = Math.min(1.4, end - free)
      parts.push(tbox([free + 0.025, y + 0.75, 0.6], [0.05, 1.5, 0.05], 'metal'))
      parts.push(tbox([free + span - 0.025, y + 0.75, 0.6], [0.05, 1.5, 0.05], 'metal'))
      parts.push(tbox([free + span / 2, y + 1.5, 0.6], [span, 0.04, 0.04], 'metal'))
      let c = free + 0.1
      while (c < free + span - 0.35) {
        const cw = rng.range(0.25, 0.5)
        const ch = rng.range(0.4, 0.9)
        parts.push(tbox([c + cw / 2, y + 1.5 - ch / 2, 0.6], [cw, ch, 0.03], rng.pick(CLOTH)))
        c += cw + 0.05
      }
      free += span + 0.1
    } else if (r < 0.8) {
      parts.push(tbox([free + 0.25, y + 0.3, depthIn * 0.5], [0.5, 0.6, 0.5], rng.pick(TUBS)))
      free += 0.6
    } else {
      free += 0.5
    }
  }
  // Now and then a tarp or a sheet roof over the balcony, sloping out.
  if (depth >= 1 && rng.next() < 0.3) {
    const top = y + 2.6
    parts.push(panel([[x - w, top, 0], [x + w, top, 0], [x + w, top - 0.35, depth + 0.2], [x - w, top - 0.35, depth + 0.2]], { material: rng.pick(['tarp.blue', 'tarp.green', 'metal.galvanised', 'awning.orange', 'rust']), thickness: 0.04 }))
  }
  return mergeMeshes(parts)
}

// An enclosed balcony: a box hung on the wall, glazed on its front, the
// "stacked" add-on room of informal housing. Its floor at y.
export function pod(x, y, rng, { width = 2.5, height = 2.75, depth = 1, walls = ['plaster.white', 'plaster.teal', 'metal.blue', 'plaster.cream', 'paint.cream'], lit = 0.4, light = 'window.warm' } = {}) {
  const wall = rng.pick(walls)
  const glass = rng.next() < lit ? light : 'window.dark'
  return mergeMeshes([
    tbox([x, y + height / 2, depth / 2], [width, height, depth], wall),
    flat(x - width / 2 + 0.25, y + 0.9, x + width / 2 - 0.25, y + height - 0.4, depth + 0.01, glass),
    tbox([x, y - 0.1, depth / 2 + 0.05], [width + 0.2, 0.2, depth + 0.1], 'concrete.dark'),
  ])
}

// A washing line hung between two points (in any frame), with seeded
// cloth pegged along it: sheets, shirts, towels.
export function laundry(from, to, rng, { sag = 0.4 } = {}) {
  const path = cablePath(from, to, sag, 8)
  const parts = [tube(path, 0.015, { material: 'rubber', sides: 4 })]
  const dx = to[0] - from[0]
  const dz = to[2] - from[2]
  const length = Math.hypot(dx, dz)
  const ux = dx / length
  const uz = dz / length
  let s = rng.range(0.3, 0.8)
  while (s < length - 0.6) {
    const cw = rng.range(0.3, 0.9)
    const ch = rng.range(0.5, 1.2)
    const t0 = s / length
    const t1 = (s + cw) / length
    // The line's height at each end of the cloth (the same parabola as cablePath).
    const yAt = (t) => from[1] + (to[1] - from[1]) * t - 4 * sag * t * (1 - t)
    const a = [from[0] + ux * s, yAt(t0), from[2] + uz * s]
    const b = [from[0] + ux * (s + cw), yAt(t1), from[2] + uz * (s + cw)]
    parts.push(panel([[a[0], a[1] - ch, a[2]], [b[0], b[1] - ch, b[2]], b, a], { material: rng.pick(CLOTH), thickness: 0.03 }))
    s += cw + rng.range(0.1, 0.6)
  }
  return mergeMeshes(parts)
}

// Vines climbing a wall from the ground: seeded woody stems from x0 to x1,
// up to `height` above `from`, each hung with small leaf quads (0.3 to 0.45
// m, two triangles each, from assets/foliage/_plant.js, as foliage/creeper
// is built). Lying close to the wall, at most `proud` metres out, and never
// past x0 or x1: when those are a wall's corners, a leaf past them would
// hang in the air beside the building (it did, 1 m into the terrace lane).
// They used to be stacks of leafy boxes 0.8 to 1.8 m wide, which at a
// player's height read as flat green slabs ("green Tetris"), not foliage.
const VINE_GREENS = [['vine', 4], ['vine.dark', 2], ['leaf', 3], ['leaf.dark', 2], ['leaf.lime', 1], ['moss', 1]]
const VINE_SPACING = 0.6 // metres between stems along the wall
export function vines(x0, x1, height, rng, { proud = 0.3, from = 0 } = {}) {
  const parts = []
  const zMax = Math.max(0.06, proud - 0.1)
  for (let x = x0 + VINE_SPACING / 2; x < x1 - 0.2; x += VINE_SPACING * rng.range(0.7, 1.3)) {
    const reach = height * rng.range(0.35, 1)
    const points = stemPath(rng, [x, from - 0.25, rng.range(0.04, zMax)], [0, 1, 0], reach + 0.25, { step: 0.7, wander: 0.12, zMin: 0.04, zMax })
      .map(([px, py, pz]) => [Math.min(x1 - 0.05, Math.max(x0 + 0.05, px)), py, pz])
    parts.push(stem(points, 0.03, 'bark.dark'))
    along(points, 0.24).forEach((p, k) => {
      const side = k % 2 ? 1 : -1
      const t = (p[1] - from) / Math.max(reach, 0.5)
      if (t < 0.1 && rng.next() < 0.6) return // a bare woody foot
      const lx = p[0] + side * rng.range(0.05, 0.15)
      if (lx - 0.2 < x0 || lx + 0.2 > x1) return // keep every leaf on the wall
      parts.push(leaf([lx, p[1], Math.min(proud, p[2] + 0.06)], {
        facing: [rng.range(-0.5, 0.5), rng.range(-0.1, 0.6), 1],
        up: [side * rng.range(0.3, 1), rng.range(-0.3, 0.6), 0],
        length: rng.range(0.32, 0.45),
        width: rng.range(0.24, 0.34),
        material: weighted(rng, VINE_GREENS),
      }))
    })
  }
  return mergeMeshes(parts)
}

// A vertical run of pipes on the wall from y0 to y1, at wall x, with
// brackets every 2 m.
export function riser(x, y0, y1, rng, { pipes = 2, materials = ['metal', 'rust', 'metal.galvanised', 'copper.patina', 'plastic.black'] } = {}) {
  const parts = []
  for (let i = 0; i < pipes; i++) {
    const r = rng.range(0.05, 0.12)
    parts.push(tube([[x + i * 0.3, y0, 0.2], [x + i * 0.3, y1, 0.2]], r, { material: rng.pick(materials), sides: 5 }))
  }
  for (let y = y0 + 0.5; y < y1; y += 3) parts.push(tbox([x + (pipes - 1) * 0.15, y, 0.12], [pipes * 0.3 + 0.1, 0.08, 0.24], 'metal.dark'))
  return mergeMeshes(parts)
}

// A fire escape: landings `width` wide and 1.25 m deep every storey from
// y0 up to y1, joined by flights that zig-zag along the wall, with railings
// and a drop ladder hanging from the lowest landing. Stairs that go
// nowhere: no door opens on them.
export function fireEscape(x, y0, y1, { width = 4, storey = 3.5, depth = 1.25, steel = 'metal.dark', rail = 'rust' } = {}) {
  const parts = []
  const w = width / 2
  for (let y = y0, i = 0; y <= y1 + 1e-6; y += storey, i++) {
    parts.push(tbox([x, y - 0.05, depth / 2], [width, 0.1, depth], steel))
    parts.push(railing([[x - w, y, 0], [x - w, y, depth], [x + w, y, depth], [x + w, y, 0]], { material: rail, height: 1.05, spacing: 1.5, rails: 2, radius: 0.025, sides: 3 }))
    if (y + storey <= y1 + 1e-6) {
      // A flight from this landing to the next, rising along the wall, its
      // direction alternating storey by storey. Each step is a small box.
      const dir = i % 2 === 0 ? 1 : -1
      const steps = 12
      const run = width - 0.5
      for (let s = 0; s < steps; s++) {
        const sx = x - dir * (run / 2) + dir * (s + 0.5) * run / steps
        parts.push(tbox([sx, y + (s + 1) * storey / steps - 0.03, depth * 0.7], [run / steps, 0.06, 0.6], steel))
      }
      parts.push(tube([[x - dir * run / 2, y + 1, depth * 0.7 + 0.32], [x + dir * run / 2, y + storey + 1, depth * 0.7 + 0.32]], 0.025, { material: rail, sides: 4 }))
    }
    // Brackets back to the wall under every landing.
    parts.push(tube([[x - w + 0.2, y - 0.8, 0], [x - w + 0.2, y - 0.1, depth - 0.1]], 0.03, { material: steel, sides: 4 }))
    parts.push(tube([[x + w - 0.2, y - 0.8, 0], [x + w - 0.2, y - 0.1, depth - 0.1]], 0.03, { material: steel, sides: 4 }))
  }
  // The drop ladder, pulled up: two stiles and rungs below the first landing.
  const lx = x + w - 0.6
  parts.push(tube([[lx - 0.2, y0 - 2.5, depth - 0.15], [lx - 0.2, y0 + 1, depth - 0.15]], 0.025, { material: steel, sides: 4 }))
  parts.push(tube([[lx + 0.2, y0 - 2.5, depth - 0.15], [lx + 0.2, y0 + 1, depth - 0.15]], 0.025, { material: steel, sides: 4 }))
  for (let y = y0 - 2.25; y < y0; y += 0.3) parts.push(tube([[lx - 0.2, y, depth - 0.15], [lx + 0.2, y, depth - 0.15]], 0.02, { material: steel, sides: 4 }))
  return mergeMeshes(parts)
}

// A grille-fronted AC unit hung on the wall at (x, y), on two brackets.
export function acUnit(x, y, rng) {
  const body = rng.pick(['plastic.white', 'metal.light', 'metal.galvanised', 'paint.cream'])
  return mergeMeshes([
    tbox([x, y, 0.25], [0.9, 0.6, 0.45], body),
    flat(x - 0.3, y - 0.22, x + 0.3, y + 0.22, 0.48, 'metal.dark'),
    tbox([x - 0.3, y - 0.35, 0.25], [0.05, 0.08, 0.5], 'metal.dark'),
    tbox([x + 0.3, y - 0.35, 0.25], [0.05, 0.08, 0.5], 'metal.dark'),
  ])
}

// A drawn rolling shutter in a shop opening: x0..x1, down to `bottom`
// from `top`, ribbed, at depth z (inside the opening's recess).
export function shutter(x0, x1, bottom, top, z, material) {
  const parts = [flat(x0, bottom, x1, top, z, material)]
  for (let y = bottom + 0.2; y < top; y += 0.25) parts.push(flat(x0, y, x1, y + 0.04, z + 0.01, 'metal.dark'))
  parts.push(tbox([(x0 + x1) / 2, top + 0.15, z + 0.1], [x1 - x0 + 0.1, 0.3, 0.2], 'metal.dark'))
  return mergeMeshes(parts)
}

// A mast with cross-arms and a dish: a roof antenna standing at (x, y, z)
// in BUILDING coordinates (it is not on a wall).
export function antenna([x, y, z], height, rng) {
  const parts = [tube([[x, y, z], [x, y + height, z]], 0.06, { material: 'metal.dark', sides: 4 })]
  for (let h = height * 0.5; h < height; h += rng.range(0.8, 1.6)) {
    const a = rng.range(0.5, 1.2)
    parts.push(tube([[x - a, y + h, z], [x + a, y + h, z]], 0.025, { material: 'metal', sides: 4 }))
  }
  parts.push(tbox([x, y + height + 0.1, z], [0.15, 0.2, 0.15], 'led.red'))
  // Guy wires to three points round the foot.
  for (const [gx, gz] of [[2, 0], [-1, 1.7], [-1, -1.7]]) parts.push(tube([[x, y + height * 0.7, z], [x + gx, y, z + gz]], 0.01, { material: 'metal', sides: 3 }))
  return mergeMeshes(parts)
}

// A satellite dish on a short post, facing +Z (turn the result for others).
export function dish([x, y, z], size = 1) {
  return mergeMeshes([
    tube([[x, y, z], [x, y + 0.8 * size, z]], 0.04, { material: 'metal.dark', sides: 4 }),
    panel([[x - 0.4 * size, y + 0.5 * size, z + 0.2], [x + 0.4 * size, y + 0.5 * size, z + 0.2], [x + 0.4 * size, y + 1.3 * size, z + 0.05], [x - 0.4 * size, y + 1.3 * size, z + 0.05]], { material: 'plastic.white', thickness: 0.04 }),
  ])
}

// A security grille over a window centred at (x, y), w by h: a frame and
// upright bars standing just off the wall.
export function grille(x, y, w, h, material = 'metal.dark') {
  const parts = []
  const bars = Math.max(2, Math.round(w / 0.25))
  // Flat strips facing out, two triangles each: a grille is only ever seen
  // from the street.
  for (let i = 0; i <= bars; i++) {
    const bx = x - w / 2 + (i * w) / bars
    parts.push(flat(bx - 0.025, y - h / 2, bx + 0.025, y + h / 2, 0.08, material))
  }
  for (const by of [y - h / 2, y + h / 2]) parts.push(flat(x - w / 2 - 0.05, by - 0.04, x + w / 2 + 0.05, by + 0.04, 0.09, material))
  return mergeMeshes(parts)
}

// A band of trim (a cornice, a floor ledge) along a whole face of `length`
// metres at height y, `proud` out from the wall.
export function band(length, y, { height = 0.3, proud = 0.25, material = 'concrete.stained' } = {}) {
  return tbox([0, y, proud / 2], [length + 2 * proud, height, proud], material)
}

// Blind the faces of a kit shell that nobody can see: a slab 1 m thick in
// the wall's own material, flush with the face, fills the window recesses
// there so the mesher merges the face into two triangles instead of spending
// a dozen on every window. SDF parts, for the asset's tree; the shell's lit
// panels on those faces end up inside the slab, unseen.
export function blind(W, D, height, faces, material) {
  const tall = height + 0.5
  const y = (height - 0.5) / 2
  const slab = {
    front: translate([0, y, D / 2 - 0.5], box([W, tall, 1], material)),
    back: translate([0, y, -D / 2 + 0.5], box([W, tall, 1], material)),
    right: translate([W / 2 - 0.5, y, 0], box([1, tall, D], material)),
    left: translate([-W / 2 + 0.5, y, 0], box([1, tall, D], material)),
  }
  return faces.map((face) => slab[face])
}
