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
// A name that is taken, or a replace outside this fragment's zones, stops the
// bake with the reason. scenes/sump.js composes all the fragments.

export default {
  replaces: [],
  placements: [],
  points: {},
  cameraViews: [],
}
