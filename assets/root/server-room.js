// The makeshift server room inside the dead stack (design.md D29): somebody
// climbed the ladder, cut a door at the ledge, laid a floor across the
// hollow shaft and filled it with salvaged racks. The fig came in after them
// through the cracks.
//
//   { asset: 'root/server-room', at: [0, -1, 0] }   like every asset of the Root
//
// The origin is the stack's axis on the court floor; every number it fits
// to is in assets/root/_plan.js (ROOM, DOOR). root/stack.js cuts the room
// and its door out of the shaft, and its collision is hollow there, so the
// stack is what a player stands on and bumps into at the room's floor,
// walls and ceiling. This asset adds:
//   - the drawn floor (dark, oiled boards: wood.dark, not plywood, because
//     the world has no shadows and an upward face under a ceiling is lit
//     like open ground, so a pale floor was the brightest thing seen
//     through the door, day and night) at the door's sill, and the ceiling
//     slab half a metre under the white band, black on top like the rest of
//     the mouth, so the stack looks from above as it did;
//   - five racks against the walls, each turned to face the axis, their
//     fronts lit with rows of status LEDs; a desk of a plank on two crates
//     against the west wall, with two monitors glowing;
//   - a strip light hung from the ceiling, a cable tray round the wall with
//     cables dropping to the racks and a fat feed in over the door, and the
//     fig's roots creeping in through the two cracks and down from the
//     ceiling.
// The racks are against the walls and the middle is left open, so the camera
// (pulled in to about 2 m inside a room 5.5 m across) has somewhere to be.
//
// Racks, desk and props are thin geometry (src/bake/thin.js): boxes and
// sheets drawn directly, a dozen triangles each, where the mesher would
// spend hundreds on LEDs. The racks and the desk collide as boxes turned
// about +Y (exact on any grid); the cables, the light and the roots collide
// with nothing.

import { prism } from './_shapes.js'
import { box, rotateY, subtract, translate, union } from '../../src/bake/sdf.js'
import { cablePath, mergeMeshes, panel, transformMesh, tube } from '../../src/bake/thin.js'
import { thinBox } from '../alley/_parts.js'
import { CRACKS, DOOR, ROOM, STACK } from './_plan.js'

const DEG = Math.PI / 180
const F = ROOM.floor
const C = ROOM.ceiling

// The racks: [bearing, height]. Bearings are multiples of 22.5 degrees, the
// middle of a wall of the 16-gon, so a rack's back sits flat 5 cm off it.
// Two on the east wall, three on the south wall facing the door; the north
// (the door) and the west (the desk) are left to them.
const RACKS = [[-67.5 * DEG, 2], [-112.5 * DEG, 1.75], [157.5 * DEG, 2.25], [180 * DEG, 2], [-157.5 * DEG, 2.25]]
const RACK = { width: 0.6, depth: 0.8, back: ROOM.inner - 0.05 }
const DESK = { bearing: 90 * DEG, width: 1.4, depth: 0.7, top: 0.75, back: ROOM.inner - 0.1 }

/** A sheet facing -Z (toward the axis, in a rack's or the desk's frame), seen from the front only. */
const face = (x0, x1, y0, y1, z, material) => panel([[x1, y0, z], [x0, y0, z], [x0, y1, z], [x1, y1, z]], { material, doubleSided: false })

/** A point at `bearing`, distance d from the axis, height y. */
const at = (bearing, d, y) => [d * Math.sin(bearing), y, d * Math.cos(bearing)]

/**
 * One rack in its own frame (the wall at +Z, the front facing the axis):
 * a black cabinet, a stack of grey server faces, and three LEDs on each.
 */
function rack(height, rng) {
  const front = RACK.back - RACK.depth
  const parts = [thinBox([-RACK.width / 2, F, front], [RACK.width / 2, F + height, RACK.back], 'metal.black')]
  const z = front - 0.01
  for (let y = F + 0.2; y + 0.25 < F + height; y += 0.3) {
    parts.push(face(-0.26, 0.26, y, y + 0.22, z, rng.pick(['metal.dark', 'paint.grey', 'metal.dark'])))
    for (let i = 0; i < 3; i++) {
      if (rng.next() < 0.15) continue // a dead light
      const x = 0.12 + i * 0.05
      const led = rng.pick(['led.green', 'led.green', 'led.green', 'led.red', 'neon.amber', 'neon.blue'])
      parts.push(face(x, x + 0.03, y + 0.09, y + 0.13, z - 0.01, led))
    }
  }
  return mergeMeshes(parts)
}

/** The desk in its own frame (the wall at +Z): a plank on two crates, two monitors, a keyboard. */
function desk() {
  const { width: w, depth, top, back } = DESK
  const front = back - depth
  const parts = [
    thinBox([-w / 2, F + top - 0.05, front], [w / 2, F + top, back], 'plywood'),
    thinBox([-w / 2 + 0.05, F, front + 0.1], [-w / 2 + 0.45, F + top - 0.05, back - 0.05], 'plastic.blue'),
    thinBox([w / 2 - 0.45, F, front + 0.1], [w / 2 - 0.05, F + top - 0.05, back - 0.05], 'plastic.red'),
    thinBox([-0.3, F + top, front + 0.15], [0.3, F + top + 0.03, front + 0.3], 'plastic.black'),
  ]
  // Two monitors on stands, screens toward the axis (-Z).
  for (const [x, screen] of [[-0.3, 'screen.blue'], [0.32, 'screen.green']]) {
    parts.push(thinBox([x - 0.03, F + top, back - 0.2], [x + 0.03, F + top + 0.15, back - 0.15], 'metal.black'))
    parts.push(thinBox([x - 0.28, F + top + 0.15, back - 0.25], [x + 0.28, F + top + 0.5, back - 0.2], 'plastic.black'))
    const z = back - 0.26
    parts.push(face(x - 0.25, x + 0.25, F + top + 0.18, F + top + 0.47, z, screen))
  }
  return mergeMeshes(parts)
}

/** A root: a tube through `points` ([bearing in degrees, distance, height]). */
function root(points, radius) {
  return tube(points.map(([b, d, y]) => at(b * DEG, d, y)), radius, { material: 'root', sides: 5 })
}

export default {
  cellSize: 0.25,
  collisionCellSize: 0.25,

  build(params, rng) {
    // The floor's slab reaches 5 cm into the wall so no crack shows at the
    // skirting, but not under the doorway, whose sill is the stack's own
    // concrete: two coplanar tops there would flicker.
    const door = translate([0, F, ROOM.inner + 0.5], box([DOOR.width + 0.1, 2, 1]))
    const floor = subtract(prism(STACK.sides, ROOM.inner + 0.05, F - 0.5, F, 'concrete.black', 'wood.dark'), door)
    const ceiling = prism(STACK.sides, ROOM.inner + 0.05, C, C + 0.5, 'concrete.black')

    const thin = []
    const solid = []
    for (const [bearing, height] of RACKS) {
      thin.push(transformMesh(rack(height, rng), { yaw: bearing }))
      solid.push(rotateY(bearing, translate([0, F + height / 2, RACK.back - RACK.depth / 2], box([RACK.width, height, RACK.depth]))))
    }
    thin.push(transformMesh(desk(), { yaw: DESK.bearing }))
    solid.push(rotateY(DESK.bearing, translate([0, F + DESK.top / 2, DESK.back - DESK.depth / 2], box([DESK.width, DESK.top, DESK.depth]))))
    // A stool: an upturned crate in front of the desk (drawn only, so the
    // camera is not caught on it).
    thin.push(transformMesh(thinBox([-0.2, F, 1.05], [0.2, F + 0.45, 1.45], 'plastic.yellow'), { yaw: DESK.bearing }))

    // The strip light, hung on two wires over the middle of the room.
    const lamp = F + 3.6
    thin.push(thinBox([-0.6, lamp, -0.06], [0.6, lamp + 0.06, 0.06], 'lamp.cool'))
    for (const x of [-0.5, 0.5]) thin.push(tube([[x, lamp + 0.06, 0], [x, C, 0]], 0.01, { material: 'metal.dark', sides: 3, closedEnds: false }))

    // The cable tray round the south and east walls, 0.4 m under the
    // ceiling, and a cable from it down to the top of each rack.
    const trayY = C - 0.4
    const tray = []
    for (let b = -45; b >= -225; b -= 22.5) tray.push(at(b * DEG, ROOM.inner - 0.15, trayY))
    thin.push(tube(tray, 0.08, { material: 'metal.galvanised', sides: 4 }))
    for (const [bearing, height] of RACKS) {
      const from = at(bearing, ROOM.inner - 0.15, trayY)
      const to = at(bearing, ROOM.inner - 0.4, F + height)
      thin.push(tube(cablePath(from, to, 0.05, 3), 0.04, { material: rng.pick(['rubber', 'plastic.black', 'paint.orange']), sides: 4 }))
    }
    // The feed: a fat bundle in over the door, along the ceiling to the
    // tray, and loose cables sagging from the tray across to the desk.
    const doorTop = F + DOOR.height
    thin.push(tube([[0.2, doorTop - 0.1, STACK.upperRadius + 0.3], [0.2, doorTop - 0.1, ROOM.inner - 0.1], [0.2, C - 0.15, ROOM.inner - 0.4], at(-45 * DEG, ROOM.inner - 0.15, C - 0.15), at(-45 * DEG, ROOM.inner - 0.15, trayY)], 0.07, { material: 'rubber', sides: 5 }))
    for (const [b, sag] of [[-225, 0.9], [-200, 1.3]]) {
      thin.push(tube(cablePath(at(b * DEG, ROOM.inner - 0.15, trayY), at(DESK.bearing + 0.2, ROOM.inner - 0.3, F + DESK.top + 0.5), sag, 8), 0.03, { material: 'rubber', sides: 4 }))
    }

    // The fig's roots: in through each crack's sill (the cracks reach half a
    // metre above the floor), along the floor and up the wall; and two down
    // from the ceiling, where the trunk stands on the slab, to the floor.
    for (const crack of CRACKS) {
      const b = crack / DEG
      thin.push(root([[b, 3.6, F + 0.2], [b + 2, ROOM.inner - 0.1, F + 0.15], [b + 12, 2.2, F + 0.1], [b + 25, 1.7, F + 0.08]], 0.16))
      thin.push(root([[b - 2, 3.6, F + 0.3], [b - 3, ROOM.inner - 0.15, F + 0.4], [b - 10, ROOM.inner - 0.15, F + 1.8], [b - 14, ROOM.inner - 0.2, F + 3.4]], 0.12))
    }
    thin.push(root([[135, 1.2, C + 0.2], [135, 1.6, C - 0.8], [140, 2.4, F + 2], [145, 2.55, F + 0.1], [160, 2.1, F + 0.08]], 0.14))
    thin.push(root([[30, 0.9, C + 0.2], [35, 1.5, C - 1.2], [45, 2.5, F + 2.5], [48, 2.6, F + 0.1]], 0.1))

    return { tree: union(floor, ceiling), thin: mergeMeshes(thin), collisionTree: union(...solid) }
  },
}
