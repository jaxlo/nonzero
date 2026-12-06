// Fragment D of the Sump. Zones of scenes/sump.blockout.js:
//   D, cart depot
//
// Greybox placements this fragment may replace (and only these):
//   depot-shed, depot-bed-north, depot-bed-south
// Air in these zones that must stay clear (lanes) or is reserved for dressing:
//   depot-apron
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
// THE DEPOT, as built here (assets/depot/). Remember +X is WEST in the Sump:
// the shed stands against the east wall at x -49..-41, its front facing west
// over the 15 m apron (x -41..-26) toward the two planting beds and the 4 m
// gate between them on the Root's east-west axis (z = 0).
//
//   - depot/shed replaces the greybox block, turned with yaw 90 degrees so
//     its front (+Z) faces west. Its roller door is at z = 0; its conduits
//     drop to the three charging posts at z 2.5, 5.5 and 8.5 (the shed's
//     `drops`, in its own x, which is minus the world's z).
//   - three charging bays painted in front of the shed (z 2.5..11.5), a post
//     at the head of each. The blockout's two golf carts stand in the first
//     two (the props fragment places them, at z 4 and z 7); the third bay is
//     empty, its post lit cyan for "free", and a third cart is parked askew
//     out on the apron, as a working yard would leave one.
//   - a hazard band across the roller door's threshold, and two dashed lines
//     marking the walk from the gate to the door, so the axis reads on the
//     ground as well as in the eye line.
//   - loaded pallets in loose groups with the blockout's crates (the props
//     fragment places those), every gap at least 1.5 m so the yard can be
//     crossed at a run.
//   - a cyan sign over the roller door, a pink blade sign by the side door,
//     and a cable bundle from the shed's roof to the lamp post.
//   - the apron's own light, so the yard is not a dark slab at night: a
//     large magenta sign on the shed's upper floor south of the door, a lit
//     strip along the wall over the charging bays, and two more loaded
//     pallets and two puddles out on the open floor between the beds, which
//     was a bare 12 x 18 m stretch (the critics' "flat, empty grey apron").
//   - the two planting beds (depot/planting-bed) replace the greybox beds at
//     the same size, 1 m tall.
//
// The golf cart and the kei truck are built in this group too
// (depot/golf-cart, depot/kei-truck), with the footprints of the blockout's
// prop kinds. The blockout's own carts and truck are placed by the props
// fragment as props/golf-cart and props/kei-truck; those files can simply
// re-export these (see the report of the depot's author).

const DEG = Math.PI / 180
const WEST = 90 * DEG // yaw that turns an asset's front (+Z) to face west (+X)
const SHED_FRONT = -41 // world x of the shed's west face

export default {
  replaces: ['depot-shed', 'depot-bed-north', 'depot-bed-south'],

  placements: [
    { asset: 'depot/shed', at: [-45, 0, 0], yaw: WEST, seed: 4 },
    { asset: 'depot/planting-bed', at: [-22.5, 0, 8], yaw: 0, seed: 1, params: { bloom: 'flower.pink' } },
    { asset: 'depot/planting-bed', at: [-22.5, 0, -8], yaw: 0, seed: 2, params: { bloom: 'flower.orange' } },

    // The charging bays: paint, and a post at the head of each, against the
    // shed's plinth (the post is 0.4 m deep, its centre 0.2 m off the wall).
    { asset: 'depot/floor-markings', at: [SHED_FRONT + 1.75, 0, 7], yaw: WEST, params: { kind: 'bays', bays: 3, spacing: 3, length: 3.5 } },
    { asset: 'depot/charging-post', at: [SHED_FRONT + 0.2, 0, 2.5], yaw: WEST, params: { status: 'charging' } },
    { asset: 'depot/charging-post', at: [SHED_FRONT + 0.2, 0, 5.5], yaw: WEST, params: { status: 'charging' } },
    { asset: 'depot/charging-post', at: [SHED_FRONT + 0.2, 0, 8.5], yaw: WEST, params: { status: 'free' } },
    // A small lit plate on the wall over each post, in the post's colour,
    // so the bays read from across the apron (the posts' own lights are
    // small at that distance).
    ...[[2.5, 'neon.green'], [5.5, 'neon.green'], [8.5, 'neon.cyan']].map(([z, glow], i) => ({
      asset: 'kit/neon-sign', at: [SHED_FRONT + 0.25, 2.5, z], yaw: WEST, seed: 20 + i, params: { width: 0.75, height: 0.4, glow, lines: 1 },
    })),
    // The third cart, left out on the apron.
    { asset: 'depot/golf-cart', at: [-35.5, 0, 12], yaw: 115 * DEG, params: { body: 'paint.white', roof: 'plastic.yellow', cargo: false } },

    // The threshold of the roller door and the walk from the gate.
    { asset: 'depot/floor-markings', at: [SHED_FRONT + 0.5, 0, 0], yaw: WEST, params: { kind: 'hazard', length: 5, width: 1 } },
    { asset: 'depot/floor-markings', at: [-31.5, 0, 2.5], yaw: WEST, params: { kind: 'dashes', length: 17 } },
    { asset: 'depot/floor-markings', at: [-31.5, 0, -2.5], yaw: WEST, params: { kind: 'dashes', length: 17 } },

    // Loaded pallets. South group, around the blockout's crates at
    // (-30, -8), (-31.5, -8.5), (-29.5, -5.5) and (-36, -10).
    { asset: 'depot/pallet-stack', at: [-33.5, 0, -11.5], yaw: 0, seed: 1, params: { load: 'sacks' } },
    { asset: 'depot/pallet-stack', at: [-27.5, 0, -10.5], yaw: 10 * DEG, seed: 2, params: { load: 'wrapped' } },
    { asset: 'depot/pallet-stack', at: [-38.5, 0, -12.5], yaw: WEST, seed: 3, params: { load: 'drums' } },
    { asset: 'depot/pallet-stack', at: [-40.25, 0, -12.75], yaw: WEST, seed: 4, params: { load: 'crates' } },
    // North group, with the crates at (-33, 8), (-34.5, 9) and (-29, 6).
    { asset: 'depot/pallet-stack', at: [-31, 0, 10.5], yaw: -5 * DEG, seed: 5, params: { load: 'crates' } },
    { asset: 'depot/pallet-stack', at: [-29, 0, 12.5], yaw: 0, seed: 6, params: { load: 'sacks' } },

    // Light and signs. The shed's ribs stand out to x = -41.
    { asset: 'kit/neon-sign', at: [SHED_FRONT, 5.5, 0], yaw: WEST, seed: 7, params: { width: 3, height: 1, glow: 'neon.cyan', accent: 'neon.white', lines: 2 } },
    { asset: 'kit/neon-sign', at: [SHED_FRONT, 3.25, -11.25], yaw: WEST, seed: 8, params: { width: 0.75, height: 1, glow: 'neon.pink', blade: true, lines: 3 } },
    { asset: 'kit/cable', at: [SHED_FRONT, 6.75, 10], seed: 9, params: { to: [14.5, -1.75, 1.5], sag: 0.8, count: 3 } },
    { asset: 'kit/neon-sign', at: [SHED_FRONT, 5.5, -6.5], yaw: WEST, seed: 10, params: { width: 4, height: 1.25, glow: 'neon.magenta', accent: 'neon.amber', lines: 2 } },
    // The lit strip over the bays (z 2.5..11.5), above the posts' plates.
    { asset: 'kit/neon-sign', at: [SHED_FRONT, 3.5, 7], yaw: WEST, seed: 11, params: { width: 9.5, height: 0.3, glow: 'neon.cyan', lines: 0 } },

    // Clutter out on the apron, off the walk between the dashed lines
    // (z -2.5..2.5) and at least 1.5 m from the crates and bays.
    { asset: 'depot/pallet-stack', at: [-33.5, 0, -5], yaw: 20 * DEG, seed: 12, params: { load: 'drums' } },
    { asset: 'depot/pallet-stack', at: [-33, 0, 4.5], yaw: -10 * DEG, seed: 13, params: { load: 'wrapped' } },
    { asset: 'props/puddle', at: [-29, 0, 0.5], yaw: 0, seed: 14, params: { width: 2.5, depth: 1.5 } },
    { asset: 'props/puddle', at: [-37, 0, -6], yaw: 30 * DEG, seed: 15, params: { width: 1.75, depth: 1.25 } },
  ],

  points: {
    'depot-bays': { x: -37, y: 0, z: 7 },
    'depot-gate': { x: -22.5, y: 0, z: 0 },
  },

  cameraViews: [
    // From the court side of the gate, down the axis to the roller door.
    { name: 'depot-from-gate', position: [-16, 3.5, -1.5], target: [-41, 2.5, 0] },
    // Over the south pallets toward the charging bays and the door.
    { name: 'depot-bays-view', position: [-29, 4, -9], target: [-40, 1.5, 5] },
    // From the north, high over the end of the trench: the whole yard, the
    // bays and the parked cart in front, the door and the truck beyond.
    { name: 'depot-from-north', position: [-27, 5, 22], target: [-40, 0, 0] },
  ],
}
