// Fragment C of the Sump. Zones of scenes/sump.blockout.js:
//   C, the Root and its sunken court; players spawn here
//
// Greybox placements this fragment may replace (and only these):
//   court-floor, court-step-3, court-step-2, court-step-1, root-stack,
//   grove-bed-north, grove-bed-south
// Air in these zones that must stay clear (lanes) or is reserved for dressing:
//   root-canopy
//
// The contract (docs/authoring.md, "Fragments"; src/bake/greybox.js):
//   replaces     names of greybox placements this fragment builds itself;
//                they are left out of the scene
//   placements   [{ asset, at: [x, y, z], yaw, params, seed }] in world space
//   points       { name: { x, y, z } }, added to the scene's named points
//   cameraViews  [{ name, position, target }], added to the scene's views
//   ladders      [{ name, at: [x, y, z], yaw, width, height }], climbable
//                volumes (design.md D28): `at` the foot (the middle of the
//                bottom rung line, at the floor the climb starts from), `yaw`
//                the way a climber faces, `height` up to the floor the top
//                delivers onto
// A name that is taken, or a replace outside this fragment's zones, stops the
// bake with the reason. scenes/sump.js composes all the fragments.
//
// What is here: the Root, built from the assets in assets/root/ (each
// module's header says how it is made and why):
//   root/court        the sunken court and its three treads (replaces the
//                     four greybox rings), at plaza level
//   root/stack        the dead cooling stack (replaces root-stack)
//   root/fig          the strangler fig's columns, limbs and trunk
//   root/canopy       its crown of layered pads, aerial roots and lanterns
//   root/undergrowth  ferns and shrubs at the stack's foot and the foot of
//                     the first riser, green at a player's height
//   root/great-root   two roots that cross the treads to the plaza, on the
//                     south-west and south-east diagonals, framing the shrine
//                     on the stack's south face as a player spawns
//   root/server-room  the makeshift server room in the stack's hollow, behind
//                     the door at the top of the north ladder (design.md D29)
//   root/grove-bed    the two raised beds between the court and the market
//                     (replace grove-bed-north and grove-bed-south)
// The stack, the fig, the canopy and the undergrowth stand on the court floor (world y = -1),
// so they are placed at y = -1. Bearings are yaws: +X is WEST.

const DEG = Math.PI / 180
const FLOOR = -1

// A great root starts at the stack's foot, radius 4.5 from the axis, and
// runs outward along its yaw.
const greatRoot = (bearing, seed) => ({
  asset: 'root/great-root',
  at: [4.5 * Math.sin(bearing), FLOOR, 4.5 * Math.cos(bearing)],
  yaw: bearing,
  seed,
})

export default {
  replaces: ['court-floor', 'court-step-3', 'court-step-2', 'court-step-1', 'root-stack', 'grove-bed-north', 'grove-bed-south'],
  placements: [
    { asset: 'root/court', at: [0, 0, 0], yaw: 0, seed: 1 },
    { asset: 'root/stack', at: [0, FLOOR, 0], yaw: 0, seed: 2 },
    { asset: 'root/fig', at: [0, FLOOR, 0], yaw: 0, seed: 3 },
    { asset: 'root/canopy', at: [0, FLOOR, 0], yaw: 0, seed: 4 },
    { asset: 'root/undergrowth', at: [0, FLOOR, 0], yaw: 0, seed: 11 },
    { asset: 'root/server-room', at: [0, FLOOR, 0], yaw: 0, seed: 12 },
    greatRoot(135 * DEG, 5),
    greatRoot(-135 * DEG, 6),
    // The grove beds: 4 x 9 m, 1 m tall, either side of the Root's east-west
    // axis between the court and the market.
    { asset: 'root/grove-bed', at: [23.5, 0, 7.5], yaw: 0, seed: 7 },
    { asset: 'root/grove-bed', at: [23.5, 0, -7.5], yaw: Math.PI, seed: 8 },
    { asset: 'root/grove-planting', at: [23.5, 0, 7.5], yaw: 0, seed: 9 },
    { asset: 'root/grove-planting', at: [23.5, 0, -7.5], yaw: Math.PI, seed: 10 },
  ],
  points: {
    'root-shrine': { x: 0, y: FLOOR, z: -5.5 },
    // The middle of the server room's floor (world +12, the ledge's top).
    'server-room': { x: 0, y: 12, z: 0 },
    // Where the soccer ball rests (design.md D30, server/ball.js): on the
    // open court floor 1 m in front of the spawn at (0, 8), which faces it.
    // Without this point the server put it 2 m in front, at (0, 6), which is
    // inside a shrub of the grove ring, and it could not be seen.
    'ball-spot': { x: 0, y: FLOOR, z: 7 },
  },
  // The ladder up the stack's north face, from the balcony's deck (world +6)
  // to the ledge and the server room's door (+12). Its rungs are 4.35 m
  // north of the axis (root/stack.js, LADDER_OUT), and a climber faces south.
  ladders: [
    { name: 'root-ladder', at: [0, 6, 4.35], yaw: Math.PI, width: 0.8, height: 6 },
  ],
  cameraViews: [
    // From the plaza south-west of the court, low: the shrine, the great
    // root and the stack climbing into the pads.
    { name: 'root-shrine-view', position: [9, 2, -15], target: [0, 8, 0] },
    // From the plaza south-east of the court, by the depot: the whole
    // landmark, the grove and the market behind it.
    { name: 'root-landmark-view', position: [-22, 6, -18], target: [0, 14, 0] },
    // In the server room's doorway, looking in at the racks.
    { name: 'server-room-view', position: [0, 13.8, 2.4], target: [0, 12.8, -2] },
  ],
}
