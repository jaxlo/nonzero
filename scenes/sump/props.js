// Fragment 'props' of the Sump: every prop the blockout lists (its `props`),
// each placed as the asset 'props/<kind>' from assets/props/, plus the small
// dressing the plaza needs between them: benches, bins, pallet stacks,
// utility cabinets and puddles.
//
// It replaces no greybox volume; it owns no zone. The blockout's props keep
// their positions and yaws exactly (the blockout's checks were proved on
// them); this file only chooses each one's params and seed:
//   stall       a seed each; three of the twelve are shut;
//   kei-truck   the one in the market (x > 0) is the stall conversion;
//   ac-unit     units above the ground are hung on wall brackets;
//   lamp-post   the pocket yard's lamp is the dim one the brief asks for;
//   others      a seed each, so no two neighbours repeat.
//
// The extra dressing stays out of the blockout's `lane` volumes and off the
// routes: benches and bins on the overlook and round the court's corners,
// pallets at the market's south end and in the depot, cabinets against
// walls, and puddles (which nobody collides with) in the trench, the lanes
// and the court. Benches face what is worth looking at: the void from the
// overlook, the Root from the court.
//
// The contract (docs/authoring.md, section 7; src/bake/greybox.js):
//   replaces     names of greybox placements this fragment builds itself
//   placements   [{ asset, at: [x, y, z], yaw, params, seed }] in world space
//   points       { name: { x, y, z } }, added to the scene's named points
//   cameraViews  [{ name, position, target }], added to the scene's views

import { sump } from '../sump.blockout.js'

const DEG = Math.PI / 180

// The params of one blockout prop, from its kind, place and index.
function paramsFor(kind, [x, y, z], index) {
  if (kind === 'stall') return { shut: index % 4 === 2 }
  if (kind === 'kei-truck') return { stall: x > 0 }
  if (kind === 'ac-unit') return { mount: y > 0 ? 'wall' : 'ground' }
  if (kind === 'lamp-post') return { dim: x === -20 && z === 30 }
  return {}
}

const kindCount = {}
const blockoutProps = sump.props.map(({ kind, position, yaw }) => {
  const index = (kindCount[kind] = (kindCount[kind] ?? -1) + 1)
  return { asset: `props/${kind}`, at: position, yaw, params: paramsFor(kind, position, index), seed: 101 + index * 7 }
})

const place = (asset, at, yaw, seed, params = {}) => ({ asset: `props/${asset}`, at, yaw, params, seed })

const dressing = [
  // Overlook: benches facing the void, a bin by the end ones. The stretch
  // round x = 0 stays clear (the Root's axis).
  place('bench', [-15, 0, -20.6], 180 * DEG, 1),
  place('bench', [-25, 0, -20.6], 180 * DEG, 2),
  place('bench', [-35, 0, -20.6], 180 * DEG, 3),
  place('bin', [-12.75, 0, -21.1], 180 * DEG, 4),
  place('bin', [-37.25, 0, -21.1], 180 * DEG, 5),

  // Round the court: a bench beside each planter's inner side, facing the
  // Root, between the court's top step and the service lane.
  place('bench', [8.75, 0, -12.6], 0, 6),
  place('bench', [-8.75, 0, -12.6], 0, 7),
  place('bench', [8.75, 0, 12.6], 180 * DEG, 8),
  place('bench', [-8.75, 0, 12.6], 180 * DEG, 9),
  place('bin', [6.9, 0, -12.7], 0, 10),
  place('bin', [-6.9, 0, 12.7], 180 * DEG, 11),

  // Market: a bin by the north vending machine, a cabinet on the west wall
  // between the last stall and the machine, pallets at the south end.
  place('bin', [38.6, 0, 16.3], -90 * DEG, 12),
  place('junction-box', [38.75, 0, 13.9], -90 * DEG, 13),
  place('pallet-stack', [38.1, 0, -15.4], -90 * DEG, 14),

  // Depot: pallets in the apron's corners, a cabinet on the shed's face.
  place('pallet-stack', [-38.5, 0, 11.5], 90 * DEG, 15),
  place('pallet-stack', [-38.5, 0, -11], 90 * DEG, 16, { pallets: 4 }),
  place('junction-box', [-40.75, 0, 10.75], 90 * DEG, 17),

  // Pocket yard: a cabinet on the yard's south wall, a bin by the shrine.
  place('junction-box', [-17, 0, 29.25], 0, 18),
  place('bin', [-23.4, 0, 37], 90 * DEG, 19),

  // Puddles: the trench floor, the service lanes, the court, the alley.
  place('puddle', [-20, -3, 21], 0, 20, { width: 3, depth: 2, material: 'asphalt.wet' }),
  place('puddle', [11, -3, 20.5], 0, 21, { width: 2.5, depth: 1.5, material: 'asphalt.wet' }),
  place('puddle', [-38, -3, 21.5], 0, 22, { width: 2, depth: 2.5, material: 'asphalt.wet' }),
  place('puddle', [16, 0, -6], 0, 23, { width: 1.6, depth: 2.5 }),
  place('puddle', [-16, 0, 9], 0, 24, { width: 2, depth: 3 }),
  place('puddle', [5, 0, -16], 0, 25, { width: 3, depth: 1.5 }),
  place('puddle', [5, -1, -5.5], 0, 26, { width: 2, depth: 1.2 }),
  place('puddle', [-30, 0, 26], 0, 27, { width: 2.5, depth: 1.5 }),
  place('puddle', [-9, 0, 37], 0, 28, { width: 2, depth: 1.5 }),
  place('puddle', [34, 0, -6], 0, 29, { width: 1.2, depth: 2 }),
  place('puddle', [-31, 0, -2], 0, 30, { width: 2.5, depth: 2 }),
]

export default {
  replaces: [],
  placements: [...blockoutProps, ...dressing],
  points: {
    'props-overlook-bench': { x: -25, y: 0, z: -19.5 },
  },
  cameraViews: [
    { name: 'props-market-stalls', position: [34, 2.6, -16], target: [35, 1.2, -2] },
    { name: 'props-overlook-benches', position: [-19, 3, -14], target: [-26, 0.5, -21] },
    { name: 'props-court-corner', position: [3, 2, -6], target: [11.5, 1, -12] },
  ],
}
