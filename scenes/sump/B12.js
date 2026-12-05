// Fragment B12 of the Sump. Zones of scenes/sump.blockout.js:
//   B1, stack housing, the backdrop; B2, tenement, in two blocks with the
//   alley between them
//
// Greybox placements this fragment may replace (and only these):
//   b1, b2-front, b2-rear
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
// What is here: the three buildings of B1 and B2 from assets/blocks/, each
// standing exactly in its greybox volume's footprint, and the neon signs on
// their faces. Every building is built facing +Z and turned 180 degrees so
// its dressed front faces south, over the terrace and the alley; each
// asset's header says which of its faces lands where.
//
//   b1        x 2..40, z 28..48    blocks/stack            (38 x 20 m, 36 m + roof clutter to 40)
//   b2-front  x -14..-2, z 28..35  blocks/tenement-front   (12 x 7 m, 18.5 m + tank to 20.5)
//   b2-rear   x -24..2, z 39..48   blocks/tenement-rear    (26 x 9 m, 25.5 m + sign to 28)
//
// What collides is each shell's plain box, the same footprint as the
// greybox block it replaces, so the alley, the terrace and the catwalk keep
// the walls the blockout's checks were proved on. Their tops are lower than
// the greybox's (36, 18.5 and 25.5 m instead of 40, 20 and 28): nobody can
// reach a roof. Nothing hung on the buildings collides.
//
// The signs: on B1's south face, tall ones between the window columns at
// 8.25 to 10.75 m, above the catwalk's railing (deck 6 m, rail 7.1 m) and
// below the full balconies; a blade sign on the tenement's south-west
// corner, sticking out over the terrace at 8.75 to 11.25 m (the lane below
// is 4.5 m tall, and the 6 m roof rule is about roofs, not a 0.8 m blade);
// a small one on B1's east wall in the alley, above the catwalk.

const DEG = Math.PI / 180
const SOUTH = 180 * DEG // a sign or building built facing +Z, turned to face -Z
const EAST = -90 * DEG

const sign = (at, yaw, seed, params) => ({ asset: 'kit/neon-sign', at, yaw, seed, params })

export default {
  replaces: ['b1', 'b2-front', 'b2-rear'],
  placements: [
    { asset: 'blocks/stack', at: [21, 0, 38], yaw: SOUTH, seed: 11 },
    { asset: 'blocks/tenement-front', at: [-8, 0, 31.5], yaw: SOUTH, seed: 21 },
    { asset: 'blocks/tenement-rear', at: [-11, 0, 43.5], yaw: SOUTH, seed: 31 },

    // B1, south face (z = 28): between window columns, which are every 3 m
    // from world x 4.5 to 37.5, so the gaps are at 6, 9, ... 36.
    sign([30, 9.5, 28], SOUTH, 1, { width: 1, height: 2.5, glow: 'neon.pink', lines: 4 }),
    sign([21, 9.5, 28], SOUTH, 2, { width: 1, height: 2.5, glow: 'neon.cyan', lines: 4 }),
    sign([15, 9.5, 28], SOUTH, 3, { width: 1, height: 2.5, glow: 'neon.amber', lines: 4 }),
    sign([6, 9.5, 28], SOUTH, 4, { width: 1, height: 2.5, glow: 'neon.lime', accent: 'neon.magenta', lines: 4 }),
    // The tenement's corner blade, over the terrace at the alley mouth.
    sign([-2.75, 10, 28], SOUTH, 5, { width: 0.8, height: 2.5, glow: 'neon.red', accent: 'neon.yellow', lines: 3, blade: true }),
    // B1's east wall in the alley's north leg (x = 2), facing east.
    sign([2, 9, 31], EAST, 6, { width: 1.25, height: 0.75, glow: 'neon.violet' }),
  ],
  points: {
    // On the catwalk in the alley, under the washing lines.
    'b12-under-washing': { x: -0.75, y: 6, z: 31 },
  },
  cameraViews: [
    // From the court's north edge: B1's whole south face, the tenement and
    // the dark slot of the alley between them.
    // (North of the catwalk spur, which crosses the picture from further south.)
    { name: 'b12-from-court', position: [18, 2.5, 4], target: [8, 16, 30] },
    // From the foot of ramp R2: the tenement's south and east faces, the
    // fire escape over the yard wall, and B1 behind.
    { name: 'b12-tenement-from-r2', position: [-24, 3, 20], target: [-6, 12, 32] },
    // Up the alley's north leg from the catwalk: washing, vines, the sign.
    { name: 'b12-alley-up', position: [-0.75, 9, 24], target: [0, 15, 36] },
    // In the pocket yard: the tenement's fire escape and the brick rear.
    { name: 'b12-yard-fire-escape', position: [-21, 3, 30], target: [-14, 10, 36] },
  ],
}
