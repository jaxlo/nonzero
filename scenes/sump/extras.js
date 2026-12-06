// Fragment 'extras' of the Sump: the assets no other fragment placed
// (design.md, "Unused assets placed"), each put where it makes sense in its
// zone. It replaces no greybox volume and owns no zone, like 'props'.
//
//   kiosk            the demo kiosk closes the market's south end, its door
//                    facing up the lane, in the dead corner between the
//                    catwalk's portal, the west wall and the overlook
//                    railing. 4 m deep instead of 5, so the walk between its
//                    front and the lane's south lamp stays 1.5 m wide.
//   depot/kei-truck  the depot's own truck (the blockout's is the props
//                    stub), parked along the strip between the apron and
//                    the trench, nose to the shed, 2 m clear on both sides.
//   kit/shell        a one-storey lock-up shop in the corner between the
//                    shed's south end and the basin wall, its shop front
//                    facing the overlook. One storey with a low parapet so
//                    the cyan sign on the basin wall (4.1 m up) shows over it,
//                    and an amber name board (kit/neon-sign) over the opening.
//   kit/catwalk      a maintenance gallery 3 m up along the shed's front,
//                    south of the roller door; nobody reaches it, it is
//                    dressing. Its underside is 2.75 m up, over the narrow
//                    gap between the shed and the parked props truck.
//   kit/low-wall     the gallery's two posts: a 0.5 m length of low wall,
//                    2.75 m tall, is a square post with a cap (the catwalk
//                    module leaves supports to whoever places it).
//   lamp-post        the demo lamp lights the shop's corner, by the depot's
//                    walk to the overlook ...
//   cable            ... and a cable strung to it from the shop's parapet.
//   boulder          two, on the overlook: one between the end bench and the
//                    planter at its east end, one between the lamp and the
//                    telescope west of the Root's axis.
//
// What was checked (design.md, "Unused assets placed", As implemented): no
// placement enters a `lane` volume of scenes/sump.blockout.js, every walk
// past one keeps at least 1.5 m, and the bake's scene checks pass.
//
// Triangles are tight: the Sump drew 292 482 of its 300 000 before this
// fragment, so the boulders are smaller than the default (size 1 instead of
// 1.6: about 300 triangles each instead of 900), and each asset is placed
// once.
//
// The contract (docs/authoring.md, section 7; src/bake/greybox.js):
//   replaces     names of greybox placements this fragment builds itself
//   placements   [{ asset, at: [x, y, z], yaw, params, seed }] in world space
//   points       { name: { x, y, z } }, added to the scene's named points
//   cameraViews  [{ name, position, target }], added to the scene's views

const DEG = Math.PI / 180

const GALLERY = { x: -40.25, y: 3, from: -2.75, length: 7.5 } // along the shed's front (x -41), southward
const SHOP = { x: -46, z: -16.25, width: 6, depth: 3 } // against the basin wall (x -49) and the shed (z -14.5)
const LAMP = [-39, 0, -16.5]
const CABLE_Y = 3.8 // just under the lamp's arm, and the top of the shop's parapet (4 m)

export default {
  replaces: [],

  placements: [
    // The market's south end. Front (+Z) faces north, up the lane.
    { asset: 'kiosk', at: [34.5, 0, -19], yaw: 0, params: { width: 6, depth: 4 } },

    // The depot's kei truck, front (+Z) turned east (-X), toward the shed.
    { asset: 'depot/kei-truck', at: [-31.75, 0, 15.25], yaw: -90 * DEG, seed: 3, params: { body: 'paint.cream', stripe: 'paint.red', cargo: 'tarp' } },

    // The lock-up shop: yaw 180 turns its shop front (+Z) south.
    { asset: 'kit/shell', at: [SHOP.x, 0, SHOP.z], yaw: 180 * DEG, seed: 5, params: { width: SHOP.width, depth: SHOP.depth, floors: 1, parapet: 0.5 } },
    // Its name board, on the 0.5 m of wall between the 3 m opening and the
    // parapet, so the blank box reads as a shop from the overlook.
    { asset: 'kit/neon-sign', at: [SHOP.x, 3.4, SHOP.z - SHOP.depth / 2], yaw: 180 * DEG, seed: 6, params: { width: 3.5, height: 0.5, glow: 'neon.amber', accent: 'neon.white', lines: 1 } },

    // The gallery: yaw 180 runs it south (-Z) from `from`. Walking that way
    // the right hand is +X, away from the shed, which is the side that gets
    // the railing.
    { asset: 'kit/catwalk', at: [GALLERY.x, GALLERY.y, GALLERY.from], yaw: 180 * DEG, params: { length: GALLERY.length, width: 1.5, railings: 'right' } },
    ...[GALLERY.from - 0.5, GALLERY.from - GALLERY.length + 0.5].map((z) => (
      { asset: 'kit/low-wall', at: [-39.75, 0, z], yaw: 0, params: { length: 0.5, height: GALLERY.y - 0.25, thickness: 0.375 } }
    )),

    { asset: 'lamp-post', at: LAMP, yaw: 90 * DEG },
    // The cable runs along +X from `at`: from the shop's west parapet to the lamp.
    { asset: 'cable', at: [SHOP.x + SHOP.width / 2, CABLE_Y, LAMP[2]], yaw: 0, params: { length: LAMP[0] - (SHOP.x + SHOP.width / 2), sag: 0.4 } },

    { asset: 'boulder', at: [-43.1, 0, -20.9], yaw: 30 * DEG, seed: 3, params: { size: 1 } },
    { asset: 'boulder', at: [-7.4, 0, -20.9], yaw: -60 * DEG, seed: 8, params: { size: 1 } },
  ],

  cameraViews: [
    // From the overlook's east end, over the boulder by the bench: the shop
    // front with its name board, and the basin wall's sign over its roof.
    { name: 'extras-shop-corner', position: [-41, 2.5, -21], target: [-46, 2, -17.5] },
    // From the market lane, south to the kiosk at its end.
    { name: 'extras-kiosk', position: [34, 2, -8], target: [34.5, 1.5, -19] },
  ],
}
