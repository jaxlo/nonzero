// The measurements the Root's assets share. Not an asset (the "_" says so).
//
// The stack, the strangler fig that climbs it, its canopy and its great
// roots are separate assets (each bakes on the grid that suits it), but they
// must fit each other to the centimetre: the roots hug the stack's wall, the
// limbs end inside the canopy's pads, the great roots lie on the court's
// steps. So the numbers they share live here, once.
//
// Every asset of the Root is placed with its origin on the court's axis.
// Heights here are LOCAL to the court floor (world y = -1), because the
// stack, the fig and the canopy are placed at [0, -1, 0]; add -1 for world.
//
// Bearings are yaws: 0 faces +Z (north), 90 degrees faces +X (WEST, the
// market), -90 faces -X (east, the depot), 180 faces south (the overlook and
// the spawn view). See docs/authoring.md section 1.

const DEG = Math.PI / 180

// The stack: 16 flat sides, 8 m across (inradius 4) up to `step`, where a
// ledge hides a step in to 7.5 m across; 25 m above the court floor (world
// +24). The warning bands at the top stand 0.25 m proud of the upper shaft.
// (A smooth taper was tried first: tilted planes bake with spiky bevels
// where they meet a ledge, so the stack narrows in one step instead.)
export const STACK = {
  sides: 16,
  radius: 4,
  top: 25,
  step: 13,
  upperRadius: 3.75,
  bandFrom: 19, // the warning bands: white 19..22, red 22..25
}

/** The stack's outer inradius at local height y. */
export function stackRadius(y) {
  return y < STACK.step ? STACK.radius : STACK.upperRadius
}

// The balcony (zone K's, root-balcony) rings the stack at world +6 (local 7),
// 8 m across inside. Nothing of the fig may stand more than half a metre off
// the wall between its deck and two metres above a player's head on it.
export const BALCONY = { from: 6, to: 10.5, reach: 0.5 }

// The crown starts 12 m up (world), 6 m above the balcony: local 13.
export const CROWN_FROM = 13

// The server room in the stack's hollow (design.md D29; root/stack.js cuts
// it and its door, root/server-room.js furnishes it). Its floor is the top
// of the pale ledge (local 13, world +12), so the door's sill is flush with
// the ledge a climber steps onto from the ladder; its ceiling stops half a
// metre under the white band (local 19), so the slab above the room is
// hidden inside the stack and the top looks as it did. The hollow is a
// 16-gon of inradius `inner` (5.5 m across).
export const ROOM = { floor: STACK.step, ceiling: STACK.bandFrom - 0.5, inner: 2.75 }

// The door on the north face (+Z) at the top of the ladder: 1.3 m wide (a
// capsule is 1 m wide, and the upper face is 1.49 m), 2.4 m tall (a player
// is 2 m), its corners cut 0.3 m on the diagonal so it reads as a ship's
// bulkhead door. A chamfer is a plane turned about one axis, which the
// mesher bakes exactly; a round corner on a 0.25 m grid would come out as
// steps.
export const DOOR = { width: 1.3, height: 2.4, chamfer: 0.3 }

// The fig's root columns, by bearing (degrees). Chosen to keep clear of the
// north axis (root-foot, the footbridge), the shrine on the south face, the
// sealed door on the east face, and every spawn on the ring at radius 8.
export const COLUMNS = [40, 80, 120, 152, -152, -118, -62, -36].map((b) => b * DEG)

// Bearings of the two cracks through the shell; columns run into them.
export const CRACKS = [80 * DEG, -118 * DEG]

// The canopy: flat, layered pads of leaves, each fed by the column of the
// same index (a limb from the column's top to the pad's centre). x, z are
// the pad's centre, y its underside (local), r its spread, h its thickness.
// The south face of the stack is left clear for the spawn view. The top
// crown leans north of the stack's mouth on the trunk, 3 m above the rim:
// centred over the mouth it capped the stack like a hat and hid the broken
// rim from every low view; off-axis, the rim and the black mouth show from
// the court and the south half of the plaza.
export const PADS = [
  { x: 7.5, y: 14, z: 6.5, r: 5.5, h: 2.25, column: 0 },
  { x: 8.5, y: 18.5, z: -1, r: 4.5, h: 2, column: 1 },
  { x: 7, y: 15.5, z: -7.5, r: 4.5, h: 2, column: 2 },
  { x: -7, y: 21, z: -7, r: 5, h: 2, column: 4 },
  { x: -8.5, y: 15, z: -1.5, r: 5, h: 2.25, column: 5 },
  { x: -7, y: 18, z: 7, r: 5, h: 2.25, column: 6 },
  { x: -1.5, y: 23, z: 9, r: 4.5, h: 2, column: 7 },
  { x: 0, y: 28, z: 4.5, r: 7.5, h: 3.5, column: -1 }, // the top crown, on the trunk leaning out of the stack's mouth
]

// Ground height (local) at distance d from the court's axis: the floor, the
// three treads, the plaza.
export function groundAt(d) {
  if (d < 11) return 0
  if (d < 12) return 0.25
  if (d < 13) return 0.5
  if (d < 14) return 0.75
  return 1
}

/** [x, y, z] at bearing b, distance d from the axis, height y. */
export function at(b, d, y) {
  return [d * Math.sin(b), y, d * Math.cos(b)]
}
