// Fragment M of the Sump. Zones of scenes/sump.blockout.js:
//   M, market lane
//
// Greybox placements this fragment may replace (and only these):
//   none
// Air in these zones that must stay clear (lanes) or is reserved for dressing:
//   market-lane, market-stalls-west, market-stalls-east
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
// WHAT THIS FRAGMENT DOES
// -----------------------
// The market's stalls, its kei truck, its vending machine and its two lamp
// posts are blockout props, placed by the 'props' fragment from
// assets/props/. This fragment dresses the lane around them with
// assets/market/, and replaces nothing: the lane (x 32..36, z -14..16) is
// air that must stay empty up to 4.5 m, the stall rows either side of it
// (x 36..39 and x 29..32) are the props', and the west wall and the catwalk
// above the east row belong to the SO and K fragments.
//
//   - nine wall bays on the west wall's face (x = 39), 4 m each, one per
//     stall: fascias, blade signs, AC units and shuttered doors, billboards,
//     a planted gutter on the wall top;
//   - a gate sign across each end of the lane, 7 m up;
//   - festoon cables with lamps from the wall (9 m up) to the catwalk's
//     west railing (x 31.5, about 7.2 m); the lowest lantern is 6.35 m up;
//   - neon signs hung from under the catwalk's grating along both its
//     edges: over the east stalls' fronts, facing along the lane, and on the
//     court side, facing the Root;
//   - the canopy, counter and signs that make the kei truck a stall;
//   - crate stacks in the gaps of the west row and at the two ends.
//
// Remember that +X is WEST in the Sump: yaw -90 degrees turns an asset's
// front (+Z) to face east, out of the west wall into the lane.

const DEG = Math.PI / 180
const WALL = 39 // the inner face of wall-west
const LANE = { x: 34, south: -14, north: 16 }
// Signs hang from just under the catwalk's grating (kit/catwalk: bars 6.25 cm
// deep under a walking surface at +6 m), so their rods reach the grating
// whether the K fragment draws the deck as grating on beams or leaves the
// greybox slab (underside 5.75 m), which then hides their tops.
const HANG = 6 - 0.0625
const RAIL = { x: 31.5, y: 7.2 } // the top of the catwalk's west railing, about

const bays = [-16, -12, -8, -4, 0, 4, 8, 12, 16].map((z, i) => {
  const end = Math.abs(z) === 16 // the bays past the stall rows carry the gate signs instead
  return {
    asset: 'market/wall-bay',
    at: [WALL, 0, z],
    yaw: -90 * DEG,
    seed: 40 + i,
    params: end ? { fascia: false, blade: false, upper: 'ac' } : {},
  }
})

const gates = [
  { z: LANE.south - 0.5, glow: 'neon.magenta', trim: 'neon.cyan' },
  { z: LANE.north + 0.5, glow: 'neon.cyan', trim: 'neon.pink' },
].map(({ z, glow, trim }, i) => ({
  asset: 'market/gate-sign',
  at: [WALL, 7, z],
  yaw: -90 * DEG,
  seed: 60 + i,
  params: { reach: WALL - RAIL.x - 0.25, height: 1.25, glow, trim },
}))

// Cables leave the wall at bay boundaries (clear of the blade signs) and
// land on the railing, some straight across and some on a slant.
const festoons = [
  { z: -14, dz: 2, lanterns: false },
  { z: -10, dz: -1, lanterns: true },
  { z: -6, dz: 3, lanterns: false },
  { z: -2, dz: -2.5, lanterns: true },
  { z: 2, dz: 1.5, lanterns: false },
  { z: 6, dz: -2, lanterns: true },
  { z: 10, dz: 1, lanterns: false },
  { z: 14, dz: -1.5, lanterns: true },
].map(({ z, dz, lanterns }, i) => ({
  asset: 'market/festoon',
  at: [WALL - 0.1, 9 + (i % 2) * 0.5, z],
  seed: 70 + i,
  params: { to: [RAIL.x - WALL + 0.1, RAIL.y - 9 - (i % 2) * 0.5, dz], sag: 0.8, count: 3, lanterns, lamp: i % 3 === 0 ? 'lamp.white' : 'lamp.warm' },
}))

// Under the catwalk's west edge, one over each east stall's front, facing
// along the lane (yaw 0: the faces look north and south).
const SIGN_GLOWS = ['neon.pink', 'neon.cyan', 'neon.amber', 'neon.lime', 'neon.violet', 'neon.red']
const laneSigns = [-12, -8, -4, 4, 8, 12].map((z, i) => ({
  asset: 'market/hanging-sign',
  at: [31, HANG, z],
  seed: 80 + i,
  params: { width: 0.9, height: 0.75, drop: 0.45, glow: SIGN_GLOWS[i] },
}))
// Under its east edge, facing the court (yaw 90: the faces look west and
// east): two flank the gap in the east row, two mark the row's ends.
const courtSigns = [-12, -3.5, 3.5, 12].map((z, i) => ({
  asset: 'market/hanging-sign',
  at: [29.125, HANG, z],
  yaw: 90 * DEG,
  seed: 90 + i,
  params: { width: 1.5, height: 0.6, drop: 0.5, glow: ['neon.amber', 'neon.magenta', 'neon.cyan', 'neon.lime'][i] },
}))

const truck = { asset: 'market/truck-canopy', at: [37.5, 0, 4], yaw: -90 * DEG, seed: 7 }

// In the 1 m gaps of the west row, against the wall; and two bigger piles
// past the ends of the row, in the corner by the wall. They stand 0.25 m
// off the wall, clear of the wall bays' drain pipes. The end piles keep
// clear of the props fragment's dressing there (a pallet stack at
// z = -15.4 and a bin at z = 16.3, both against this wall): the south pile
// runs z -18..-16.5 and the north one z 16.75..17.75.
const crates = [
  ...[-10, -6, -2, 10].map((z, i) => ({ asset: 'market/crate-stack', at: [38.375, 0, z], yaw: -90 * DEG, seed: 100 + i, params: { columns: 1, rows: 2 } })),
  { asset: 'market/crate-stack', at: [38, 0, -17.25], yaw: -90 * DEG, seed: 110, params: { columns: 3, rows: 2 } },
  { asset: 'market/crate-stack', at: [38.25, 0, 17.25], yaw: -90 * DEG, seed: 111, params: { columns: 2, rows: 2 } },
]

export default {
  replaces: [],
  placements: [...bays, ...gates, ...festoons, ...laneSigns, ...courtSigns, truck, ...crates],
  points: {
    'market-gate-south': { x: LANE.x, y: 0, z: LANE.south },
    'market-gate-north': { x: LANE.x, y: 0, z: LANE.north },
  },
  cameraViews: [
    // Down the lane from beyond its north end, at the game camera's height.
    { name: 'market-lane-from-north', position: [34.5, 4, 19], target: [35, 3.5, -6] },
    // From above the catwalk's south landing, looking over the south gate
    // sign and down the length of the lane.
    { name: 'market-from-catwalk', position: [31, 10.5, -21.5], target: [35.5, 5, 0] },
    // From the gap between the grove beds, beside the spur: the market as a
    // wall of neon over the east row and the gap through it.
    { name: 'market-from-grove', position: [21, 3.5, 2.5], target: [33, 4.5, -1] },
  ],
}
