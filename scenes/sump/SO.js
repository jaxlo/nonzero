// Fragment SO of the Sump. Zones of scenes/sump.blockout.js:
//   S, service lane, a loop around the court; O, overlook: the south edge, a
//   drop into fog; site, the basin itself: ground slabs and the two side walls
//
// Greybox placements this fragment may replace (and only these):
//   plaza-floor, north-floor, wall-west, wall-east
// Air in these zones that must stay clear (lanes) or is reserved for dressing:
//   service-lane-west, service-lane-east, service-lane-south,
//   service-lane-north, overlook-promenade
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
// What this fragment adds (assets in assets/overlook/). Remember +X is WEST:
//
//   S  paint on the floor for the four sides of the lane loop (asphalt, worn
//      edge lines, arrows; one-way, round the loop west side northbound),
//      and bollards on the lane's outer edge in short runs with gaps a
//      player runs through. None on the north side, whose outer edge is the
//      trench's lip.
//   O  the railing along the whole south edge (from the east wall to the foot
//      of R1, and again under the R1 landing to the west wall), benches
//      facing the fog, the broken telescope, and beyond the edge: the
//      retaining wall stepping down into the fog, a gondola pylon with its
//      cables and a big magenta billboard, and the skyline. For light of its
//      own at night: a lit vending machine on the promenade, and the
//      railing's kerb strip (overlook/railing). The props fragment already places the
//      promenade's planters and lamp posts.
//   site  the two side walls are replaced by overlook/basin-wall, the same
//      box (and the same collision) with joints, stains, weep holes, vines
//      and a moss coping cut into or painted on it; a run of pipes along each
//      at 9.5 m, above everything that stands against them; a neon sign on
//      each near the overlook end. The ground slabs stay the greybox's: they
//      are the floor the blockout's checks were proved on.
//
// Kept clear: the lanes (nothing stands in them; the paint is a decal 2 to
// 3 cm up and collides with nothing), the stretch of promenade around
// x = 0 (the south end of the Root's axis), the foot of R1 at (12, -20.5).

const DEG = Math.PI / 180

// The plaza's south edge, and the line the railing's kerb is centred on.
const EDGE = -22
const RAIL_Z = EDGE + 0.25

// Bollards: 0.25 m outside each lane's outer edge, every 3 m in runs that
// stop short of the corners, the lamp posts, the Root's axis and R1's foot.
const BOLLARD_RUNS = [
  ...[-16.5, -13.5, -10.5, -7.5, -4.5, 4.5, 7.5, 16.5].map((x) => [x, -18.25]), // south
  ...[-16.5, -13.5, -10.5, -7.5, -4.5, 4.5, 7.5, 10.5].map((z) => [18.25, z]), // west
  ...[-16.5, -13.5, -10.5, -7.5, -4.5, 4.5, 7.5, 10.5].map((z) => [-18.25, z]), // east
]

// The lane loop: the centre of each side, which way its arrows point, and
// how long its asphalt is. West and east run the full 36 m through the
// corners; south and north stop at the corners, so no two strips overlap.
const LANES = [
  { at: [16, 0, 0], yaw: 0, length: 36 }, // west side, northbound
  { at: [0, 0, 16], yaw: -90 * DEG, length: 28 }, // north side, eastbound
  { at: [-16, 0, 0], yaw: 180 * DEG, length: 36 }, // east side, southbound
  { at: [0, 0, -16], yaw: 90 * DEG, length: 28 }, // south side, westbound
]

export default {
  replaces: ['wall-west', 'wall-east'],
  placements: [
    // site: the side walls, where the greybox had them (base centre on
    // y = 0), turned to face into the plaza.
    { asset: 'overlook/basin-wall', at: [-49.5, 0, 13], yaw: 90 * DEG, params: { length: 70 }, seed: 1 },
    { asset: 'overlook/basin-wall', at: [39.5, 0, 3], yaw: -90 * DEG, params: { length: 50 }, seed: 2 },
    // Pipes between the overlook end (z = -20) and z = 26, short of B3's
    // tower on the east and B1 on the west. Yaw turns the kit's +X along the
    // wall: +90 degrees sends it toward -Z, so the east run starts at its
    // north end; -90 sends it toward +Z.
    { asset: 'kit/pipe-run', at: [-49, 9.5, 26], yaw: 90 * DEG, params: { length: 46, pipes: 3, radius: 0.15, spacing: 0.4, bracketSpacing: 3 }, seed: 5 },
    { asset: 'kit/pipe-run', at: [39, 9.5, -20], yaw: -90 * DEG, params: { length: 46, pipes: 2, radius: 0.15, spacing: 0.4, bracketSpacing: 3 }, seed: 6 },
    // Sharp neon at both ends of the promenade, on the side walls.
    { asset: 'kit/neon-sign', at: [-49, 4.5, -17], yaw: 90 * DEG, params: { width: 2.5, height: 1, glow: 'neon.cyan', accent: 'neon.white' }, seed: 3 },
    { asset: 'kit/neon-sign', at: [39, 4.5, -18], yaw: -90 * DEG, params: { width: 2, height: 1.25, glow: 'neon.magenta', accent: 'neon.amber', lines: 3 }, seed: 4 },

    // S: the lane.
    ...LANES.map(({ at, yaw, length }, i) => ({ asset: 'overlook/lane-marking', at, yaw, params: { length, lines: 28 }, seed: i + 1 })),
    ...BOLLARD_RUNS.map(([x, z], i) => ({ asset: 'overlook/bollard', at: [x, 0, z], yaw: 0, seed: i })),

    // O: the railing, east wall (x = -49) to the foot of R1 (x = 13), and
    // under the R1 landing from the ramp's top (x = 28) to the west wall.
    { asset: 'overlook/railing', at: [-18, 0, RAIL_Z], yaw: 0, params: { length: 62 }, seed: 1 },
    { asset: 'overlook/railing', at: [33.5, 0, RAIL_Z], yaw: 0, params: { length: 11 }, seed: 2 },
    // Benches looking south over the railing, between the props' planters
    // and lamp posts, and the telescope just east of the Root's axis.
    ...[-14.5, -25, -35, -45.5].map((x) => ({ asset: 'overlook/bench', at: [x, 0, -20.25], yaw: 180 * DEG })),
    { asset: 'overlook/telescope', at: [-5, 0, -20.75], yaw: 180 * DEG },

    // Beyond the edge. The retaining wall hangs from the edge, its top a
    // quarter metre under the floor so it never shares the floor's plane.
    { asset: 'overlook/cliff', at: [-5, -0.25, EDGE], yaw: 180 * DEG, params: { length: 140 }, seed: 2 },
    { asset: 'overlook/gondola', at: [-40, 0, -95], yaw: 0, seed: 1 },
    // A billboard high on the pylon's plaza face: at night the one big
    // light out over the void, in front of the skyline.
    { asset: 'kit/neon-sign', at: [-40, 20, -92.5], yaw: 0, seed: 7, params: { width: 12, height: 4, glow: 'neon.magenta', accent: 'neon.amber', lines: 3 } },
    // A lit vending machine on the promenade, its back to the kerb, between
    // the lamp post at x = -30 and the bench at x = -35.
    { asset: 'props/vending-machine', at: [-32.25, 0, -21.05], yaw: 0, seed: 8 },
    { asset: 'overlook/skyline', at: [-5, 0, -140], yaw: 0, seed: 3 },
  ],
  points: {
    'overlook-telescope': { x: -5, y: 0, z: -19.5 },
    'overlook-bench': { x: -25, y: 0, z: -19 },
    // The street cleaner's route (design.md D31, assets/props/street-cleaner):
    // the corners of the lane loop on its centre line (the LANES above, 4 m
    // wide, centred 16 m from the Root's axis), on the plaza floor, in the
    // order the arrows run: up the west side, east along the north, down the
    // east side, west along the south.
    'robot-route-0': { x: 16, y: 0, z: -16 },
    'robot-route-1': { x: 16, y: 0, z: 16 },
    'robot-route-2': { x: -16, y: 0, z: 16 },
    'robot-route-3': { x: -16, y: 0, z: -16 },
  },
  cameraViews: [
    { name: 'overlook-along-edge', position: [-44, 3.5, -18.5], target: [-10, 0, -30] },
    { name: 'overlook-over-the-edge', position: [-8, 4, -18.5], target: [-25, -12, -60] },
    { name: 'overlook-lane-west', position: [16, 3, -13], target: [14, 0, 10] },
    // From the court's south rim over the lane to the railing, the gondola
    // and the skyline: best at night, when the bollards and the kerb lights
    // draw the lane and the edge.
    { name: 'overlook-from-court', position: [-10, 4, -6], target: [-15, 0, -30] },
  ],
}
