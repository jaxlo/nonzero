// Fragment B3 of the Sump. Zones of scenes/sump.blockout.js:
//   B3, hab block: a podium with the roof garden and a tower behind it; R2,
//   ramp from the terrace up to the roof garden
//
// Greybox placements this fragment may replace (and only these):
//   b3-podium, b3-landing, b3-tower, r2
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
// What is here (assets/hab/; each file's header has the detail):
//   hab/podium  b3-podium: x -49..-24, z 31..41, the garden floor at +9 on
//               columns; service door into the pocket yard, shutter in the
//               nook west of R2's foot, a corbel under the catwalk stairs
//   hab/r2      r2 and b3-landing as one walk: 18 m of 26.6 degree ramp
//               from [-27, 0, 29.5] east to the landing wing at x -49..-45,
//               level with the garden; railing (and a collision wall) on the
//               south side
//   hab/tower   b3-tower: x -49..-24, z 41..48, 32 m, facing south
//   hab/sign    the big vertical sign on the tower's south face, seen from
//               the whole plaza, 6.5 m over the garden walk
// Every walking surface is at the blockout's height: the ramp, the landing
// and the podium's roof (+9). The roof's railings and everything on it are
// the garden's (fragment G); the stairs onto its west edge are the
// catwalk's (fragment K).

const DEG = Math.PI / 180

// b3-tower's centre, and the tower's sign column (hab/tower, SIGN_X = -9,
// turned by 180 degrees so local x is world -x).
const TOWER = { x: -36.5, z: 44.5, front: 41 }
const SIGN_X = TOWER.x + 9

export default {
  replaces: ['b3-podium', 'b3-landing', 'b3-tower', 'r2'],
  placements: [
    { asset: 'hab/podium', at: [-36.5, 0, 36], yaw: 0, seed: 3 },
    { asset: 'hab/r2', at: [-27, 0, 29.5], yaw: -90 * DEG },
    // A sign on R2's south side, in the panel east of the shutter, facing
    // the terrace and the plaza: the side's one strong light.
    { asset: 'kit/neon-sign', at: [-40.5, 3, 28.25], yaw: 180 * DEG, seed: 21, params: { width: 2, height: 1.5, glow: 'neon.amber', accent: 'neon.magenta', lines: 3 } },
    { asset: 'hab/tower', at: [TOWER.x, 0, TOWER.z], yaw: 180 * DEG, seed: 7 },
    { asset: 'hab/sign', at: [SIGN_X, 15.5, TOWER.front], yaw: 180 * DEG, seed: 5 },
    // Small signs over the two service doors, inside the wall's set-back.
    { asset: 'kit/neon-sign', at: [-26, 3.75, 31.5], yaw: 180 * DEG, seed: 2, params: { width: 1.5, height: 0.75, glow: 'neon.cyan' } },
    { asset: 'kit/neon-sign', at: [-24.5, 3.75, 38.75], yaw: 90 * DEG, seed: 4, params: { width: 1.5, height: 0.75, glow: 'neon.amber', lines: 1 } },
  ],
  points: {
    'hab-yard-door': { x: -23, y: 0, z: 38.75 },
    'hab-nook-door': { x: -26, y: 0, z: 29 },
    'hab-landing': { x: -47, y: 9, z: 29.5 },
  },
  cameraViews: [
    // From the east side of the court: R2 climbing to the green edge of the
    // podium, the tower and its sign closing the view.
    { name: 'hab-from-court', position: [-14, 4, 6], target: [-36, 12, 38] },
    // On the terrace at the ramp's foot, looking up it to the landing.
    { name: 'hab-r2-foot', position: [-21, 3.5, 24.5], target: [-44, 8, 30.5] },
    // The sign at night: from the depot apron, looking up at the tower.
    { name: 'hab-sign', position: [-25, 5, -5], target: [-29, 20, 41] },
  ],
}
