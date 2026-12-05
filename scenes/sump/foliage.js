// Fragment 'foliage' of the Sump: plants laid over every zone (vines, moss,
// trees, planting in beds and planters). It owns no greybox volume, so
// `replaces` stays empty; it only adds placements. Foliage that a player
// should not collide with sets `collision: false` on its asset module.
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
