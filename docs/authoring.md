# Authoring assets and zones for the Sump

The contract for everyone (person or model) who writes geometry for nonzero: what an asset is, the tools to build one, the colours to paint it with, the kit to build from, how a zone of the plaza is filled in without touching anyone else's files, the budgets and the level rules, how to look at what you made, and two worked examples. design.md D5 to D11 and A1 to A7 are the reasons behind it; docs/bake.md is how the machinery works.

The loop, every time: **write, bake, look, fix.** You cannot see the shape you wrote until the bake draws it, so open the picture after every change (section 10). A file having been written proves nothing.

## 1. Units, axes and the origin

- 1 unit = 1 metre. Angles are radians (write `90 * DEG` with `const DEG = Math.PI / 180`).
- Right-handed, **+Y up**. Yaw turns about +Y; **yaw 0 faces +Z** and `forward = (sin yaw, 0, cos yaw)`. A positive yaw turns +Z toward +X.
- Facing +Z, your **right hand is -X**. In the Sump, north is +Z, so **+X is WEST**: on a plan with north up the page, +X points left. (scenes/sump.blockout.js explains why; every author gets this wrong once.)
- An asset's origin is the **middle of its footprint, on the ground** (y = 0 is the floor it stands on). Its front is **+Z**. A thing that hangs on a wall has the wall in the plane z = 0 and sticks out toward +Z.
- **Build axis-aligned, on the 0.25 m grid.** Sizes and positions in multiples of 0.25 m (0.125 for small parts). Turn a whole asset with the placement's `yaw`, not inside `build()`: the mesher is exact for boxes square to the grid, and a rotated block inside an asset is where it goes wrong (section 8).
- Anything that stands on the ground reaches **0.5 m below y = 0** (a "foundation"), so it meets the ground slab in a clean line instead of leaving a second floor under itself.

## 2. Reference dimensions

| Thing | Size |
|---|---|
| Player capsule | 2 m tall, 1 m wide (radius 0.5). The preview sheets draw it in orange. |
| Third-person camera | about 4 m above the ground and 8 m behind the player |
| Storey | 3.5 m floor to floor (the kit's shell uses it) |
| Door | 2.4 m high; 1.2 m wide is the least, 2 m is comfortable |
| Step a player walks up | at most 0.3 m (the controller steps up to 0.35) |
| Railing | 1.1 m to the top rail |
| Lane clear height | 4.5 m: nothing hangs lower over a lane (the blockout's `lane` volumes) |
| Alley | at least 3.5 m between walls |
| Catwalk | 2.5 m wide, walking surface at +6 m, deck 0.25 m thick |
| Ramp | at most 30 degrees (rise / run at most 0.577) |
| Speed | a player runs at 10 m/s: the plaza is crossed in nine seconds |

## 3. The asset module

One file per asset: `assets/<group>/<name>.js`, named `group/name` (the file `assets/kit/shell.js` is the asset `kit/shell`). A file whose name starts with `_` is a helper the group's assets import, not an asset. Each zone of the Sump has its own group (section 7); never write into another group.

```js
import { box, translate } from '../../src/bake/sdf.js'

export default {
  cellSize: 0.25,         // metres per grid cell (default 0.25). Smaller: finer detail, slower, more triangles on curves
  soft: false,            // true for organic shapes: every edge rounded, every facet kept (rocks, roots, mounds)
  simplify: true,         // merge flat areas into few triangles (default: on unless soft)
  collisionCellSize: 0.5, // mesh the collision on its own grid (default: cellSize)
  collision: true,        // false: nothing in this asset collides (foliage, signs, cables)

  build(params, rng) {    // params from the placement ({} in the asset's own bake); rng is seeded
    const { width = 2, height = 1 } = params   // ALWAYS give defaults: the asset's own sheet uses them
    return translate([0, height / 2, 0], box([width, height, 1], 'concrete.pale'))
  },
}
```

`build()` returns one of:

- an SDF tree (section 4): the usual case;
- `{ tree, thin }`: a tree plus direct geometry from `src/bake/thin.js` (section 5), or an array of such meshes;
- `{ thin }`: direct geometry only (a cable, a sign);
- any of those with `collisionTree`: a simpler SDF tree to collide with instead of `tree` (a plain box for a building, a post for a lamp).

What a player collides with is the meshed `tree` unless the module says `collision: false` or `build()` returns a `collisionTree`. Thin geometry never collides.

Rules:

- `build()` must be **pure**: no `Math.random`, no `Date`, no files. Randomness comes from `rng`: `rng.next()` (0 to 1), `rng.range(a, b)`, `rng.pick(list)`. The same params and seed must give the same shape, or the bake's cache lies.
- Check your params and **throw a sentence** for nonsense (`throw new Error('my/thing: width must be...')`). A bad placement then stops the bake at the line that made it.
- `custom(fn, bounds)` exists but costs the asset its place in the cache (it is re-baked every run). Do not use it.
- An unknown material name stops the bake. The names are in section 6.

## 4. SDF nodes (`src/bake/sdf.js`)

Constructors return plain data; nest them. Parameters first, child nodes last, the material name last on a primitive (default `'concrete'`). Primitives are centred on the origin; move them with `translate`.

| Node | What it is |
|---|---|
| `box([w, h, d], material)` | a box of full size w by h by d |
| `cylinder(radius, height, material)` | upright (Y) cylinder, full height |
| `sphere(radius, material)` | a ball |
| `capsule([x,y,z], [x,y,z], radius, material)` | everything within radius of a segment: posts, limbs, bars |
| `halfSpace([nx,ny,nz], offset, material)` | all space where dot(n, p) <= offset. Infinite: only to cut (`intersect` a box with it for a ramp or a roof pitch) |
| `union(a, b, ...)` | all of them. Where they meet, the nearest child's material shows; ties go to the child listed first |
| `smoothUnion(radius, a, b, ...)` | a union with the joins rounded off by about `radius` (organic only) |
| `subtract(base, cutter, ...)` | base with the cutters removed; the cut faces keep the BASE's material |
| `intersect(a, b, ...)` | only where all of them are |
| `paint(material, child)` | the child in one material |
| `displace({ amplitude, wavelength, seed }, child)` | roughen the surface with noise (rocks, bark); keep amplitude well under wavelength |
| `translate([x,y,z], child)` | move |
| `rotateY(angle, child)`, `rotateX`, `rotateZ` | turn (rotateY turns +Z toward +X, like yaw). Avoid inside buildings: see section 8 |
| `scale(factor, child)` | uniform scale |
| `mirror('x' \| 'y' \| 'z', child)` | keep the positive side and reflect it: model one half, get both |
| `repeat('x' \| 'y' \| 'z', spacing, count, child)` | `count` copies `spacing` apart toward +axis for the cost of one. The child must be centred on the axis and narrower than the spacing. Use it for rows of windows, posts, vents |

Building by cutting is the idiom for architecture: a solid block, then `subtract` the rooms, doors and windows. Make every cutter overreach (deeper than the wall, starting below the ground) so no paper-thin skin survives. `assets/kiosk.js`, `assets/kit/shell.js` and `assets/ramp.js` are worked examples; `assets/boulder.js` is the organic one.

## 5. Thin geometry (`src/bake/thin.js`)

For what the grid cannot hold (anything thinner than two cells): triangles written directly. Drawn, never collided with. All take a material name.

| Function | What it makes |
|---|---|
| `tube(path, radius, { material, sides = 6, closedEnds = true })` | a polygon swept along a polyline: pipes, cables, neon tubes, bars. `sides: 4` for a square bar |
| `cablePath(from, to, sag, segments = 6)` | the points of a cable hanging between two points, for `tube` |
| `panel([a, b, c, d], { material, thickness = 0, doubleSided = true })` | a flat quad (corners counter-clockwise seen from the front), or a thin box with `thickness`: signs, awnings, screens, solar panels, brackets |
| `railing(path, { material, height = 1.1, spacing = 2, rails = 2, radius = 0.03 })` | posts and rails along a floor-level path |
| `grating(sizeX, sizeZ, { material, spacing = 0.5, bar = 0.05 })` | bar grating centred on the origin, top at y = 0 |
| `loft(rings, { material, endCentre })` | a closed solid through rings of corners (same count, same way round): tapered prisms, faceted limbs. Turned outward by itself |
| `mergeMeshes([m1, m2, ...])` | one mesh from several |
| `transformMesh(mesh, { translate, yaw, scale })` | a moved copy |

A railing that must stop the player needs a `collisionTree` (a low wall where the bars are), and a grating that is walked on needs a solid floor under it: the kit's catwalk does both. An asset made only of single-sided panels is not a closed solid, and that is allowed.

## 6. The palette

Materials are names; an asset never writes a colour. The picture is built for contrast: **pale structure, deep shadow, saturated green, sharp neon.** The colormap already mutes and darkens everything by time of day, so a world of mid greys reads as one charcoal slab: reach for the pale and the saturated ends first, and keep the mid greys for what should recede. Entries marked **(emits)** glow at every hour and ignore light: use them only for things that give light.

Structure, pale to dark:

| Name | Use |
|---|---|
| `concrete.pale` | the default for big structure that should read pale against shadow and green |
| `plaster.white` | rendered walls, the newest and cleanest buildings |
| `tile.white` | tiled walls and floors: the vending shrine, kiosks, a clinic front |
| `plaster.cream` | older rendered walls, warm |
| `concrete.light` | ramps, kerbs, walking surfaces that should read lighter than the ground |
| `paving` | paved plaza floors |
| `concrete.cool` | basin walls and structure in cool shadow |
| `concrete.warm` | sun-warmed structure, the cooling stack |
| `plaster.grey` | weathered render |
| `concrete` | the neutral mid grey (and the default material) |
| `stone` | dressed stone, steps, planter edges |
| `gravel` | loose ground, rail beds, planter tops |
| `concrete.stained` | water-stained concrete, the bottom of walls |
| `paving.dark` | worn or wet paving |
| `asphalt.dry` | the service lane's surface |
| `concrete.dark` | shadowed structure, undersides, plinths |
| `stone.dark` | old masonry, kerb stones in shade |
| `asphalt.worn` | old tarmac (the test yard's floor) |
| `concrete.wet` | concrete in the trench, under drips |
| `asphalt` | dark road surface |
| `concrete.black` | soot, burnt or deeply stained concrete |
| `asphalt.wet` | wet ground that should read darkest: the trench floor, puddles |
| `brick` | brick walls, red-brown |
| `brick.dark` | brick in shadow or soot |
| `plaster.pink` | faded pink render: a tenement, a shop front |
| `plaster.teal` | faded teal render (also the props' stub colour) |
| `plaster.ochre` | faded ochre render, warm accents on facades |
| `tile.green` | glazed green tile: a shrine, a bathhouse front |
| `tile.blue` | glazed blue tile |

Metal:

| Name | Use |
|---|---|
| `metal.light` | bright steel, new fittings |
| `metal.galvanised` | catwalk grating, ducts, rails: pale cool steel |
| `metal` | plain steel: pipes, posts, frames |
| `metal.blue` | blue-grey steel: shutters, utility boxes |
| `steel.painted` | green-teal painted steel: old railings, structural steel |
| `metal.dark` | dark steel: brackets, beams, lamp posts |
| `metal.black` | black steel: sign frames, bollards, AC housings |
| `brass` | brass fittings, shrine bells, plaques |
| `copper` | copper pipe and roofing, fresh |
| `copper.patina` | green copper: old pipes, roof trim |
| `rust.light` | fresh orange rust: streaks, a rusted panel |
| `rust` | rusted steel |
| `rust.streak` | rust stains running down concrete |
| `rust.dark` | deep rust: the trench, old machinery |

Ground and wood:

| Name | Use |
|---|---|
| `soil` | planting beds, planters |
| `soil.red` | clay soil, broken pots |
| `soil.dark` | damp soil under plants |
| `soil.wet` | mud, the bottom of the trench drain |
| `sand` | sand, sandbags, dusty corners |
| `wood.pale` | new timber, crates, stall counters |
| `plywood` | plywood boards, hoardings, stall walls |
| `bamboo` | bamboo poles, scaffolding, trellis |
| `wood` | ordinary timber |
| `wood.weathered` | grey old timber, benches |
| `wood.dark` | dark stained timber, old doors |
| `bark` | tree trunks and branches |
| `bark.dark` | trunks in shade, old roots |
| `trunk.pale` | pale-barked trunks (birch-like, palms) |
| `root` | exposed roots climbing concrete (the Root) |

Greens, the accent (from sun to deep shade), and flowers:

| Name | Use |
|---|---|
| `leaf.lime` | new growth, the brightest green |
| `leaf.sun` | sun-struck leaves, the top of a canopy |
| `leaf.light` | light foliage |
| `moss.bright` | sunlit moss, green on top of walls |
| `grass` | grass, lawns, weeds in cracks |
| `fern` | ferns, saturated mid green |
| `leaf` | ordinary foliage |
| `moss` | moss on stone and concrete |
| `leaf.olive` | olive and dry-climate leaves |
| `leaf.teal` | blue-green tropical leaves (banana, monstera) |
| `paint.green` | painted green (not a plant) |
| `vine` | climbing vines |
| `fern.dark` | ferns in shade |
| `leaf.dark` | foliage in shade |
| `algae` | wet green streaks in the trench, damp walls |
| `moss.dark` | moss in shade |
| `moss.wet` | wet moss at the foot of walls |
| `vine.dark` | vine curtains in deep shade |
| `leaf.deep` | the darkest green: the inside of a canopy, deep shade |
| `lichen` | pale grey-green crust on concrete and stone |
| `grass.dry` | dry grass, straw |
| `leaf.yellow` | yellowing leaves |
| `leaf.autumn` | orange-yellow leaves, a turning tree |
| `leaf.dead` | dead brown leaves, litter |
| `flower.pink` | flowers: pink |
| `flower.red` | flowers: red |
| `flower.orange` | flowers: orange |
| `flower.yellow` | flowers: yellow |
| `flower.white` | flowers: white |
| `flower.purple` | flowers: purple |
| `flower.blue` | flowers: blue |

The market's colours, paint and plastics:

| Name | Use |
|---|---|
| `awning.red` | awnings and stall canvas |
| `awning.orange` | awnings |
| `awning.yellow` | awnings |
| `awning.green` | awnings |
| `awning.teal` | awnings |
| `awning.blue` | awnings |
| `awning.purple` | awnings |
| `canvas` | undyed canvas, sacks, a faded awning |
| `tarp.blue` | blue tarpaulin over stalls and stacks |
| `tarp.green` | green tarpaulin |
| `tarp.orange` | orange tarpaulin, safety netting |
| `plastic.white` | crates, chairs, buckets, the body of a vending machine |
| `plastic.red` | crates, stools, buckets |
| `plastic.yellow` | crates, barriers |
| `plastic.blue` | crates, water barrels |
| `plastic.green` | crates, bins |
| `plastic.black` | black plastic: housings, bins, cable trays |
| `rubber` | tyres, cables, hoses, seals |
| `paint.white` | painted white: lane lines, window frames |
| `paint.cream` | painted cream: old shutters, frames |
| `paint.grey` | painted grey: shutters, utility boxes |
| `paint.black` | painted black: bollards, frames |
| `paint.red` | painted red: doors, fire points |
| `paint.orange` | painted orange: machinery |
| `paint.yellow` | painted yellow: railings, kerb edges, markings |
| `paint.lime` | painted lime: a kei truck, a shutter |
| `paint.teal` | painted teal: doors, a kiosk awning |
| `paint.blue` | painted blue: doors, trucks |
| `paint.pink` | painted pink: a shop front, a cart |
| `paint.purple` | painted purple |
| `hazard.yellow` | hazard stripes, the props' stub front plate |
| `hazard.black` | the black of hazard stripes |

Glass and the dark inside of things:

| Name | Use |
|---|---|
| `glass.frosted` | frosted panes, skylights |
| `glass.green` | the greenhouse, glass seen edge-on |
| `glass` | clear glass catching the sky |
| `glass.blue` | tinted glass, solar panels |
| `glass.dark` | glass in shade, shop windows by day |
| `window.dark` | an unlit window seen from outside (the kit shell's glass) |
| `void` | the darkest non-light: doorways, holes, the inside of a pipe, a shadowed recess |

Light sources **(emits)**:

| Name | Use |
|---|---|
| `neon.magenta` | neon: magenta (emits) |
| `neon.pink` | neon: pink (emits) |
| `neon.red` | neon: red (emits) |
| `neon.orange` | neon: orange (emits) |
| `neon.amber` | neon: amber (emits) |
| `neon.yellow` | neon: yellow (emits) |
| `neon.lime` | neon: lime (emits) |
| `neon.green` | neon: green (emits) |
| `neon.teal` | neon: teal (emits) |
| `neon.cyan` | neon: cyan (emits) |
| `neon.blue` | neon: blue (emits) |
| `neon.violet` | neon: violet (emits) |
| `neon.white` | neon: white, and sign lettering (emits) |
| `screen.blue` | screens and displays, softer than neon: blue (emits) |
| `screen.green` | screens: green (emits) |
| `screen.white` | screens: white, vending machine fronts (emits) |
| `screen.pink` | screens: pink, adverts (emits) |
| `screen.amber` | screens: amber, terminals (emits) |
| `lamp.warm` | warm lamp light: street lamps, bulbs (emits) |
| `lamp.sodium` | orange sodium light: old street and wall lamps (emits) |
| `lamp.white` | white lamp light (emits) |
| `lamp.cool` | cool white light: LED fittings, fridges (emits) |
| `candle` | candles and small flames: the shrine (emits) |
| `window.lit` | a lit window, pale warm (emits) |
| `window.warm` | a lit window, warm (the kit shell's lit windows) (emits) |
| `window.cool` | a lit window, cool fluorescent (emits) |
| `window.tv` | a window lit by a television, blue (emits) |
| `led.red` | tiny indicator lights: red (emits) |
| `led.green` | tiny indicator lights: green (emits) |

Players: `player` is replaced by each player's own colour on the avatar; never use it in an asset. `player.red`, `player.orange`, `player.yellow`, `player.lime`, `player.green`, `player.teal`, `player.cyan`, `player.sky`, `player.blue`, `player.indigo`, `player.violet`, `player.magenta`, `player.pink`, `player.white`, `player.grey` and `player.black` are a fixed set of sixteen figure colours, reserved for the avatars: not for assets either.

Skin: `skin` is replaced by each player's own skin tone on the avatar, the same way. `skin.ivory`, `skin.cream`, `skin.beige`, `skin.honey`, `skin.tan`, `skin.bronze`, `skin.umber`, `skin.mahogany` and `skin.ebony` are the tones the server hands out (the Monk Skin Tone Scale), reserved for the avatars.

Need a colour that is not here? Do not approximate with a wrong name: say so in your report. Only the palette's owner edits `src/bake/palette.js`, and entries are only ever appended (indices are baked into files).

## 7. The Sump: greybox, fragments and who owns what

`scenes/sump.js` is the plaza. It starts as a complete, walkable **greybox** made from `scenes/sump.blockout.js` (every solid volume and ramp as a plain box, slab, deck or wedge; the blockout's spawns, landmarks as points and cameras as views), and it is filled in by **fragments**, one file per zone in `scenes/sump/<key>.js`:

```js
export default {
  replaces: ['b1'],          // greybox placements (blockout volume or ramp names) this fragment builds itself
  placements: [              // world space, the shape of any scene's placements
    { asset: 'kit/shell', at: [21, 0, 38], yaw: 0, params: { width: 38, depth: 20, floors: 11 }, seed: 11 },
  ],
  ladders: [{ name: 'housing-fire-escape', at: [3, 0, 26.78], yaw: 0, width: 0.8, height: 6 }],  // climbable volumes
  points: { 'housing-door': { x: 3, y: 0, z: 27 } },                                    // named places
  cameraViews: [{ name: 'housing-from-court', position: [10, 3, -2], target: [21, 12, 28] }],   // for screenshots
}
```

- A name in `replaces` is taken out of the greybox; your placements stand in its place. You may replace only greybox placements of **your own zones**; the list is in the header of your fragment file. A name nobody placed, a name in another zone, or a name two fragments replace stops the bake with the reason.
- A fragment you never fill leaves its zone as greybox. Replace a volume only when what replaces it is walkable to the same rules: the greybox is what the blockout's checks were proved on.
- `points` and `cameraViews` are added to the scene. Names must be unique across the plaza: **prefix yours with your group** (`market-...`). Every point and camera target must lie inside the scene.
- `ladders` make a drawn ladder climbable (design.md D28): the drawn ladder is an ordinary placement, the entry here is the volume a player climbs in. `at` is the foot: the middle of the bottom rung line, at the height of the floor the climb starts from (the rungs usually stand about 0.2 m off the wall). `yaw` is the way a climber FACES, toward the rungs and the wall (0 faces +Z). `width` is across the ladder (about 0.8); `height` reaches from `at` to the floor the ladder delivers onto. The bake stops if the foot has no ground under it, or if 1 m past the rungs at the top there is no floor with 2 m of room. A ladder that goes nowhere on purpose (the alley's) says `nowhere: true`: the bake then checks only its foot, `height` reaches its top rung, and a climber hangs there. Names are unique across the plaza, like points.
- Two point names are read by the game, not only by screenshots: `ball-spot` is where the soccer ball rests (design.md D30; `TF` has it, in the trench), and `robot-route-0`, `-1`, ... are the corners the street cleaner drives round, in order (D31; `SO` has four). Do not reuse them.
- Spawns are the blockout's and are not yours to change.

| Fragment | Zones it owns (blockout) | Asset group | Greybox it may replace |
|---|---|---|---|
| `C` | C: the Root and the sunken court | `assets/root/` | court-floor, court-step-1..3, root-stack, grove-bed-north, grove-bed-south |
| `M` | M: market lane | `assets/market/` | none (the lane and stall rows are air; stalls are props) |
| `A1P` | A1, P: the alley and the pocket yard | `assets/alley/` | yard-wall-south, yard-wall-east |
| `TF` | T, F: service trench and footbridge | `assets/trench/` | trench-floor, trench-landing-west/east, trench-ramp-west/east, footbridge |
| `K` | K, R1: catwalk loop and ramp R1 | `assets/catwalk/` | k-r1-landing, k-market, k-terrace, k-alley, k-yard, k-spur, root-balcony, k-roof-stairs, r1 |
| `G` | G: roof garden | `assets/garden/` | greenhouse, solar-canopy |
| `D` | D: cart depot | `assets/depot/` | depot-shed, depot-bed-north, depot-bed-south |
| `SO` | S, O, site: service lane, overlook, the basin | `assets/lane/` | plaza-floor, north-floor, wall-west, wall-east |
| `B12` | B1, B2: stack housing and tenement | `assets/housing/` | b1, b2-front, b2-rear |
| `B3` | B3, R2: hab block and ramp R2 | `assets/hab/` | b3-podium, b3-landing, b3-tower, r2 |
| `props` | none | `assets/props/` | none: places every prop of the blockout |
| `foliage` | none | `assets/foliage/` | none: plants over every zone |
| `extras` | none | none (the kit, the depot's truck, the demo assets) | none: places the assets no other fragment used |

**What you own:** your fragment file and your asset group directory. **What you never edit:** `scenes/sump.js`, `scenes/sump.blockout.js`, `src/`, `assets/grey/`, `assets/kit/`, another group's directory or another fragment. If you need a change there, say so in your report.

**Not placed by any fragment:** `props/soccer-ball` and `props/street-cleaner` are drawn by the client where the server's ball and the robot's route put them (`src/client/movers.js`), so they set `collision: false` and appear in no scene. `root/server-room` is the furniture of the room in the Root's stack (D29), placed by `C`.

**Props.** The `props` fragment places, for every prop the blockout lists, the asset `props/<kind>` (`stall`, `kei-truck`, `golf-cart`, `vending-machine`, `planter`, `lamp-post`, `ac-unit`, `crate`). Each starts as a stub of the right footprint with a yellow plate on its front (`assets/props/_stub.js`); its owner replaces the stub's file with the real thing, keeping the footprint (`propKinds` in the blockout), the origin at the middle of its base and the front toward +Z, and it appears everywhere. Zone authors do not place the blockout's props again; extra dressing of your own (a sign, a pipe run, a pile of crates) goes in your own fragment.

**Foliage.** The `foliage` fragment adds plants everywhere and replaces nothing. Plants that should not stop a player set `collision: false`; tree trunks and planting beds that should, collide.

**The zone's brief** is in `scenes/sump.blockout.js` under `zones.<zone>`: a summary, the intent (what the player should feel and see), and the list of assets to build with their sizes. Read it first.

## 8. Budgets, and what the mesher is bad at

| Budget | Aim for |
|---|---|
| Drawn triangles per zone | under 30 000 (the whole plaza: 300 000) |
| Collision triangles per zone | as few as possible; the whole plaza: 100 000. Use a plain `collisionTree` |
| Bake time per asset | under 10 s (`npm run bake` prints it per asset; `scripts/look.mjs` too) |

Where triangles go: a flat face costs two triangles whatever its size (flat areas are merged), so boxes are nearly free. Round things cost per cell of surface, so a cylinder on a fine grid, a soft asset, or any curve at a small `cellSize` is expensive. Thin geometry costs what you write: a `tube` is 2 x sides per segment, a `grating` 12 per bar.

Where bake time goes: the grid is sampled everywhere inside the asset's bounds, so time grows with the VOLUME divided by `cellSize` cubed, times the number of parts a union must test. A 40 m building at 0.25 m cells is about 2 s; the same at 0.125 is eight times that. Large and simple: coarse cells. Small and detailed: a separate asset with fine cells.

What the sharp mesher is bad at (docs/bake.md has the measurements):

- **Rotated blocks that cross.** A box turned about one axis is exact; edges oblique to all three axes keep bevels of a few cm, and where two turned blocks cross at a narrow angle the tip bakes with a bump. Build square to the grid and turn the whole asset with yaw.
- **Features off the grid.** Faces on multiples of the cell size come out exact. Two parallel faces closer together than one cell (a 12 cm jamb, a step of 0.1 m at 0.25 m cells) fall in one cell and bake as one slant. Keep every step, ledge and gap at least a cell, better two.
- **Walls thinner than a cell.** Anything thinner than about two cells breaks up or vanishes; the bake warns for a thin primitive but cannot see a thin wall left between two cuts. Make walls two cells thick, use a smaller `cellSize`, or use thin geometry.
- **A solid thinning to nothing**, such as the toe of a ramp at ground level: bury it (the 0.5 m foundation).

## 9. Level rules

The plaza must stay a place a third-person character can use. The blockout's checker proved these on the greybox; keep them true when you replace it.

- **Ramps at most 30 degrees.** Stairs are drawn as steps and collide as a ramp (`kit/stairs`).
- **A step the player should climb is at most 0.3 m.** Kerbs 0.15 to 0.3 m.
- **Anything from 0.35 to 0.7 m high blocks the player** (it cannot be stepped up) while looking as if it could be. Avoid that range unless blocking is meant; make a low barrier 0.9 m or more, or under 0.3.
- **Nothing roofs a walkway below 6 m** above the walking surface, except a volume marked `underpass` in the blockout (the footbridge). The camera rides 4 m up and 8 m back; a low roof traps it. Awnings stay over the stalls or above 4.5 m.
- **Alleys at least 3.5 m wide** and open to the sky; the blockout's `lane` volumes (4.5 m tall) stay empty: nothing stands, hangs or collides in them.
- **No wedges.** Do not leave space under a ramp or a sloping roof that a player can walk into; close it with a wall. The character controller copes badly with being wedged under a slope.
- **Spawns stay clear**: the ring of twelve spawns on the court floor at radius 8 needs 2 m of headroom and a capsule's width.
- **Railings, not walls,** on catwalks and bridges, so the camera can hang outside them.
- No post or support stands in a lane or in the trench's middle 4 m.

## 10. Looking at your work

```bash
OUT=$(mktemp -d)                      # pictures go here, never into the repository
npm run bake                          # every asset (defaults) and scene; prints triangles, times and warnings
# Your asset as baked with its defaults:          public/baked/<group>/<name>.png and .json
# Your asset with the params a placement uses:
node scripts/look.mjs --asset market/stall --params '{"shutter":true}' --seed 4 --out "$OUT/stall.png"
# Your zone in the baked plaza (x0,z0,x1,z1 in metres; --y to lift the roof off; --collision for what is collided with):
node scripts/look.mjs --scene sump --box 28,-16,40,18 --out "$OUT/market.png"
node scripts/look.mjs --scene sump --box 28,-16,40,18 --collision --out "$OUT/market.col.png"
echo "$OUT"
```

Open every PNG with the Read tool. How to read a sheet (docs/looking.md has more):

- Four orthographic views at one scale: FRONT (camera on +Z, +X to the right), SIDE (camera on +X, +Z to the left), TOP (+X right, +Z down the page), BACK 3/4 (from the back-left, above).
- The orange capsule is the player (2 m by 1 m). Grid squares are 1 m, or 10 m on a sheet wider than 40 m.
- **Magenta** on an asset's sheet is a face seen from behind: inside-out triangles or a hole. On a `--scene` sheet the box's own cuts are dark grey instead.
- The report (`.json`, or the line `look.mjs` prints): triangles, collision triangles, bounds, `closed`, `components` (more than one is a floating part, unless you meant it), and warnings.

A small asset next to the figure is small on the sheet; pass `--size 2400x1800` to see it better. Screenshots of the running game (`scripts/shot.mjs`) and how to serve the Sump as the level are in docs/looking.md and docs/bake.md ("The Sump scene"); use the ports you were given.

Before you finish: `npm run bake` passes (every scene check: spawns, bounds, placements), `npm test` passes, and you have looked at your zone from at least two boxes and your assets' sheets.

## 11. The kit (`assets/kit/`)

Parameterised, seeded, axis-aligned pieces to build from. Place them directly from a fragment, or call one from your own asset and add to it. Every piece checks its params and throws a sentence. Defaults in brackets.

| Asset | Params | Notes |
|---|---|---|
| `kit/shell` | `width` [12], `depth` [8] (multiples of 0.5), `floors` [6], `windows` ['grid' \| 'ribbon' \| 'none'], `windowWidth` [1.5], `windowHeight` [1.5], `sill` [1], `spacing` [3], `recess` [0.5], `ground` ['shop' \| 'same' \| 'blank'], `ledges` [true], `parapet` [1], `lit` [0.25], `walls` ['concrete.pale'], `trim` ['concrete'], `glass` ['window.dark'], `light` ['window.warm'] | A building `floors` x 3.5 m tall plus parapet, origin at the middle of its footprint, front +Z. Recessed windows on every face with a seeded share lit; a shop front on the ground floor; a ledge at every floor line (0.25 m proud); a parapet round a sunken roof. Collides as one plain box. About 2 s at 38 x 40 x 20 m |
| `kit/catwalk` | `length` [6], `width` [2.5] (multiples of 0.25), `railings` ['both' \| 'left' \| 'right' \| 'none'], `bay` [2], `grate`, `steel`, `rail` | A straight run along +Z from the origin, walking surface at y = 0 (place it at deck height, y = 6). Grating on edge and cross beams, open railings ('left' is +X). Collides as a 0.25 m deck plus 1.1 m walls at the railings. No supports: add your own |
| `kit/stairs` | `rise` [3], `run` [6], `width` [2.5], `step` [0.25], `foundation` [0.5; 0.25 off a catwalk], `sides` ['none' \| 'left' \| 'right' \| 'both'], `railings` ['both' ...], `material`, `wall`, `rail` | Steps climbing toward +Z from the origin (the bottom step's front edge), solid underneath. Collides as a ramp half a riser above each tread's front, plus walls at railings and sides. Refuses steeper than 30 degrees |
| `kit/low-wall` | `length` [6], `height` [1], `thickness` [0.375], `material` ['concrete'], `coping` ['concrete.pale'], `holes` [false], `holeWidth` [0.5], `holeSpacing` [1], `holeBottom` [0.25] | A wall along X with a coping 0.125 m proud; optional row of openings (a breeze-block screen, drains). Collides as itself. Mind the 0.35 to 0.7 m range |
| `kit/pipe-run` | `length` [8], `pipes` [3], `radius` [0.1], `spacing` [0.3], `standoff` [0.2], `vertical` [false], `bracketSpacing` [2], `materials` [['metal', 'rust', 'metal.dark', 'copper.patina']], `bracket` | Pipes along +X (or up +Y) standing off a wall in the plane z = 0, on brackets; seeded radii and materials. Thin; collides with nothing |
| `kit/neon-sign` | `width` [1.5], `height` [0.8], `glow` ['neon.pink'], `accent` ['neon.white'], `frame` ['metal.black'], `lines` [2], `blade` [false] | A glowing panel in a frame, flat on a wall at z = 0 facing +Z, centred on the origin; seeded bars for lettering. `blade: true` sticks out along +Z, lit both sides. Thin; collides with nothing |
| `kit/cable` | `to` [[8, 0, 0]] (an offset), `sag` [0.8], `count` [1], `spread` [0.15], `radius` [0.025], `materials` | One cable or a seeded sagging bundle from the origin to `to`; no yaw needed. Thin; collides with nothing. Keep the lowest point above 4.5 m over a lane |

From another asset (copy the kit module's `cellSize` and `collisionCellSize` onto yours, since they are per module):

```js
import shell from '../kit/shell.js'
import { box, translate, union } from '../../src/bake/sdf.js'

export default {
  collisionCellSize: 0.5,
  build(params, rng) {
    const { tree, thin, collisionTree } = shell.build({ width: 20, depth: 9, floors: 8, walls: 'plaster.pink' }, rng)
    const sign = translate([0, 4, 4.75], box([6, 1.5, 0.5], 'concrete.dark'))
    return { tree: union(tree, sign), thin, collisionTree }
  },
}
```

The greybox's own pieces (`grey/block`, `grey/slab`, `grey/deck`, `grey/ramp`) are for the greybox; build your zone from the kit and your own assets.

## 12. Worked example 1: an asset

A caged wall lamp for the trench (zone T asks for one every 8 m, 2 m above the floor), `assets/trench/wall-light.js`. It shows a small asset on a fine grid, an emissive part, thin wires the grid could never hold, and an asset that collides with nothing.

```js
// A caged wall lamp for the trench: about every 8 m, 2 m above the floor
// (scenes/sump.blockout.js, zone T, 'wall-light').
//
// The lamp hangs on the plane z = 0 (the wall) and faces +Z; the origin is
// the middle of its back plate. It is small, so it asks for a 5 cm grid and
// keeps every solid part at least two cells (10 cm) thick. Nobody can reach
// it, so nothing collides.

import { box, sphere, translate, union } from '../../src/bake/sdf.js'
import { mergeMeshes, tube } from '../../src/bake/thin.js'

export default {
  cellSize: 0.05,
  collision: false,

  build({ glow = 'lamp.sodium' } = {}) {
    const plate = translate([0, 0, 0.05], box([0.3, 0.3, 0.1], 'metal.dark'))
    const hood = translate([0, 0.125, 0.15], box([0.25, 0.1, 0.2], 'metal.dark'))
    const bulb = translate([0, -0.01, 0.17], sphere(0.07, glow))
    // The cage: four bent wires from the plate round the bulb, far too thin
    // for any grid, so they are tubes (thin geometry, drawn as written).
    const wires = [-0.08, 0.08].flatMap((x) => [-0.08, 0.06].map((y) =>
      tube([[x, y, 0.1], [x, y, 0.24], [x * 0.4, y * 0.4, 0.26]], 0.008, { material: 'metal', sides: 4 })))
    return { tree: union(plate, hood, bulb), thin: mergeMeshes(wires) }
  },
}
```

Checked with `node scripts/look.mjs --asset trench/wall-light --out "$OUT/wl.png"`: 226 triangles, nothing to collide with, no warnings. (A first version had a back plate 5 cm thick on the 5 cm grid, and the bake warned "1 box of 'metal.dark' 0.050 m thick: under two cells"; that warning is the bake telling you the part will break up.)

Placed on the trench's north wall (the face of the north ground slab, z = 24, facing south) every 8 m, 2 m above the floor at y = -3, in the TF fragment:

```js
placements: [-35, -27, -19, -11, -3, 5, 13, 21].map((x, i) => ({ asset: 'trench/wall-light', at: [x, -1, 24], yaw: Math.PI, seed: i })),
```

## 13. Worked example 2: a fragment

B1, the stack housing, as a kit shell instead of its greybox block, with a row of neon signs on its south face above the catwalk: `scenes/sump/B12.js`.

```js
// b1 in scenes/sump.blockout.js: centre [21, 20, 38], size [38, 40, 20], so
// its footprint runs x 2..40, z 28..48, and its south face is z = 28.
const B1 = { x: 21, z: 38, width: 38, depth: 20 }
const SOUTH_FACE = B1.z - B1.depth / 2

export default {
  replaces: ['b1'],
  placements: [
    {
      asset: 'kit/shell',
      at: [B1.x, 0, B1.z],
      seed: 11,
      params: {
        width: B1.width, depth: B1.depth, floors: 11, // 38.5 m and a 1 m parapet: under the blockout's 40
        walls: 'plaster.cream', trim: 'concrete.stained', lit: 0.3,
        ground: 'blank', // the terrace side is dressed by the alley and the catwalk
        ledges: false, // the catwalk runs along the south face at +6 m; a ledge would hang over its deck
      },
    },
    // A sign every 6 m along the south face, 9 m up (3 m above the catwalk
    // deck), facing south: yaw 180 degrees turns the sign's +Z face to -Z.
    ...[6, 12, 18, 24, 30, 36].map((x, i) => ({
      asset: 'kit/neon-sign',
      at: [x, 9, SOUTH_FACE],
      yaw: Math.PI,
      seed: i,
      params: { width: 2.5, height: 1, glow: ['neon.pink', 'neon.cyan', 'neon.amber'][i % 3] },
    })),
  ],
  points: { 'b12-under-signs': { x: 21, y: 6, z: 26.75 } }, // on the catwalk, k-terrace
  cameraViews: [{ name: 'b12-b1-from-court', position: [10, 3, -2], target: [21, 12, 28] }],
}
```

Checked by composing the Sump with this fragment and baking it in memory: every scene check passes, no warnings, 34 750 triangles for the whole plaza (6 400 more than the greybox), 4 s. The sheet of the box around B1 (`--box 0,20,42,50`) shows the shell with lit windows and the six signs along the catwalk.

Things to notice: the shell's origin is the middle of its footprint ON THE GROUND, so `at` is the volume's centre with y = 0, not the blockout's centre (which is half way up); a sign is built facing +Z and turned to face south with yaw π; the point and the view are named with the group's prefix; and the parapet keeps the top under the blockout's 40 m.
