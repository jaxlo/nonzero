// Fragment 'foliage' of the Sump: the planting that makes the plaza
// overgrown, laid over every zone from assets/foliage/ (vines hanging from
// walls and ledges, creepers climbing from wall feet, moss, weeds, ferns,
// shrubs, small trees through the paving, hanging baskets). It owns no
// greybox volume, so `replaces` stays empty; it only adds placements.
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
// WHERE THE PLANTS GO, AND THE RULES THEY KEEP
// --------------------------------------------
// Everything is placed against the blockout's faces (scenes/sump.blockout.js),
// not against any zone's finished art, so a plant stays right when a zone
// replaces its greybox with something of the same size. Remember +X is WEST.
//
// - Nothing here collides except the trunks of the small trees, and those
//   stand off every route. Foliage cannot block a walk.
// - Inside a `lane` volume (the service loop, the market lane, the alley's
//   legs, the terrace) only flat moss lies on the ground, and anything
//   hanging stops 4.5 m up. The alley's 0.5 m clutter strips are not lane:
//   creepers may climb from the ground there (zone A1's brief).
// - Over a ramp (R2 along the podium) a curtain stops 2.2 m or more above
//   the ramp's surface at every point of its width.
// - The densest planting is in the alley, the trench and around the Root,
//   as the brief asks; the market and the depot get the least, being the
//   busy and the practical places.
//
// Planters (props) and the roof garden's beds (zone G) are left to their
// owners. The grove's and the depot's raised beds are planted here, since
// they are plain blocks in the blockout.
//
// A wall-hung asset (vine-curtain, creeper, moss-mat with wall: true,
// hanging-basket) is built against the plane z = 0 facing +Z, so its yaw is
// the direction the wall's face looks: FACING below.

const DEG = Math.PI / 180

// Yaw for a plant on a face looking toward the named direction (+X is west).
const FACING = { north: 0, south: 180 * DEG, west: 90 * DEG, east: -90 * DEG }

let next = 1
const seed = () => next++

// Big curtains (over 30 m2, high on the buildings, seen from afar) are
// thinned to two thirds: at that distance the gaps do not show, and they
// are most of the fragment's triangles.
const curtain = (at, facing, width, drop, extra = {}) =>
  ({ asset: 'foliage/vine-curtain', at, yaw: FACING[facing], params: { width, drop, ...(width * drop > 30 ? { density: 0.65 } : {}), ...extra }, seed: seed() })
const creeper = (at, facing, width, height) =>
  ({ asset: 'foliage/creeper', at, yaw: FACING[facing], params: { width, height }, seed: seed() })
const moss = (at, width, depth, tone = 'moss', yaw = 0) =>
  ({ asset: 'foliage/moss-mat', at, yaw, params: { width, depth, tone }, seed: seed() })
const wallMoss = (at, facing, width, depth, tone = 'damp') =>
  ({ asset: 'foliage/moss-mat', at, yaw: FACING[facing], params: { width, depth, tone, wall: true }, seed: seed() })
const weeds = (at, length, yaw = 0, extra = {}) =>
  ({ asset: 'foliage/weeds', at, yaw, params: { length, ...extra }, seed: seed() })
const fern = (at, size = 1, shade = false) =>
  ({ asset: 'foliage/fern', at, yaw: (next * 47) % 360 * DEG, params: { size, shade }, seed: seed() })
// Shrubs and trees are soft meshes, slower to bake than the thin plants, so
// they share a few seeds (variants are baked once each) and differ by yaw.
const shrub = (at, size, palette = 'green', flowers = 0) =>
  ({ asset: 'foliage/shrub', at, yaw: (next++ * 67) % 360 * DEG, params: { size, palette, flowers }, seed: next % 3 })
const tree = (at, height, palette = 'green') =>
  ({ asset: 'foliage/tree', at, yaw: (next++ * 101) % 360 * DEG, params: { height, palette }, seed: next % 4 })
const basket = (at, facing) =>
  ({ asset: 'foliage/hanging-basket', at, yaw: FACING[facing], seed: seed() })
// Glowing mushrooms: the only plant that lights the night, so only a few
// clusters, in the damp shaded corners (the trench, the Root's foot, the
// yard and the alley), never on a route. They count their own seeds, so
// adding them left every other plant's seed (and shape) as it was.
let nextFungus = 1
const fungus = (at, glow, radius = 0.4, size = 1.5) =>
  ({ asset: 'foliage/glow-fungus', at, params: { glow, radius, size, count: Math.round(6 + radius * 10) }, seed: nextFungus++ })

// --- The Root (zone C): vines on the stack, a fringe from the balcony, a
// ring of ferns and moss at the foot, moss and weeds on the court's treads.
const root = []
for (let i = 0; i < 8; i++) {
  const a = (i * 45 + 22.5) * DEG
  const on = (r, y) => [r * Math.sin(a), y, r * Math.cos(a)]
  // On the stack (radius 4): below the balcony down to the court floor at
  // -1, and above it from the crown's start at 12 m down to 9 m, clear of
  // the head of anyone on the balcony.
  root.push({ ...curtain(on(4, 5.5), 'north', 2, 6.2, { cushion: false }), yaw: a })
  root.push({ ...curtain(on(4, 12.5), 'north', 2, 3.5 + (i % 2) * 0.5, { cushion: false }), yaw: a })
  // A fringe from the balcony's outer edge (radius 6.5, underside 5.75):
  // 1.5 m of drop leaves 5.25 m above the court floor.
  if (i % 2 === 1) root.push({ ...curtain(on(6.6, 5.75), 'north', 2.5, 1.5, { cushion: false }), yaw: a })
  // At the foot: ferns and moss in the shade of the stack, inside the ring
  // of spawns (radius 8). Ferns of 1.25 m fronds and flowering shrubs, not
  // ankle-high ones in shade greens: from the camera 3 m up and 8 m back
  // those read as dark specks against the stack.
  const b = a + 22.5 * DEG
  root.push(fern([4.9 * Math.sin(b), -1, 4.9 * Math.cos(b)], 1.25, true))
  root.push(moss([5 * Math.sin(a), -1, 5 * Math.cos(a)], 2.2, 1.2, i % 2 ? 'dark' : 'moss', -a))
  if (i % 2 === 0) root.push(fungus([4.6 * Math.sin(a - 8 * DEG), -1, 4.6 * Math.cos(a - 8 * DEG)], i % 4 ? 'neon.violet' : 'neon.teal', 0.45))
  if (i % 3 === 0) root.push(shrub([5.2 * Math.sin(b + 0.3), -1, 5.2 * Math.cos(b + 0.3)], 1.3, 'green', 6))
  // On the treads (r 11..14, at -0.75, -0.5, -0.25): moss against each
  // riser and weeds in the joints.
  const c = a + 10 * DEG
  root.push(moss([11.4 * Math.sin(c), -0.75, 11.4 * Math.cos(c)], 1.4, 0.8, 'dark', -c + 90 * DEG))
  root.push(weeds([12.25 * Math.sin(c + 0.2), -0.5, 12.25 * Math.cos(c + 0.2)], 1.2, -c - 0.2 + 90 * DEG, { height: 0.35 }))
  root.push(weeds([13.25 * Math.sin(c - 0.25), -0.25, 13.25 * Math.cos(c - 0.25)], 0, 0, { height: 0.4 }))
}

// --- The grove (zone C's raised beds, tops at +1): two small trees each,
// shrubs and ferns under them, weeds round the foot of the bed walls.
const grove = []
for (const z of [7.5, -7.5]) {
  const s = Math.sign(z)
  grove.push(tree([23.5, 1, z + s * 2.5], 4.5))
  grove.push(tree([23.25, 1, z - s * 2.25], 4, 'light'))
  grove.push(shrub([24.5, 1, z], 1.4, 'green', 6))
  grove.push(shrub([22.5, 1, z + s * 0.5], 1.1, 'lime'))
  grove.push(fern([22.6, 1, z + s * 3.6], 0.8))
  grove.push(fern([24.4, 1, z - s * 3.8], 0.8))
  grove.push(weeds([21.3, 0, z], 8, 90 * DEG))
  grove.push(weeds([25.7, 0, z], 8, 90 * DEG))
}

// --- The depot's beds (zone D, tops at +1): low and dense, nothing above
// head height (the depot's brief: nothing but the shed taller than the player).
const depot = []
for (const z of [8, -8]) {
  depot.push(shrub([-22.5, 1, z - 4], 1.3, 'olive'))
  depot.push(shrub([-22.5, 1, z], 1.5, 'green', 4))
  depot.push(shrub([-22.5, 1, z + 4], 1.2, 'lime'))
  depot.push(fern([-22.8, 1, z - 2], 0.7))
  depot.push(fern([-22.2, 1, z + 2.2], 0.7))
  depot.push(weeds([-20.8, 0, z], 10, 90 * DEG, { height: 0.4 }))
}
// Creepers on the shed's west face (x = -41) beyond the carts, and weeds at its foot.
depot.push(creeper([-41, 0, -12], 'west', 2.5, 5.5))
depot.push(creeper([-41, 0, 12.5], 'west', 2, 5))
depot.push(weeds([-40.8, 0, -10.5], 4, 90 * DEG))
depot.push(weeds([-40.8, 0, 11], 3, 90 * DEG))

// --- The basin walls (zone site). West wall, inner face x = 39 facing east,
// over the market's west stalls: curtains stop at 5 m, above any awning.
// East wall, inner face x = -49 facing west: over the depot shed's roof
// (+7), and down to the ground where nothing stands in front of it.
const basin = [
  curtain([39, 12, -17], 'east', 5, 9.5),
  curtain([39, 12, -7], 'east', 4, 7),
  curtain([39, 12, 3], 'east', 5, 6.5),
  curtain([39, 12, 12], 'east', 3.5, 7),
  curtain([39, 12, 21], 'east', 5, 9),
  creeper([39, 0, -19.5], 'east', 3, 7),
  creeper([39, 0, 17], 'east', 2, 6),
  basket([39, 7, -10], 'east'),
  basket([39, 7, -2], 'east'),
  basket([39, 7, 6], 'east'),
  basket([39, 7, 13.75], 'east'),
  weeds([38.8, 0, -19], 5, 90 * DEG),
  curtain([-49, 12, -18], 'west', 6, 10),
  curtain([-49, 12, -8], 'west', 4, 4.5),
  curtain([-49, 12, 5], 'west', 5, 4),
  curtain([-49, 12, 16], 'west', 4, 9),
  curtain([-49, 12, 22], 'west', 3, 9),
  curtain([-49, 12, 26], 'west', 3, 7),
  creeper([-49, 0, -15.5], 'west', 3, 6),
  creeper([-49, 0, 16], 'west', 2.5, 7),
  weeds([-48.8, 0, -18], 6, 90 * DEG),
  weeds([-48.8, 0, 16], 3, 90 * DEG),
]

// --- The trench (zone T): the dampest place. Curtains from both rims stop
// 0.8 m above the floor (-3), damp moss up the walls, moss mats at their
// feet (flat, under the trench's pipe runs) and ferns in the corners. The
// middle 4 m of the floor stays bare and nothing is placed under the
// footbridge (x -1.5..1.5). The curtains have no leaf cushion on the rim:
// the rims are the edges of the service lane (south) and the alley's
// terrace (north), and a lane keeps nothing but flat moss in it.
const trench = []
const southRim = [-34, -26, -19, -12, -6, 6, 12, 19, 25]
const northRim = [-30, -23, -16, -9, -4.5, 4.5, 9, 16, 23]
southRim.forEach((x, i) => {
  trench.push(curtain([x, 0, 18], 'north', 3 + (i % 3), 2.2 + (i % 2) * 0.3, { cushion: false }))
  trench.push(wallMoss([x + 3.5, -3, 18], 'north', 1.2, 2.4 - (i % 2) * 0.6))
  trench.push(moss([x + 1.5, -3, 18.6], 3, 1.1, i % 2 ? 'damp' : 'dark'))
})
northRim.forEach((x, i) => {
  trench.push(curtain([x, 0, 24], 'south', 3 + ((i + 1) % 3), 2.4 - (i % 2) * 0.3, { cushion: false }))
  trench.push(wallMoss([x - 3, -3, 24], 'south', 1, 2.2 - (i % 3) * 0.3))
  trench.push(moss([x - 1.5, -3, 23.4], 3, 1.1, i % 2 ? 'dark' : 'damp'))
})
for (const x of [-33, -20, -8, 8, 21]) {
  trench.push(fern([x, -3, 18.7], 0.7, true))
  trench.push(fern([x + 5, -3, 23.3], 0.7, true))
}
// Glowing mushrooms in the wall-foot strips, outside the middle 4 m (z 19..23).
for (const [x, z, glow] of [[-31, 18.45, 'neon.cyan'], [-17, 23.55, 'neon.teal'], [-6.5, 18.45, 'neon.teal'], [10.5, 23.55, 'neon.cyan'], [14, 18.45, 'neon.lime'], [24, 23.55, 'neon.teal']]) {
  trench.push(fungus([x, -3, z], glow, 0.4))
}
// Weeds along the south rim, outside the service lane (x -18..18).
trench.push(weeds([-28, 0, 17.6], 8), weeds([24, 0, 17.6], 8), weeds([-38, 0, 17.6], 3))

// --- The alley (zone A1). North leg: B1's east face (x = 2, facing east)
// carries creepers from the 0.5 m strip, between the AC units; B2's west
// face (x = -2) only curtains from above, ending over the catwalk. East
// leg: B2-rear's south face (z = 39) has creepers from its strip under the
// catwalk deck (5.75), and curtains from high up; B2-front's north face
// (z = 35) curtains ending at 9 m, above its hung AC units.
const alley = [
  creeper([2, 0, 29], 'east', 1.2, 6),
  creeper([2, 0, 34.8], 'east', 2, 6.5),
  creeper([2, 0, 38], 'east', 1.5, 5),
  curtain([2, 24, 33.5], 'east', 4, 14),
  curtain([2, 38, 30], 'east', 3, 10),
  basket([2, 6.8, 29.6], 'east'),
  basket([2, 6.8, 34], 'east'),
  weeds([1.85, 0, 31.75], 1.2, 90 * DEG, { depth: 0.1 }),
  weeds([1.85, 0, 37], 1.5, 90 * DEG, { depth: 0.1 }),
  moss([1.2, 0, 33.5], 1, 4, 'damp'),
  moss([1.2, 0, 29.2], 1, 1.6, 'moss'),
  curtain([-2, 19.5, 31.5], 'west', 5, 11),
  curtain([-8, 20, 28], 'south', 6, 13),
  curtain([-12.5, 20, 28], 'south', 2.5, 9),
  curtain([-8.5, 19.5, 35], 'north', 3, 10),
  curtain([-3.5, 19.5, 35], 'north', 2, 8),
  creeper([-3.5, 0, 39], 'south', 2, 5.5),
  creeper([-7, 0, 39], 'south', 2.5, 5.5),
  creeper([-12, 0, 39], 'south', 2.5, 5.5),
  curtain([-6, 27.5, 39], 'south', 5, 15),
  curtain([-17, 27.5, 39], 'south', 4, 14),
  weeds([-11, 0, 38.75], 2, 0, { depth: 0.3 }),
  moss([-7, 0, 38.2], 5, 1, 'damp'),
  moss([-1, 0, 38.4], 2.5, 1, 'dark'),
  fungus([1.8, 0, 36], 'neon.magenta', 0.15, 0.9),
  fungus([-9, 0, 38.75], 'neon.cyan', 0.2, 0.9),
]

// --- The pocket yard (zone P): the quiet find. Vines over its south wall
// (top +8) on both faces (the terrace side stops at 4.5), over the shrine
// on the podium's west face (x = -24), creepers in the corners, baskets
// either side of the shrine, a small tree, ferns and moss on the ground.
const yard = [
  curtain([-17.5, 8, 29], 'north', 4, 6.5),
  curtain([-22, 8, 29], 'north', 3, 5),
  curtain([-19.5, 8, 28], 'south', 8, 3.25),
  curtain([-24, 9, 34.2], 'west', 4, 3.8),
  curtain([-14, 20, 31.5], 'east', 5, 12),
  creeper([-14, 0, 33], 'east', 2.5, 7),
  creeper([-24, 0, 38.2], 'west', 1.5, 5),
  creeper([-23.5, 0, 29], 'north', 1.5, 6.5),
  basket([-24, 3.6, 32], 'west'),
  basket([-24, 3.6, 36.5], 'west'),
  basket([-14, 3.6, 29.6], 'east'),
  tree([-22.6, 0, 30.4], 4, 'light'),
  fern([-18.5, 0, 29.7], 0.8, true),
  fern([-22.7, 0, 38], 0.8, true),
  fern([-14.9, 0, 38.2], 0.7, true),
  moss([-18.5, 0, 37.5], 3, 2, 'dark'),
  moss([-20.5, 0, 31], 2.5, 1.4),
  weeds([-19, 0, 29.3], 6),
  fungus([-23.4, 0, 37.2], 'neon.magenta', 0.45),
  fungus([-15.2, 0, 37.4], 'neon.lime', 0.4),
]

// --- B3 (zones B3, R2): green spilling over the podium's south edge (+9),
// each curtain stopping 2.2 m or more above ramp R2 beneath it (R2 climbs
// from x = -27 at 0 to x = -45 at 9, so its surface is (-27 - x) / 2), and
// vines down the tower's south face (z = 41) above the garden.
const hab = [
  curtain([-29, 9, 31], 'south', 4, 4.5),
  curtain([-33.5, 9, 31], 'south', 3, 2.5),
  curtain([-37, 9, 31], 'south', 2, 1),
  curtain([-29, 31.5, 41], 'south', 5, 12),
  curtain([-43, 31.5, 41], 'south', 4, 9),
  curtain([-36, 24, 41], 'south', 3, 6),
]

// --- B1's south face (z = 28): curtains from the roof (+40) down to 12 m,
// clear of the catwalk along its foot; flat moss at its foot (the terrace
// is a lane).
const housing = [
  curtain([8, 40, 28], 'south', 4, 14),
  curtain([22, 40, 28], 'south', 5, 16),
  curtain([35, 40, 28], 'south', 3.5, 12),
  curtain([15, 26, 28], 'south', 3, 10),
  moss([12, 0, 27.6], 4, 0.8, 'dark'),
  moss([27, 0, 27.6], 5, 0.8, 'moss'),
]

// --- The catwalk (zone K): a short fringe hanging off the market run's
// edges (underside 5.75). Over the east stall row (x 29..32, not the lane)
// it stops at 4.5 m.
const catwalk = [
  curtain([31.5, 5.75, -9], 'west', 3, 1.25, { cushion: false }),
  curtain([31.5, 5.75, 9], 'west', 3, 1.25, { cushion: false }),
  curtain([29, 5.75, -14], 'east', 4, 1.8, { cushion: false }),
  curtain([29, 5.75, 6], 'east', 3, 1.5, { cushion: false }),
  curtain([29, 5.75, 15], 'east', 4, 1.8, { cushion: false }),
]

// --- The open plaza (zones S, O): small trees in broken paving in the four
// corners outside the service loop and along the promenade (none near
// x = 0, the Root's axis), moss and weeds in the cracks.
const plaza = [
  tree([21, 0, -16], 5),
  tree([22, 0, 16], 4.5, 'teal'),
  tree([-21.5, 0, -16.5], 5, 'autumn'),
  tree([-22, 0, 16], 4.5),
  tree([-35, 0, -20.5], 5, 'light'),
  shrub([25, 0, -17], 1.2, 'lime'),
  shrub([-28, 0, -19.5], 1, 'olive'),
  weeds([-15, 0, -21.6], 6),
  weeds([16, 0, -21.6], 5),
  weeds([-38, 0, -21.6], 4),
  moss([20, 0, -12], 2, 1.2, 'lichen'),
  moss([-20, 0, 11], 2, 1.4, 'lichen', 0.6),
  moss([12.5, 0, 9], 1.6, 1, 'moss', 0.4),
  moss([-12.5, 0, -9], 1.6, 1, 'moss', 1.2),
  moss([9, 0, -12.6], 1.4, 1, 'lichen', 2),
  moss([-9, 0, 12.6], 1.4, 1, 'lichen', 0.3),
  weeds([12.8, 0, 8.6], 0),
  weeds([-12.8, 0, -8.6], 0),
  weeds([20.2, 0, -13], 0),
  weeds([-20.6, 0, 11.6], 0),
]

export default {
  replaces: [],
  placements: [...root, ...grove, ...depot, ...basin, ...trench, ...alley, ...yard, ...hab, ...housing, ...catwalk, ...plaza],
  points: {
    'foliage-yard-tree': { x: -22.6, y: 0, z: 30.4 },
  },
  cameraViews: [
    // Down the trench from above the west ramp, both curtained rims in view.
    { name: 'foliage-trench', position: [26, 0.5, 21], target: [-10, -2.5, 21] },
    // Up the alley's north leg from its mouth: creepers on B1, vines overhead.
    { name: 'foliage-alley', position: [-0.5, 3, 27], target: [1, 8, 38] },
    // The Root from the court's south-west: stack vines and the balcony fringe.
    { name: 'foliage-root', position: [10, 2, -12], target: [0, 5, 0] },
  ],
}
