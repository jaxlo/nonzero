// Fragment G of the Sump. Zones of scenes/sump.blockout.js:
//   G, roof garden at +9 m
//
// Greybox placements this fragment may replace (and only these):
//   greenhouse, solar-canopy
// Air in these zones that must stay clear (lanes) or is reserved for dressing:
//   garden-terrace-south, garden-terrace-north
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
// THE GARDEN, MEASURED. The roof of the B3 podium (b3-podium): x -49..-24,
// z 31..41, walked on at y = 9. Remember +X is WEST. What closes it:
//   north  the B3 tower's south face, z = 41
//   east   the basin wall (wall-east, x -50..-49, up to y = 12)
//   west   x = -24: the yard stairs (k-roof-stairs) arrive at z 36.5..39,
//          the B2 rear block closes z 39..41, z 31..36.5 is a free edge
//   south  z = 31: a free edge, with ramp R2 climbing along the foot of the
//          podium's face (z 28..31) and landing at x -49..-45 (b3-landing)
// The walk runs east-west between the two rows of planters (props/planter,
// z 32..34 and 38.5..40.5, placed by the props fragment, not here), from
// the stairs at the west end to the greenhouse at the east.
//
// What this fragment adds, west to east:
//   - an open railing on the free edges (garden/roof-railing): the south
//     edge where the planter is not, and the west edge up to the stairs;
//   - the south terrace planter on the very edge (z 31..32), in the
//     garden-terrace-south strip's 12 m, its back tier 1.25 m high (it is
//     the parapet there) and a curtain of green hanging down the podium's
//     face, kept short at the east end where R2 runs high under it;
//   - the north terrace planter between the north planters and the tower
//     (z 40.5..41), a bamboo trellis climbing the tower's face behind it;
//   - the solar canopy over the middle of the walk, underside at 15 m;
//   - the greenhouse in the north-east corner, door to the south;
//   - timber decking on the walk (drawn only: the floor stays the roof);
//   - a rain tank by the top of the yard stairs, benches looking out, and a
//     lime neon sign on the tower above it all.

const DEG = Math.PI / 180
const ROOF = 9

export default {
  replaces: ['greenhouse', 'solar-canopy'],
  placements: [
    // The greenhouse (blockout centre [-45.5, 10.75, 39], 5 x 3.5 x 4): its
    // door turned to the south, onto the walk.
    { asset: 'garden/greenhouse', at: [-45.5, ROOF, 39], yaw: 180 * DEG, seed: 1 },
    // The solar canopy (blockout centre [-37, 15.25, 37.5], 10 x 0.5 x 5):
    // the frame's underside at +15 m, six above the garden.
    { asset: 'garden/solar-canopy', at: [-37, ROOF, 37.5], yaw: 0, params: { width: 10, depth: 5, clearance: 6 }, seed: 2 },
    // The terraces. South: on the edge, back (-Z) to the drop. Its spill is
    // short (1.5 m) because R2 climbs along the foot of this face and its
    // walkers' heads pass 2 m above the ramp: at x = -40.5 the ramp is at
    // 6.75 m and the planter's rim at 10.25.
    { asset: 'garden/terrace-planter', at: [-34.5, ROOF, 31.5], yaw: 0, params: { length: 12, depth: 1, heights: [0.75, 1.25], spill: 1.5, growth: [0.9, 1.3], spikes: 0.1 }, seed: 3 },
    // North: back to the tower, the bed facing south onto the walk.
    { asset: 'garden/terrace-planter', at: [-34, ROOF, 40.75], yaw: 180 * DEG, params: { length: 11, depth: 0.5, heights: [1], spill: false, trellis: true }, seed: 4 },
    // Railings on the free edges: the south edge either side of the
    // planter, and the west edge from the corner to the stairs.
    { asset: 'garden/roof-railing', at: [-42.75, ROOF, 31.125], yaw: 0, params: { length: 4.5, boxes: 1 }, seed: 5 },
    { asset: 'garden/roof-railing', at: [-26.25, ROOF, 31.125], yaw: 0, params: { length: 4.5, boxes: 1 }, seed: 6 },
    { asset: 'garden/roof-railing', at: [-24.125, ROOF, 33.75], yaw: -90 * DEG, params: { length: 5.5, boxes: 2 }, seed: 7 },
    // The rain tank, by the top of the yard stairs, ladder to the south.
    { asset: 'garden/water-tank', at: [-27.25, ROOF, 40], yaw: 180 * DEG, seed: 8 },
    // Benches: one in the south-west corner turned to the Root (yaw 140
    // degrees faces south-west, toward the court), two under the canopy
    // facing south over the planters.
    { asset: 'garden/bench', at: [-26.5, ROOF, 33], yaw: 140 * DEG, seed: 9 },
    { asset: 'garden/bench', at: [-36, ROOF, 37.75], yaw: 180 * DEG, seed: 10 },
    { asset: 'garden/bench', at: [-39.75, ROOF, 37.75], yaw: 180 * DEG, seed: 11 },
    // Decking along the walk (drawn only, on the roof's own surface), and a
    // short run of it to the greenhouse door.
    { asset: 'garden/deck', at: [-33.375, ROOF, 36.25], yaw: 0, params: { length: 18.25, width: 4 }, seed: 13 },
    { asset: 'garden/deck', at: [-44.5, ROOF, 35.5], yaw: 90 * DEG, params: { length: 2.5, width: 3.5 }, seed: 14 },
    // A sign on the tower's face (z = 41), facing south above the trellis.
    { asset: 'kit/neon-sign', at: [-28.5, 13.75, 41], yaw: 180 * DEG, params: { width: 3, height: 1, glow: 'neon.lime', accent: 'neon.white', lines: 2 }, seed: 12 },
  ],
  points: {
    'garden-bench': { x: -26.5, y: ROOF, z: 34.5 },
    'garden-under-canopy': { x: -37, y: ROOF, z: 36.25 },
  },
  cameraViews: [
    // From the top of the yard stairs, east along the walk: canopy, planters,
    // greenhouse at the end, the tower closing the left.
    { name: 'garden-walk-east', position: [-22, 13, 35], target: [-42, 10, 38] },
    // From the greenhouse door, back west and out over the plaza: the walk,
    // the south terrace, and the court and the Root beyond. Low and south of
    // the canopy, so its corner post does not fill the right third.
    { name: 'garden-view-west', position: [-46.5, 12.5, 32.75], target: [-12, 3, 18] },
    // From the plaza: the podium's face with green spilling over its edge,
    // the canopy above.
    { name: 'garden-from-plaza', position: [-30, 3, 14], target: [-36, 10.5, 31] },
  ],

  // The rain tank's ladder is climbable (design.md D28), from the roof to the
  // flat top of the tank's collision box, 3 m up (garden/water-tank: its
  // ladder is 0.39 m east of the tank's axis, its rungs 0.93 m in front of
  // it; the tank is turned to face south, so the climber faces north).
  ladders: [
    { name: 'garden-tank-ladder', at: [-27.64, ROOF, 39.07], yaw: 0, width: 0.8, height: 3 },
  ],
}
