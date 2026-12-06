// Fragment A1P of the Sump. Zones of scenes/sump.blockout.js:
//   A1, the alley: trench-side terrace, then a dog-leg north and east; P,
//   pocket yard, a dead end with a vending-machine shrine
//
// Greybox placements this fragment may replace (and only these):
//   yard-wall-south, yard-wall-east
// Air in these zones that must stay clear (lanes) or is reserved for dressing:
//   a1-terrace, a1-leg-north, a1-leg-east, pocket-yard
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
// WHAT IS WHERE (+X is WEST in the Sump; every number below is from the
// blockout's volumes):
//
//   north leg   lane x -2..1.5, z 28..39, with a 0.5 m strip for clutter
//               along B1's east face (x = 2). B2's front block is the other
//               wall (x = -2) and the catwalk k-alley runs above that side
//               at +6 m (x -2..0.5). It ends at the south face of B2's rear
//               block (z = 39), where the ladder to nowhere hangs at x = 1.
//   east leg    lane x -14..1.5, z 35..38.5, strip along the rear block's
//               south face (z = 39), under the catwalk k-yard (z 36.5..39,
//               +6 m). B2's front block's north face (z = 35) is the other
//               wall.
//   yard        x -24..-14, z 29..39: the yard wall on the south (z 28..29)
//               and the short piece on the east (x -25..-24, z 29..31), the
//               podium (x = -24) with the shrine, B2's rear block on the
//               north, the catwalk stairs climbing east overhead.
//
// The rules that shaped the placements (docs/authoring.md section 9):
// nothing stands, hangs or collides in a lane below 4.5 m, so over the
// lanes everything is above 4.5 m and only the 0.5 m strips carry things
// at ground level; vines on a wall the catwalk runs along stop above the
// head of a player on the deck (8.5 m); the yard is a prop area, so the
// shrine, the wet ground and the yard wall's vines may come down to it.

const DEG = Math.PI / 180

// The four ways a thing on a wall can face (yaw turns +Z toward +X).
const FACING = { north: 0, south: Math.PI, west: 90 * DEG, east: -90 * DEG }

export default {
  replaces: ['yard-wall-south', 'yard-wall-east'],

  placements: [
    // --- P: the yard -----------------------------------------------------
    // The yard wall, as in the greybox: 11 m on the south, 2 m on the east,
    // 8 m tall, both fronts facing into the yard.
    { asset: 'alley/yard-wall', at: [-19.5, 0, 28.5], yaw: FACING.north, params: { length: 11 }, seed: 1 },
    { asset: 'alley/yard-wall', at: [-24.5, 0, 30], yaw: FACING.west, params: { length: 2 }, seed: 2 },
    // The shrine round the three vending machines on the podium wall
    // (the machines are the props fragment's, at x -23.6, z 33 to 35.4).
    { asset: 'alley/vending-shrine', at: [-23.4, 0, 34.2], yaw: FACING.west, seed: 3 },
    // Puddle-dark ground over the whole yard. Turned so its two moss
    // strips lie along the yard wall and the rear block; unturned, one ran
    // across the yard's open side.
    { asset: 'alley/wet-ground', at: [-19, 0, 34], yaw: FACING.west, params: { width: 9.5, depth: 9.5, puddles: 6 }, seed: 4 },
    // Vines over the yard wall: down to 1 m on the yard side, which is a
    // prop area; on the terrace side they stop at 4.5 m, over the lane.
    { asset: 'alley/vine-curtain', at: [-18.5, 1, 29.3], yaw: FACING.north, params: { width: 3.5, height: 7.25 }, seed: 5 },
    { asset: 'alley/vine-curtain', at: [-22, 4.5, 27.7], yaw: FACING.south, params: { width: 4, height: 3.75 }, seed: 6 },
    // Green spilling over the podium's edge from the roof garden above and
    // crowning the shrine, stopping just over its canopy (3 m).
    { asset: 'alley/vine-curtain', at: [-24, 3.25, 34.2], yaw: FACING.west, params: { width: 4.5, height: 5.75 }, seed: 33 },
    // Pipes along the podium above the shrine, to the stairs.
    { asset: 'kit/pipe-run', at: [-24, 3.75, 38.75], yaw: FACING.west, params: { length: 7.25, pipes: 2, radius: 0.08 }, seed: 7 },
    // One cable over the yard from the top of the wall to the rear block.
    { asset: 'kit/cable', at: [-17, 7.75, 29], params: { to: [-1, 3, 10], sag: 0.8, count: 2 }, seed: 8 },

    // --- A1: the north leg -----------------------------------------------
    // The ladder that goes nowhere, on the wall that closes the leg.
    { asset: 'alley/ladder', at: [1, 0, 39], yaw: FACING.south, seed: 9 },
    // Pipes on B1's wall, in the strip: a run at head height, one higher
    // up, and a pair of risers at the north end.
    { asset: 'kit/pipe-run', at: [2, 1.5, 28.5], yaw: FACING.east, params: { length: 10, pipes: 3 }, seed: 10 },
    { asset: 'kit/pipe-run', at: [2, 4.75, 28.5], yaw: FACING.east, params: { length: 10, pipes: 2, radius: 0.07 }, seed: 11 },
    { asset: 'kit/pipe-run', at: [2, 0, 37.75], yaw: FACING.east, params: { length: 16, pipes: 2, vertical: true, radius: 0.09 }, seed: 12 },
    // Vines down B1's wall: inside the strip they may reach the ground.
    { asset: 'alley/vine-curtain', at: [2, 1.5, 33.75], yaw: FACING.east, params: { width: 3.5, height: 14 }, seed: 13 },
    // And high on B2's wall, above the catwalk that runs along it.
    { asset: 'alley/vine-curtain', at: [-2, 8.5, 31], yaw: FACING.west, params: { width: 4, height: 10 }, seed: 14 },
    // More units hung high on both walls, above the catwalk's headroom.
    { asset: 'props/ac-unit', at: [1.75, 10.5, 34], yaw: FACING.east, seed: 15 },
    { asset: 'props/ac-unit', at: [1.75, 13, 30], yaw: FACING.east, seed: 16 },
    { asset: 'props/ac-unit', at: [-1.75, 9.5, 29.5], yaw: FACING.west, seed: 17 },
    { asset: 'props/ac-unit', at: [-1.75, 12.5, 33], yaw: FACING.west, seed: 18 },
    // A blade sign on B1 at the mouth, read from the court, above the lane.
    { asset: 'kit/neon-sign', at: [2, 5.5, 29.25], yaw: FACING.east, params: { width: 0.8, height: 1.4, glow: 'neon.cyan', lines: 3, blade: true }, seed: 19 },
    // A tall magenta sign high on B2 at the mouth, seen from the court.
    { asset: 'kit/neon-sign', at: [-2, 9.5, 31.5], yaw: FACING.west, params: { width: 0.75, height: 2, glow: 'neon.magenta', lines: 4 }, seed: 32 },
    // Cables strung between B1 and B2, far above the catwalk.
    { asset: 'kit/cable', at: [2, 11, 30], params: { to: [-4, -0.25, 2], sag: 0.6, count: 3 }, seed: 20 },
    { asset: 'kit/cable', at: [2, 13.5, 35], params: { to: [-4, 0.5, -2], sag: 0.5, count: 2 }, seed: 21 },
    // Wet ground the leg's length between B1 and the front block, strip
    // included (z 28.25..35): further north the moss strip at x = -2 would
    // run across the open floor of the bend.
    { asset: 'alley/wet-ground', at: [0, 0, 31.625], params: { width: 4, depth: 6.75, puddles: 3 }, seed: 22 },

    // --- A1: the east leg ------------------------------------------------
    // Pipes in the strip on the rear block's wall, under the catwalk, and a
    // pair high on the front block's north face, above the lane. The low run
    // starts at x = -2: east of that, z 38.5..39 is the end of the north
    // leg's lane, not a strip.
    { asset: 'kit/pipe-run', at: [-2, 1.25, 39], yaw: FACING.south, params: { length: 11.5, pipes: 3 }, seed: 23 },
    { asset: 'kit/pipe-run', at: [-13.5, 5, 35], yaw: FACING.north, params: { length: 11, pipes: 2, radius: 0.07 }, seed: 24 },
    // Vines down the front block's north face, stopping at 4.5 m.
    { asset: 'alley/vine-curtain', at: [-8.5, 4.5, 35], yaw: FACING.north, params: { width: 5, height: 12 }, seed: 25 },
    { asset: 'props/ac-unit', at: [-4, 7.5, 35.25], yaw: FACING.north, seed: 26 },
    { asset: 'props/ac-unit', at: [-12.5, 8, 35.25], yaw: FACING.north, seed: 27 },
    // Signs at the bend, under the catwalk but above the lane: they pull
    // the eye round the corner.
    { asset: 'kit/neon-sign', at: [-0.5, 5, 39], yaw: FACING.south, params: { width: 1.25, height: 0.5, glow: 'neon.amber', lines: 1 }, seed: 28 },
    { asset: 'kit/neon-sign', at: [-6.5, 5.75, 35], yaw: FACING.north, params: { width: 2, height: 0.625, glow: 'neon.pink' }, seed: 29 },
    { asset: 'kit/cable', at: [-5, 12, 35], params: { to: [-1, 0, 4], sag: 0.5, count: 3 }, seed: 30 },
    // Wet ground from the bend (x = -2) to the yard, its moss strips along
    // the two walls (z 35 and 39).
    { asset: 'alley/wet-ground', at: [-7.75, 0, 37], yaw: FACING.west, params: { width: 4, depth: 11.5, puddles: 5, drain: false }, seed: 31 },
  ],

  points: {
    'alley-ladder-foot': { x: 1, y: 0, z: 38 },
    'alley-bend': { x: -0.25, y: 0, z: 36.75 },
    'alley-shrine-step': { x: -22.4, y: 0, z: 34.2 },
  },

  cameraViews: [
    // The shrine from the middle of the yard, at a player's eye height.
    { name: 'alley-shrine', position: [-16.5, 2.5, 35.5], target: [-23.5, 1.5, 34.2] },
    // Up the north leg from its mouth: the ladder, the pipes, the vines.
    { name: 'alley-north-leg', position: [-0.5, 2.5, 28.5], target: [0.75, 8, 39] },
    // The yard from above its open side: the shrine, the wall, the vines.
    { name: 'alley-yard-above', position: [-14, 6.5, 33], target: [-23.5, 1.5, 34.5] },
  ],

  // The ladder that goes nowhere is climbable (design.md D28), from the lane
  // (its missing bottom metre is no obstacle to the climb) to the sill of
  // the bricked-up doorway at 9 m, where there is nothing to step onto: you
  // hang at the top, look at the bricks, and climb back down or let go. Its
  // rails stand 0.22 m off the wall at z = 39 (alley/ladder), and a climber
  // faces the wall, north. `nowhere: true` tells the bake there is no floor
  // at the top to check (src/bake/scene.js, checkLadders); `height` is then
  // the top of the rails.
  ladders: [
    { name: 'alley-ladder', at: [1, 0, 38.78], yaw: FACING.north, width: 0.8, height: 9, nowhere: true },
  ],
}
