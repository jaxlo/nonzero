// Fragment 'props' of the Sump: every prop the blockout lists (its `props`),
// each placed as the asset 'props/<kind>' from assets/props/. Those start as
// stubs of the right footprint (assets/props/_stub.js); replace a stub's file
// with the real prop and it appears everywhere the blockout puts one.
//
// Unlike the other fragments this one is not empty: it is the props layer of
// the greybox. It replaces no greybox volume. To move, add or remove a prop,
// edit the list below rather than the blockout, or filter it.
//
// The contract (docs/authoring.md, "Fragments"; src/bake/greybox.js):
//   replaces     names of greybox placements this fragment builds itself;
//                they are left out of the scene
//   placements   [{ asset, at: [x, y, z], yaw, params, seed }] in world space
//   points       { name: { x, y, z } }, added to the scene's named points
//   cameraViews  [{ name, position, target }], added to the scene's views
// A name that is taken, or a replace outside this fragment's zones, stops the
// bake with the reason. scenes/sump.js composes all the fragments.

import { sump } from '../sump.blockout.js'

export default {
  replaces: [],
  placements: sump.props.map(({ kind, position, yaw }) => ({ asset: `props/${kind}`, at: position, yaw })),
  points: {},
  cameraViews: [],
}
