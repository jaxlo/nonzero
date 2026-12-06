// Fragment TF of the Sump. Zones of scenes/sump.blockout.js:
//   T, service trench, 3 m deep, a through-route from one end ramp to the
//   other; F, footbridge across the trench, an open span
//
// Greybox placements this fragment may replace (and only these):
//   trench-landing-west, trench-landing-east, trench-floor, footbridge,
//   trench-ramp-west, trench-ramp-east
// Air in these zones that must stay clear (lanes) or is reserved for dressing:
//   none
//
// The contract (docs/authoring.md, "Fragments"; src/bake/greybox.js):
//   replaces     names of greybox placements this fragment builds itself;
//                they are left out of the scene
//   placements   [{ asset, at: [x, y, z], yaw, params, seed }] in world space
//   points       { name: { x, y, z } }, added to the scene's named points
//   cameraViews  [{ name, position, target }], added to the scene's views
// A name that is taken, or a replace outside this fragment's zones, stops the
// bake with the reason. scenes/sump.js composes all the fragments.
//
// WHAT IS HERE. The trench is the 6 m gap between the two ground slabs
// (z 18 to 24), from the west landing (x 37..40) to the east one (x -50..-47);
// its floor is at y = -3 from x = -37 to 27, and a 10 m ramp climbs to the
// plaza at each end. Every walking surface is where the greybox had it: the
// floor, the two ramps, the two landings and the footbridge deck are this
// group's assets at the greybox's positions and sizes (assets/trench/).
// On the two walls (the slabs' faces, which belong to zone 'site'):
//   - trench/wall stretches end to end, except under the footbridge, where
//     their coping would share the deck's plane: a pilaster in the middle of
//     each, weep holes, stains, moss and vines over the rim;
//   - trench/pipes along the foot of each wall, turning up and over the rim
//     at both ends of the floor; their collision box keeps the player 0.6 m
//     off each wall, which leaves the middle 4.8 m clear;
//   - trench/wall-light about every 7 m, 2 m above the floor: on the north
//     wall between stretches, on the south wall on each pilaster, so the
//     pools of light alternate side to side down the channel;
//   - a culvert outfall in each wall, two neon signs, moss and ferns at the
//     foot of the walls, and cables slung across at the rim.
// Nothing stands under the footbridge (x -1.5..1.5) but the pipes, which run
// along the walls under it.
//
// Lights and signs stay off the ramps (x > 27 or x < -37), where 2 m above
// the trench floor is at ankle height.

const DEG = Math.PI / 180
const SOUTH = 18 // the south wall's face (the plaza slab), facing north (+Z)
const NORTH = 24 // the north wall's face, facing south (-Z)
const FLOOR = -3
const MIDDLE = 21 // the trench's centre line

// The wall stretches, as [x0, x1] runs along X: end to end from the east
// landing to the footbridge, and from the footbridge to the west landing.
// 45.5 m = 7 x 6.5 to the east of the bridge, 35.5 m = 4 x 7 + 7.5 to the west.
const STRETCHES = [
  ...Array.from({ length: 7 }, (_, i) => [-47 + 6.5 * i, -47 + 6.5 * (i + 1)]),
  [1.5, 8.5], [8.5, 15.5], [15.5, 22.5], [22.5, 29.5], [29.5, 37],
]
const onFloor = (x) => x > -37 && x < 27

const walls = STRETCHES.flatMap(([x0, x1], i) => {
  const params = { length: x1 - x0 }
  const x = (x0 + x1) / 2
  return [
    { asset: 'trench/wall', at: [x, FLOOR, SOUTH], yaw: 0, params, seed: 100 + i },
    { asset: 'trench/wall', at: [x, FLOOR, NORTH], yaw: 180 * DEG, params, seed: 200 + i },
  ]
})

// Culverts: one in each wall, between pilasters and clear of weep holes.
const CULVERT_NORTH = -21
const CULVERT_SOUTH = 15.5

// North wall: a lamp at each joint between stretches (and either side of the
// footbridge), except where the culvert is. South wall: a lamp on the face of
// each pilaster (0.25 m proud of the wall).
const northLights = [...STRETCHES.map(([x0]) => x0), -2, 2]
  .filter((x) => onFloor(x) && Math.abs(x) !== 1.5 && x !== CULVERT_NORTH)
const southLights = STRETCHES.map(([x0, x1]) => (x0 + x1) / 2).filter(onFloor)
const lights = [
  ...northLights.map((x, i) => ({ asset: 'trench/wall-light', at: [x, FLOOR + 2, NORTH], yaw: 180 * DEG, seed: i })),
  ...southLights.map((x, i) => ({ asset: 'trench/wall-light', at: [x, FLOOR + 2, SOUTH + 0.25], yaw: 0, seed: 50 + i })),
]

// Moss at the foot of the walls, in front of the pipes (0.6 m off the
// wall), kept out from under the footbridge and off the culverts' wet
// tongues.
const moss = [
  ...[-33, -22, -9, 7, 22].map((x, i) => ({ asset: 'trench/moss', at: [x, FLOOR, SOUTH + 0.6], yaw: 0, seed: 300 + i })),
  ...[-29, -14, -5, 11, 24].map((x, i) => ({ asset: 'trench/moss', at: [x, FLOOR, NORTH - 0.6], yaw: 180 * DEG, seed: 400 + i })),
]

// Cables slung from rim to rim. Their lowest point is 2.4 m above the floor.
const cables = [-26, -25.6, 12, 24.5].map((x, i) => ({
  asset: 'kit/cable', at: [x, -0.2, SOUTH + 0.1], params: { to: [i % 2 ? 0.6 : -0.4, 0, NORTH - SOUTH - 0.2], sag: 0.4, count: 2 }, seed: 500 + i,
}))

export default {
  replaces: ['trench-floor', 'trench-ramp-west', 'trench-ramp-east', 'trench-landing-west', 'trench-landing-east', 'footbridge'],
  placements: [
    // The walking surfaces, where the greybox had them.
    { asset: 'trench/floor', at: [-5, FLOOR, MIDDLE], params: { length: 64, width: 6 }, seed: 1 },
    { asset: 'trench/ramp', at: [27, FLOOR, MIDDLE], yaw: 90 * DEG },
    { asset: 'trench/ramp', at: [-37, FLOOR, MIDDLE], yaw: -90 * DEG },
    { asset: 'trench/landing', at: [38.5, 0, MIDDLE], yaw: -90 * DEG },
    { asset: 'trench/landing', at: [-48.5, 0, MIDDLE], yaw: 90 * DEG },
    { asset: 'trench/footbridge', at: [0, 0, MIDDLE] },

    // The walls.
    ...walls,
    { asset: 'trench/pipes', at: [-5, FLOOR, SOUTH], yaw: 0, params: { length: 64 }, seed: 2 },
    { asset: 'trench/pipes', at: [-5, FLOOR, NORTH], yaw: 180 * DEG, params: { length: 64 }, seed: 3 },
    { asset: 'trench/culvert', at: [CULVERT_NORTH, FLOOR, NORTH], yaw: 180 * DEG },
    { asset: 'trench/culvert', at: [CULVERT_SOUTH, FLOOR, SOUTH], yaw: 0 },
    ...lights,
    ...moss,
    ...cables,

    // Signs: one on each wall near the ends of the floor, and one on the
    // outside of each footbridge railing, facing along the trench, so the
    // crossing is marked from far down the channel.
    { asset: 'kit/neon-sign', at: [24, FLOOR + 1.8, NORTH], yaw: 180 * DEG, params: { width: 1.5, height: 0.6, glow: 'neon.amber' }, seed: 1 },
    { asset: 'kit/neon-sign', at: [-34, FLOOR + 1.8, SOUTH], yaw: 0, params: { width: 1.5, height: 0.6, glow: 'neon.teal' }, seed: 2 },
    { asset: 'kit/neon-sign', at: [1.5, 0.55, MIDDLE], yaw: 90 * DEG, params: { width: 1.75, height: 0.45, glow: 'neon.pink', lines: 1 }, seed: 3 },
    { asset: 'kit/neon-sign', at: [-1.5, 0.55, MIDDLE], yaw: -90 * DEG, params: { width: 1.75, height: 0.45, glow: 'neon.pink', lines: 1 }, seed: 4 },
  ],
  points: {
    'trench-culvert-north': { x: CULVERT_NORTH, y: FLOOR, z: MIDDLE + 1 },
    'trench-culvert-south': { x: CULVERT_SOUTH, y: FLOOR, z: MIDDLE - 1 },
    // Where the soccer ball rests (design.md D30, server/ball.js): down in
    // the trench, on its centre line 10 m east of the footbridge, clear of
    // the wall pipes and the moss. Players kick it out up an end ramp.
    'ball-spot': { x: 10, y: FLOOR, z: MIDDLE },
  },
  cameraViews: [
    // On the floor east of the footbridge, looking west along the channel
    // and under the deck: lamps alternating side to side, the bridge's neon.
    { name: 'trench-floor-to-bridge', position: [-14, FLOOR + 2.2, MIDDLE - 0.8], target: [6, FLOOR + 1.2, MIDDLE] },
    // From the head of the east ramp, the whole trench running away west.
    { name: 'trench-from-east-ramp', position: [-46, 3, MIDDLE], target: [-10, -2, MIDDLE] },
    // The footbridge from the plaza, south-west of it, over the rim.
    { name: 'trench-bridge-from-plaza', position: [9, 3.5, 12], target: [0, -1, MIDDLE] },
  ],
}
