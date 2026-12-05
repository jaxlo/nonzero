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

export default {
  replaces: [],
  placements: [],
  points: {},
  cameraViews: [],
}
