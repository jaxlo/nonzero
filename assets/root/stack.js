// The dead cooling stack at the heart of the Root (scenes/sump.blockout.js,
// zone C, root-stack): a cracked concrete shell 8 m across and 25 m tall,
// standing on the court floor, with a strangler fig grown up and through it
// (assets/root/fig.js, canopy.js, great-root.js).
//
//   { asset: 'root/stack', at: [0, -1, 0] }      the court floor is at y = -1
//
// The origin is the stack's axis on the court floor. Its shape, from the
// numbers in assets/root/_plan.js:
//   - 16 flat sides (assets/root/_shapes.js says why polygons), 8 m across up
//     to 13 m (the balcony, zone K, rings it at +7 here, +6 in the world, and
//     needs the wall where the blockout put it), then a ledge over a step in
//     to 7.5 m across;
//   - at the top the warning bands every industrial stack wears, white and
//     then red, 0.25 m proud. They are what reads from across the plaza;
//   - hollow from 1 m up, so the open top is a black mouth (soot) the fig's
//     trunk climbs out of. The rim is broken: two bites out of it;
//   - two cracks through the shell, where the fig's columns go in;
//   - on the south face, the face every player sees on spawning, a shrine
//     niche with candles, a lamp and a small pink neon halo; on the east
//     face a sealed steel service door; a pair of old pipes on the
//     north-east face;
//   - on the north face a ladder from the balcony (local 7) up to the pale
//     ledge (local 13), where a white bulkhead door, held open, leads into
//     the server room (design.md D29; ROOM and DOOR in _plan.js, the
//     furniture in root/server-room.js). The ladder is climbable: its
//     volume is in scenes/sump/C.js, `ladders`;
//   - painted stencil numerals, stains at the foot, rust streaks under the
//     bands, red aircraft lamps under the rim, and a teal neon line under the
//     ledge with a few dead segments, the Root's mark at night (all thin
//     geometry).
//
// It collides as the drawn shaft without its detail: 16-sided prisms for the
// lower wall, the ledge, the upper shaft and the bands, solid except for the
// room and its door. The ledge and the door are where a climber steps off
// the ladder, so they collide where they are drawn; that takes the 0.25 m
// grid (a 0.5 m grid would merge the ledge's 0.25 m lip into the wall).
// Everything else of the hollow is solid to a player: nobody can reach it.

import { box, halfSpace, intersect, rotateX, rotateY, rotateZ, subtract, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, panel, transformMesh, tube } from '../../src/bake/thin.js'
import { outside, prism } from './_shapes.js'
import { CRACKS, DOOR, ROOM, STACK, stackRadius } from './_plan.js'

const DEG = Math.PI / 180
const { sides: SIDES, top: TOP } = STACK
const WALL = 'concrete.warm'
const LADDER_OUT = 0.35 // the rails' distance from the lower face: 0.1 m clear of the ledge's lip

/** The door's outline in its own plane, centred: 8 corners of a chamfered rectangle, grown by `grow`. */
function doorOutline(grow = 0) {
  const w = DOOR.width / 2 + grow
  const h = DOOR.height / 2 + grow
  const c = DOOR.chamfer
  return [[w - c, -h], [w, -h + c], [w, h - c], [w - c, h], [-w + c, h], [-w, h - c], [-w, -h + c], [-w + c, -h]]
}

/** What the door cuts out of the north wall: its outline, through the upper wall into the room. */
function doorway() {
  const { width, height, chamfer } = DOOR
  const corner = width / 2 + height / 2 - chamfer // x + y on a chamfer's line
  return translate([0, ROOM.floor + height / 2, (ROOM.inner + STACK.upperRadius) / 2], intersect(
    box([width, height, 1.6], WALL),
    ...[[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([sx, sy]) => halfSpace([sx, sy, 0], corner, WALL)),
  ))
}

export default {
  cellSize: 0.25,
  collisionCellSize: 0.25,

  build(params, rng) {
    // The shaft, in two straight sections with a ledge over the step, and
    // the bands at the top.
    const shaft = union(
      prism(SIDES, 4.25, STACK.step - 0.5, STACK.step, 'concrete.pale'),
      prism(SIDES, STACK.radius, -0.5, STACK.step, WALL, 'concrete'),
      prism(SIDES, STACK.upperRadius, STACK.step, TOP, WALL, 'concrete'),
      prism(SIDES, 4, 22, TOP, 'paint.red', 'concrete'),
      prism(SIDES, 4, STACK.bandFrom, 22, 'paint.white', 'concrete'),
    )
    // Hollow: keep only what is outside the core or below 1 m; the core's
    // faces are soot.
    const shell = intersect(
      shaft,
      union(outside(SIDES, ROOM.inner, 'concrete.black'), halfSpace([0, 1, 0], 1, 'concrete.black')),
    )

    // Two bites out of the rim, each a box turned about one axis.
    const bites = [
      translate([3.25, TOP + 0.75, 0.5], rotateZ(40 * DEG, box([3, 3, 4], WALL))),
      translate([-1.5, TOP + 1.25, 3.25], rotateX(-35 * DEG, box([3.5, 3, 2.5], WALL))),
    ]
    // The cracks: jagged slots through the wall, three offset boxes each.
    const cracks = CRACKS.map((bearing) =>
      rotateY(bearing, union(
        translate([0, 4.5, 4], box([0.75, 4, 3], WALL)),
        translate([0.25, 8.25, 4], box([0.5, 4, 3], WALL)),
        translate([-0.25, 11.75, 4], box([0.5, 3.5, 3], WALL)),
      )))
    // The shrine niche on the south face (-Z) and the door recess on the east (-X).
    const niche = translate([0, 1.5, -4], box([1.5, 2.5, 1.5], WALL))
    const recess = translate([-4, 1.25, 0], box([1, 2.75, 1.75], WALL))
    const cut = subtract(shell, ...bites, ...cracks, niche, recess, doorway())

    // The sealed door: a steel plate set 0.25 m back in its recess, and a
    // concrete sill for the niche's candles.
    const door = translate([-3.5, 1.25, 0], box([0.5, 2.75, 1.75], 'metal.blue'))
    const sill = translate([0, 0.375, -3.5], box([1.5, 0.75, 0.5], 'stone'))
    const tree = union(door, sill, cut)

    const thin = []
    const onFace = (bearing, y, dx, out = 0.03) => {
      // A point on the face at `bearing` (a face centre), height y, dx along
      // the face to the right as seen from outside, `out` off the surface.
      // Facing the face, a viewer looks along -n; their right is (c, 0, -s).
      const r = stackRadius(y) + out
      const s = Math.sin(bearing)
      const c = Math.cos(bearing)
      return [r * s + dx * c, y, r * c - dx * s]
    }
    const decal = (bearing, y0, y1, x0, x1, material, out) =>
      panel([onFace(bearing, y0, x0, out), onFace(bearing, y0, x1, out), onFace(bearing, y1, x1, out), onFace(bearing, y1, x0, out)], { material, doubleSided: false })
    const faceWidth = 2 * STACK.radius * Math.tan(Math.PI / SIDES)

    // Stains at the foot of every face, rust streaks under the bands.
    for (let i = 0; i < SIDES; i++) {
      const bearing = (i * 2 * Math.PI) / SIDES
      const w = faceWidth / 2 - 0.02
      thin.push(decal(bearing, 0.25, rng.range(1.25, 2.25), -w, w, rng.pick(['concrete.stained', 'moss.wet', 'concrete.stained'])))
      if (rng.next() < 0.6) {
        const x = rng.range(-0.8, 0.8)
        const w2 = rng.range(0.15, 0.35)
        thin.push(decal(bearing, rng.range(13.5, 16), STACK.bandFrom, x - w2, x + w2, rng.pick(['rust.streak', 'rust.light', 'concrete.stained'])))
      }
      // Moss along the top of the ledge.
      for (const y of [STACK.step]) {
        if (rng.next() < 0.5) continue
        const r0 = STACK.upperRadius
        const r1 = 4.25
        const a0 = bearing - Math.PI / SIDES
        const a1 = bearing + Math.PI / SIDES
        const c = (r, a) => [r / Math.cos(Math.PI / SIDES) * Math.sin(a), y + 0.01, r / Math.cos(Math.PI / SIDES) * Math.cos(a)]
        thin.push(panel([c(r0, a0), c(r1, a0), c(r1, a1), c(r0, a1)], { material: 'moss.bright', doubleSided: false }))
      }
    }

    // Stencilled numerals "07" on the south face, between the ledges.
    const SOUTH = Math.PI
    const segments = { 0: 'abcdef', 7: 'abc' }
    const digit = (n, x0) => {
      const w = 0.9
      const h = 2.2
      const t = 0.22
      const y0 = 13.4
      const segs = {
        a: [x0, x0 + w, y0 + h - t, y0 + h], b: [x0 + w - t, x0 + w, y0 + h / 2, y0 + h], c: [x0 + w - t, x0 + w, y0, y0 + h / 2],
        d: [x0, x0 + w, y0, y0 + t], e: [x0, x0 + t, y0, y0 + h / 2], f: [x0, x0 + t, y0 + h / 2, y0 + h], g: [x0, x0 + w, y0 + h / 2 - t / 2, y0 + h / 2 + t / 2],
      }
      for (const s of segments[n]) {
        const [a, b, c, d] = segs[s]
        thin.push(decal(SOUTH, c, d, a, b, 'paint.white'))
      }
    }
    digit(0, -1.05)
    digit(7, 0.15)

    // The shrine: a tiled back, candles on the sill, a lamp, a neon halo.
    thin.push(panel([[0.75, 0.75, -3.27], [-0.75, 0.75, -3.27], [-0.75, 2.75, -3.27], [0.75, 2.75, -3.27]], { material: 'tile.green', doubleSided: false }))
    for (let i = 0; i < 5; i++) {
      const x = -0.55 + i * 0.275
      const h = rng.range(0.12, 0.3)
      thin.push(panel([[x - 0.04, 0.75, -3.4], [x + 0.04, 0.75, -3.4], [x + 0.04, 0.75 + h, -3.4], [x - 0.04, 0.75 + h, -3.4]], { material: 'candle', thickness: 0.08 }))
    }
    thin.push(panel([[-0.2, 2.4, -3.4], [0.2, 2.4, -3.4], [0.2, 2.6, -3.4], [-0.2, 2.6, -3.4]], { material: 'lamp.warm', thickness: 0.2 }))
    const halo = []
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI
      halo.push([1.05 * Math.cos(a), 2.75 + 0.75 * Math.sin(a), -4.08])
    }
    thin.push(tube(halo, 0.04, { material: 'neon.pink', sides: 4 }))
    thin.push(tube([[-1.05, 2.75, -4.08], [-1.05, 0.25, -4.08]], 0.04, { material: 'neon.pink', sides: 4 }))
    thin.push(tube([[1.05, 2.75, -4.08], [1.05, 0.25, -4.08]], 0.04, { material: 'neon.pink', sides: 4 }))

    // Hazard stripes across the sealed door.
    for (let i = 0; i < 4; i++) {
      const z0 = -0.875 + i * 0.4375
      const y = 2.25
      thin.push(panel([[-3.76, y, z0], [-3.76, y, z0 + 0.22], [-3.76, y + 0.3, z0 + 0.22 + 0.2], [-3.76, y + 0.3, z0 + 0.2]], { material: i % 2 ? 'hazard.black' : 'hazard.yellow', doubleSided: true }))
    }

    // A ladder up the north face, from the balcony's deck (7) to the ledge
    // (13). Its rails flare out to either side of the door and run on a
    // metre past the ledge as handholds, then bend into the wall; rungs every
    // 0.35 m from 0.3 m above the deck to just under the ledge.
    const north = (x, y, r) => [x, y, r] // the north face is the plane z = r
    const R = STACK.radius + LADDER_OUT
    for (const side of [-1, 1]) {
      thin.push(tube([
        north(0.3 * side, 7, R), north(0.3 * side, 12.6, R), north(0.85 * side, 13.2, R),
        north(0.85 * side, 14.2, R), north(0.85 * side, 14.2, STACK.upperRadius - 0.05),
      ], 0.035, { material: 'metal.dark', sides: 4 }))
    }
    for (let y = 7.3; y < STACK.step; y += 0.35) thin.push(tube([north(-0.3, y, R), north(0.3, y, R)], 0.02, { material: 'metal', sides: 4, closedEnds: false }))
    for (const y of [10, 11.5]) {
      // Hoops of the safety cage, from 3 m above the balcony's deck so no
      // player's head meets them.
      const hoop = []
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * Math.PI
        hoop.push(north(-0.45 * Math.cos(a), y, R + 0.7 * Math.sin(a)))
      }
      thin.push(tube(hoop, 0.025, { material: 'metal.dark', sides: 4, closedEnds: false }))
    }

    // The door: a white frame round the opening, on the upper wall's north
    // face, and the leaf held open, swung out 110 degrees on its hinge on
    // the east side, with a rim and four dogs (the clamps of a ship's door).
    const doorY = ROOM.floor + DOOR.height / 2
    const frame = doorOutline(0.06).map(([x, y]) => [x, doorY + y, STACK.upperRadius + 0.04])
    thin.push(tube([...frame, frame[0]], 0.07, { material: 'paint.white', sides: 4, closedEnds: false }))
    const leaf = []
    const W = DOOR.width
    const H = DOOR.height
    const c = DOOR.chamfer
    // In the leaf's own frame: x from the hinge (0) to W, y up, z out of its face.
    leaf.push(panel([[0, c, 0], [W, c, 0], [W, H - c, 0], [0, H - c, 0]], { material: 'paint.white', thickness: 0.08 }))
    leaf.push(panel([[c, 0, 0], [W - c, 0, 0], [W - c, H, 0], [c, H, 0]], { material: 'paint.white', thickness: 0.07 }))
    const rim = doorOutline(-0.08).map(([x, y]) => [x + W / 2, y + H / 2, 0.05])
    leaf.push(tube([...rim, rim[0]], 0.035, { material: 'paint.cream', sides: 4, closedEnds: false }))
    for (const [x, y] of [[0.12, 0.5], [0.12, H - 0.5], [W - 0.12, 0.5], [W - 0.12, H - 0.5]]) {
      leaf.push(tube([[x, y, -0.1], [x, y, 0.1]], 0.04, { material: 'metal.dark', sides: 4 }))
    }
    thin.push(transformMesh(mergeMeshes(leaf), { translate: [-(DOOR.width / 2 + 0.07), ROOM.floor + 0.02, STACK.upperRadius + 0.06], yaw: -110 * DEG }))

    // Two old pipes up the north-east face, bent in at the top.
    const NE = -45 * DEG
    for (const [dx, material, radius] of [[-0.35, 'rust', 0.12], [0.2, 'copper.patina', 0.09]]) {
      thin.push(tube([onFace(NE, -0.5, dx, 0.25), onFace(NE, 11.5, dx, 0.25), onFace(NE, 12.25, dx, -0.2)], radius, { material, sides: 6 }))
      for (let y = 1.5; y < 11.5; y += 2.5) thin.push(tube([onFace(NE, y, dx, 0.02), onFace(NE, y, dx, 0.25 + radius)], 0.04, { material: 'metal.dark', sides: 4 }))
    }

    // Red aircraft lamps on the red band's face, just under the rim: on top
    // of the rim and a quarter of a metre wide they could not be seen from
    // the plaza at all.
    for (const bearing of [135 * DEG, -135 * DEG, -45 * DEG, 20 * DEG, 165 * DEG, -100 * DEG]) {
      const p = [4.2 * Math.sin(bearing), TOP - 0.9, 4.2 * Math.cos(bearing)]
      const lamp = panel([[-0.25, 0, 0], [0.25, 0, 0], [0.25, 0.4, 0], [-0.25, 0.4, 0]], { material: 'led.red', thickness: 0.4 })
      thin.push(transformMesh(lamp, { translate: p, yaw: bearing }))
    }

    // A teal neon line under the ledge, round the stack with a few dead
    // segments: the one ring of light that marks the Root at night.
    for (let i = 0; i < SIDES; i++) {
      if (rng.next() < 0.25) continue
      const corner = (k) => {
        const a = ((k - 0.5) * 2 * Math.PI) / SIDES
        const r = (STACK.radius + 0.08) / Math.cos(Math.PI / SIDES)
        return [r * Math.sin(a), STACK.step - 0.62, r * Math.cos(a)]
      }
      thin.push(tube([corner(i), corner(i + 1)], 0.07, { material: 'neon.teal', sides: 4 }))
    }

    const collisionTree = subtract(
      union(
        prism(SIDES, STACK.radius, -0.5, STACK.step - 0.5, WALL),
        prism(SIDES, 4.25, STACK.step - 0.5, STACK.step, WALL),
        prism(SIDES, STACK.upperRadius, STACK.step, STACK.bandFrom, WALL),
        prism(SIDES, 4, STACK.bandFrom, TOP, WALL),
      ),
      prism(SIDES, ROOM.inner, ROOM.floor, ROOM.ceiling, WALL),
      doorway(),
    )
    return { tree, thin: mergeMeshes(thin), collisionTree }
  },
}
