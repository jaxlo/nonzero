// Fragment K of the Sump. Zones of scenes/sump.blockout.js:
//   K, catwalk loop at +6 m; R1, ramp from the overlook up to the catwalk
//
// Greybox placements this fragment may replace (and only these):
//   k-r1-landing, k-market, k-terrace, k-alley, k-yard, k-spur, root-balcony,
//   r1, k-roof-stairs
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
// WHAT IS HERE
// ------------
// It replaces all nine greybox pieces and builds the loop from the group's
// own assets (assets/catwalk/):
//
//   catwalk/deck      each straight run, placed by its CENTRE with the
//                     blockout volume's own size, so the numbers below are
//                     the blockout's. `edges` lists the open sides, relative
//                     to that centre (railing, kick plate, neon, collision
//                     wall); sides that meet another run, R1, the stairs or a
//                     building's wall are left out. +X is WEST.
//   catwalk/balcony   the ring round the Root, open toward the spur (+X)
//   catwalk/ramp      R1, solid, railed both sides
//   kit/stairs        the flight up to the roof garden, solid to 5.75 m
//   catwalk/portal    pairs of posts where the deck crosses open ground:
//                     between the market's east stalls (never in the lane)
//                     and either side of the spur's walk, 5.5 m apart
//   catwalk/bracket   arms off B1, B2's front block and B2's rear block
//                     where the deck runs over the alley and the terrace
//                     (lanes: nothing may stand in them)
//   catwalk/mast      lamp masts on the railings, with cables (kit/cable)
//                     slung between their tops and a few blade signs
//
// Walking surfaces are exactly the blockout's: every deck's top at y = 6,
// R1 from (13, 0) to (28, 6), the stairs from (-18, 6) to (-24, 9).

import { MAST_TOP } from '../../assets/catwalk/mast.js'

const DEG = Math.PI / 180
const DECK = 6

// A deck run: blockout centre [x, z], size [x, z], open edges, and where its
// lamps hang (metres from the centre along the run).
const deck = (x, z, size, edges, more = {}) => ({ asset: 'catwalk/deck', at: [x, DECK, z], params: { size, edges, ...more } })

const decks = [
  // k-r1-landing: x 28..31.5, z -22..-19. R1 arrives on its east side
  // (x = 28); the market run leaves from its north side at x 29..31.5.
  deck(29.75, -20.5, [3.5, 3], [[-1.75, -1.5, 1.75, -1.5], [1.75, -1.5, 1.75, 1.5], [-1.75, 1.5, -0.75, 1.5]], { lamps: [0] }),
  // k-market: x 29..31.5, z -19..25.5. The spur joins its east side at
  // z -1.25..1.25. Trusses carry it over the market's gap (no post may
  // stand in a stall or the gap) and over the trench (none in the trench).
  deck(30.25, 3.25, [2.5, 44.5], [[1.25, -22.25, 1.25, 22.25], [-1.25, -22.25, -1.25, -4.5], [-1.25, -2, -1.25, 22.25]], {
    truss: [[-9.25, 2.75], [14, 22.25]],
    lamps: [-15.25, -7.25, 0.75, 8.75, 17.75],
  }),
  // k-terrace: x 0.5..31.5, z 25.5..28, against B1's south face (z = 28,
  // from x = 2). Open to the south except where the market run joins, at
  // its west end, and on the 1.5 m of its north side east of B1.
  deck(16, 26.75, [31, 2.5], [[-15.5, -1.25, 13, -1.25], [15.5, -1.25, 15.5, 1.25], [-15.5, 1.25, -14, 1.25]], { lamps: [10, 4, -4, -10] }),
  // k-alley: x -2..0.5, z 25.5..36.5. B2's front block is its east side from
  // z 28 to 35; the terrace joins at its west side, the yard run at its north.
  deck(-0.75, 31, [2.5, 11], [[1.25, -3, 1.25, 5.5], [-1.25, -5.5, -1.25, -3], [-1.25, 4, -1.25, 5.5], [-1.25, -5.5, 1.25, -5.5]], { lamps: [0] }),
  // k-yard: x -18..0.5, z 36.5..39, against B2's rear block (z = 39). The
  // stairs leave from its east end.
  deck(-8.75, 37.75, [18.5, 2.5], [[-9.25, -1.25, 6.75, -1.25], [9.25, -1.25, 9.25, 1.25]], { lamps: [2.75, -5.25] }),
  // k-spur: from the balcony's rim (x 6.25, just inside its 6.5 m radius
  // at z = 1.25) to the market run (x 29), z -1.25..1.25.
  deck(17.625, 0, [22.75, 2.5], [[-11.375, 1.25, 11.375, 1.25], [-11.375, -1.25, 11.375, -1.25]], { lamps: [-8.625, -1.625, 5.875] }),
]

// Posts: across the market run between stalls (stalls stand at z = +-4,
// +-8, +-12 and are 3 m long), and on the landing's west edge.
const portals = [
  { asset: 'catwalk/portal', at: [31.25, 0, -20.5], yaw: 90 * DEG, params: { span: 2.5, brace: true } },
  ...[-16, -10, -6, 6, 10, 14, 17.25].map((z) => ({ asset: 'catwalk/portal', at: [30.25, 0, z], params: { span: 2, brace: true } })),
  // The spur's portals stand either side of its walk, 5.5 m apart, so the
  // way from the market's gap to the court stays 5 m clear: one between the
  // stalls and the grove beds, one between the beds and the service lane,
  // one on the court's steps (r = 12.3, on the -0.5 m tread).
  ...[27, 19.5].map((x) => ({ asset: 'catwalk/portal', at: [x, 0, 0], yaw: 90 * DEG, params: { span: 5.5 } })),
  { asset: 'catwalk/portal', at: [12, -0.5, 0], yaw: 90 * DEG, params: { span: 5.5, height: 6.25 } },
]

// Wall brackets, arms toward the deck: off B1's south face (z = 28), B2's
// front block's west face (x = -2), B2's rear block's south face (z = 39).
const brackets = [
  ...[3, 7, 11, 15, 19, 23, 27, 30.5].map((x) => ({ asset: 'catwalk/bracket', at: [x, DECK, 28], yaw: 180 * DEG })),
  ...[29.5, 33.5].map((z) => ({ asset: 'catwalk/bracket', at: [-2, DECK, z], yaw: 90 * DEG })),
  ...[-16, -12, -8, -4, 0].map((x) => ({ asset: 'catwalk/bracket', at: [x, DECK, 39], yaw: 180 * DEG })),
]

// Lamp masts on the edges: [x, z, yaw (so +Z points in over the deck), sign].
const masts = [
  [31.5, -15, -90 * DEG, 'neon.pink'], [31.5, -3, -90 * DEG, null], [31.5, 9, -90 * DEG, 'neon.amber'], [31.5, 21, -90 * DEG, null],
  [29, -9, 90 * DEG, null], [29, 15, 90 * DEG, 'neon.green'],
  [25, 25.5, 0, null], [17, 25.5, 0, 'neon.magenta'], [9, 25.5, 0, null], [1.5, 25.5, 0, null],
  [24, 1.25, 180 * DEG, null], [12, 1.25, 180 * DEG, 'neon.amber'], [18, -1.25, 0, null],
  [-5, 36.5, 0, null], [-13, 36.5, 0, null],
  // On the balcony's rim, north, east and south of the Root (+X is west).
  [0, 6.5, 180 * DEG, null], [-6.5, 0, 90 * DEG, 'neon.cyan'], [0, -6.5, 0, null],
]
// Planter troughs hung outside the railing, vines spilling down: [x, z, yaw
// (as for masts), hang]. Over a lane (the market lane west of the market
// run, the alley's terrace south of k-terrace) the vines stop at 1.4 m, so
// they stay above 4.5 m; over the void, the court and the market's stalls
// they hang longer.
const planters = [
  [29.75, -22, 0, 2], // the landing, over the void: the first green on the way up
  [31.5, -9, -90 * DEG, 1.4], [29, 19, 90 * DEG, 2],
  [21, 25.5, 0, 1.4], [5, 25.5, 0, 1.4],
  // On the balcony's rim, on the far side from the spur, either side of the
  // cyan sign.
  ...[0.75, 1.25].map((t) => {
    const a = t * Math.PI
    return [6.5 * Math.cos(a), 6.5 * Math.sin(a), Math.atan2(-Math.cos(a), -Math.sin(a)), 2]
  }),
]

const mastTop = ([x, z, yaw]) => [x - 0.1 * Math.sin(yaw), DECK + MAST_TOP, z - 0.1 * Math.cos(yaw)]

// Cables between mast tops, in chains along the runs.
const chains = [[0, 1, 2, 3, 6, 7, 8, 9], [10, 11], [13, 14]]
const cables = chains.flatMap((chain) => chain.slice(1).map((to, i) => {
  const a = mastTop(masts[chain[i]])
  const b = mastTop(masts[to])
  return { asset: 'kit/cable', at: a, params: { to: b.map((v, k) => v - a[k]), sag: 0.6, count: 2 }, seed: chain[i] }
}))

export default {
  replaces: ['k-r1-landing', 'k-market', 'k-terrace', 'k-alley', 'k-yard', 'k-spur', 'root-balcony', 'r1', 'k-roof-stairs'],
  placements: [
    ...decks,
    { asset: 'catwalk/balcony', at: [0, DECK, 0], params: { gap: 2.5 } },
    // R1: 6 m up in 15 m toward +X (west), +X of the asset (its neon side)
    // to the south, over the void.
    { asset: 'catwalk/ramp', at: [13, 0, -20.5], yaw: 90 * DEG },
    // The roof stairs climb east (yaw -90 degrees); the asset's left (+X)
    // is then north, against B2's rear block, so the solid side is there
    // and the railing is on the yard's side.
    {
      asset: 'kit/stairs',
      at: [-18, DECK, 37.75],
      yaw: -90 * DEG,
      params: { rise: 3, run: 6, width: 2.5, foundation: 0.25, sides: 'left', railings: 'right', material: 'metal.galvanised', wall: 'concrete.pale', rail: 'paint.yellow' },
    },
    ...portals,
    ...brackets,
    ...masts.map(([x, z, yaw, sign], i) => ({ asset: 'catwalk/mast', at: [x, DECK, z], yaw, params: { sign }, seed: i })),
    // A mast on the plaza at R1's foot, on its north (plaza) side, its lamp
    // over the bottom of the ramp and its sign in the loop's cyan: the way
    // up, marked from the court by day and lit at night.
    { asset: 'catwalk/mast', at: [13.5, 0, -19], yaw: 180 * DEG, params: { sign: 'neon.cyan' }, seed: 30 },
    ...cables,
    ...planters.map(([x, z, yaw, hang], i) => ({ asset: 'catwalk/planter', at: [x, DECK, z], yaw, params: { hang }, seed: 40 + i })),
  ],
  points: {
    'catwalk-stairs-head': { x: -24, y: 9, z: 37.75 },
    'catwalk-balcony-north': { x: 0, y: 6, z: 5.25 },
    'catwalk-spur-middle': { x: 17, y: 6, z: 0 },
  },
  cameraViews: [
    // From the top of R1 north along the market run: the lane on the left,
    // the Root on the right, the loop running away under its masts.
    { name: 'catwalk-market-run', position: [30.5, 9, -24], target: [28, 6, 4] },
    // From the court's south-west steps up at the spur and the balcony.
    { name: 'catwalk-from-court', position: [18, 2, -14], target: [10, 6, 0] },
    // Along the terrace, B1's face on the left, the trench below on the right.
    { name: 'catwalk-terrace', position: [33, 9.5, 23], target: [6, 6, 28] },
    // From the court's far side up at the balcony: the ring on its struts,
    // its planters' vines, the spur and the market run behind.
    { name: 'catwalk-balcony-from-court', position: [-14, 3, -12], target: [-3, 6, 0] },
  ],
}
