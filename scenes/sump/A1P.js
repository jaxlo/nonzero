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

export default {
  replaces: [],
  placements: [],
  points: {},
  cameraViews: [],
}
