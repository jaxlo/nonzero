// The Sump, measured: the plaza layout of design.md section 6 as numbers.
//
// design.md draws the plaza as a schematic that is "not to scale". This file
// is the same place with every wall, floor, ramp and prop given a position in
// metres, so that the people (and models) who write the assets all build
// against one set of measurements, and so that the layout rules can be checked
// by a program instead of by eye (design.md A5, "scenes are data").
//
// It is a BLOCKOUT: boxes and cylinders that say where things are and how big,
// not what they look like. Nothing here is drawn by the game yet.
//
//   src/bake/blockout-check.js   enforces the rules (test/blockout.test.js runs them)
//   scripts/blockout-svg.mjs     draws this file as plans, one per level
//
// AXIS CONVENTION (the one in src/shared/orientation.js)
// ------------------------------------------------------
// Right-handed, +Y up, 1 unit = 1 m. Yaw 0 faces +Z and
// forward = (sin yaw, 0, cos yaw). North is +Z.
//
// On a plan with north up the page, seen from above, +X points LEFT: WEST.
// (In a right-handed frame X x Y = Z. Look straight down, so +Y comes out of
// the page toward you, and put +Z up the page: the cross product only works
// out with +X on the left. CLAUDE.md says the same thing from the player's
// side: at yaw 0, facing north, the player's right hand, east, is -X.)
//
//                    north  +Z
//                        ^
//        west  +X  <-----+-----  -X  east
//                        |
//                    south  -Z
//
// So a positive yaw turns from north toward WEST, counter-clockwise on the
// plan: yaw +90 degrees faces west (+X), -90 faces east (-X), 180 faces south.
// Angles are stored in radians, like everywhere else in the code, and written
// as `90 * DEG` so they can be read. Camera pitch is the game camera's
// (getCameraBasisFromYaw in orientation.js): positive looks UP, so a camera
// looking down at the plaza has a negative pitch.
//
// The origin is the centre of the Root at plaza level, because the Root is the
// orientation reference of the whole place and the spawn ring surrounds it.
// The site is therefore not centred on the origin: x runs from -50 (east) to
// +40 (west), z from -22 (the overlook) to +48 (the back of the housing).
//
// WHAT THE RECORDS MEAN
// ---------------------
// volumes   Boxes (or upright cylinders, `shape: 'cylinder'`, where size is
//           [diameter, height, diameter]) given by centre and size, with a yaw
//           about +Y. `level` says which plan the volume is drawn on.
//           Two kinds are AIR, not matter:
//             lane       space that must stay empty: the walking corridor of
//                        an alley or lane. 4.5 m tall, because design.md lets
//                        market awnings start at 4.5 m.
//             prop-area  space reserved for dressing (stalls, crates, foliage).
//           Every other kind is SOLID: building, wall, structure, floor,
//           catwalk. `walkable: true` means the top face is a walking surface.
//           `holes` names other volumes whose outline is cut out of this one,
//           which is how the round court is sunk into the plaza floor and how
//           the steps around it are rings. `underpass: true` marks a short
//           span that may roof a walkway below the usual 6 m (see
//           checkClearance in the checker); the footbridge is the only one.
// ramps     A straight slope from `start` to `end` (the centres of its two
//           ends), `width` across. Solid underneath down to its lower end, so
//           nobody walks under a ramp. `kind: 'stairs'` is a hint to draw
//           steps; stairs still collide as a ramp (design.md section 6).
// The walkable surfaces of the scene are therefore: the top of every volume
// with `walkable: true`, and every ramp.
//
// spawns, landmarks   Positions are where the FEET are, on the surface. The
//           capsule's centre is 1 m higher. Landmarks are places a player can
//           stand, one or more per zone, and the checker proves each can be
//           walked to from the spawn ring.
// zones     The brief for whoever builds each zone of design.md section 6.
//           `summary` is the zone in a line. `intent` is two or three
//           sentences: what it is, what the player should feel there, and
//           what must be visible from it (for a building nobody enters, what
//           must be visible OF it). `assets` lists the kinds of asset to
//           build for it, each with a rough `size` [width, height, depth] in
//           metres, the box it should fit in, as in propKinds. `from` names
//           the volume, ramp or prop kind that size was read off, and a test
//           holds the size to it; an asset without `from` has no counterpart
//           in the blockout and its size is a first guess.
// routes    A walk that must exist from one landmark to another without
//           leaving the surfaces of one zone. The trench is one: it is a way
//           through, not two ways in.
// cameras   Eye position, yaw, pitch, and `sees`: names of volumes, ramps or
//           landmarks that should be in the picture taken from there. The
//           checker proves the camera FACES each of them, not that nothing
//           stands in between; that part was worked out by hand.
// props     `position` is the centre of the prop's base. `propKinds` gives
//           each kind a nominal size [width, height, depth]; the front of a
//           prop is its local +Z, so `yaw` says which way it faces. The checker
//           treats props as solid boxes of that size.
//
// DECISIONS MADE WHILE MEASURING (each is a question for the maintainer)
// ----------------------------------------------------------------------
// - The footbridge is an open span (confirmed by the maintainer, 2026-12-05):
//   a 0.25 m deck at plaza level, 3 m wide, with the trench running through
//   under it. The camera rule wants 6 m over every walkway and a deck at plaza
//   level over a 3 m trench leaves 2.75 m, so the rule cannot hold there. The
//   alternatives were a trench 6 m deep at the crossing (a pit, and two more
//   ramps) or an exemption; the footbridge is marked `underpass: true`, which
//   the checker allows for a span of at most 3 m with 2.5 m under it. What
//   that costs the camera is worked out at checkClearance.
// - The court is sunk 1 m by four 0.25 m steps with 1 m treads all round, so
//   it can be left in any direction and no riser is near the 0.35 m auto-step
//   limit.
// - The alley is 4 m between walls: a 3.5 m lane that stays empty plus a
//   0.5 m strip along one wall for AC units and pipes.
// - The catwalk is 2.5 m wide (the rule is 2 m). It runs above the east row
//   of market stalls instead of above the lane, which keeps the lane open
//   to the sky, and then along the face of B1.
// - Catwalk decks are 0.25 m thick with the walking surface at +6 m, so the
//   underside is at 5.75 m. For catwalk decks, and only for them, the 6 m
//   rule is measured to the deck level, as design.md words it.
// - The basin has a 12 m wall on its west and east sides, and the buildings
//   close the north, so the only way off the site is the overlook.

const DEG = Math.PI / 180

export const sump = {
  name: 'the Sump',

  // The box everything must fit in: 90 m east-west, 70 m north-south.
  // y spans the ground slabs (4 m thick below the plaza) to the top of B1.
  site: { min: [-50, -4, -22], max: [40, 40, 48] },

  // Height of each level's walking surface. The sunken court (-1) belongs to
  // the plaza level.
  levels: { trench: -3, plaza: 0, catwalk: 6, roof: 9 },

  // The brief for whoever builds each zone (see WHAT THE RECORDS MEAN).
  zones: {
    C: {
      summary: 'the Root and its sunken court; players spawn here',
      intent:
        'A dead cooling stack 25 m tall with a very large tree grown through and around it, standing in a round court sunk 1 m below the plaza. ' +
        'Every player arrives here and it is the one thing seen from every other zone, so it should feel like the centre of the place: huge, old and calm, green against concrete. ' +
        'From the court floor the player must see the stack and the balcony ring overhead, and on walking round it a way on in each direction: the gaps to the market and the depot on the east-west axis, the footbridge and the alley mouth to the north, the overlook to the south.',
      assets: [
        { kind: 'cooling-stack', size: [8, 25, 8], from: 'root-stack', note: 'cracked concrete shell standing on the court floor at -1 m, top at +24 m' },
        { kind: 'root-tree', size: [26, 18, 26], from: 'root-canopy', note: 'this is the crown, which starts 12 m up, 6 m above the balcony. Roots and trunk climb the stack below it and stay within 0.5 m of its wall where the balcony passes at +6 m' },
        { kind: 'court-steps', size: [28, 1, 28], from: 'court-step-1', note: 'the edge of the court: three ring treads 1 m deep and four 0.25 m risers, from 28 m across at the plaza down to 22 m across at -1 m' },
        { kind: 'planting-bed', size: [4, 1, 9], from: 'grove-bed-north', note: 'two, between the court and the market. The 1 m wall is what stops them being walked over; small trees stand inside the outline and break the view from the market' },
        { kind: 'planter', size: [2, 1, 2], from: 'planter', note: 'four, in the corners between the round court and the square lane' },
      ],
    },
    M: {
      summary: 'market lane',
      intent:
        'A lane 4 m wide and 30 m long against the west wall, with a row of stalls down each side and the catwalk running above the east row. ' +
        'It is the busiest and brightest place in the plaza, with the densest neon, signs and cables overhead; it should feel crowded without anything ever standing in the lane. ' +
        'Looking along the lane the player must see open plaza at both ends, and through the 5 m gap in the east row at z = 0, the Root under the catwalk spur.',
      assets: [
        { kind: 'stall', size: [3, 3, 2.5], from: 'stall', note: 'twelve, six a side, some shuttered and some open. An awning stays over the stall or starts above 4.5 m' },
        { kind: 'kei-truck', size: [1.5, 1.8, 3.4], from: 'kei-truck', note: 'one, converted to a stall and parked in the west row; the depot has a plain one' },
        { kind: 'vending-machine', size: [1, 1.9, 0.8], from: 'vending-machine', note: 'one at the north end of the west row' },
        { kind: 'hanging-sign', size: [0.2, 1.5, 1], note: 'neon signs on stall fronts and under the edge of the catwalk, above the 4.5 m the lane keeps clear' },
        { kind: 'cable-bundle', size: [7.5, 1, 0.3], note: 'sagging cables (cablePath in src/bake/thin.js) from the west wall to the catwalk railing, 7.5 m apart, strung 7 m up or higher' },
        { kind: 'lamp-post', size: [0.3, 5, 0.3], from: 'lamp-post', note: 'one at each end of the lane' },
      ],
    },
    A1: {
      summary: 'the alley: trench-side terrace, then a dog-leg north and east',
      intent:
        'A dog-leg alley: a 4 m terrace along the trench, then 11 m north between B1 and B2 on the Root\'s axis, then 15.5 m east behind B2 into the pocket yard. ' +
        'After the open court it should feel tight, tall and a little secret, with walls of 20 to 40 m on both sides and the catwalk overhead, but never cramped: the 3.5 m lane stays empty and open to the sky. ' +
        'Looking south out of the north leg the player must see the Root framed by the alley mouth; looking in from the court, the bend must hide where the alley goes.',
      assets: [
        { kind: 'ac-unit', size: [1, 0.9, 0.5], from: 'ac-unit', note: 'on the ground in the 0.5 m strip beside the lane, and hung 7 m up the walls' },
        { kind: 'pipe-run', size: [0.5, 8, 11], note: 'pipes and conduit on B1\'s wall in the 0.5 m strip along the north leg, and the same on the north wall of the east leg' },
        { kind: 'vine-curtain', size: [0.4, 12, 6], note: 'vines down the walls from above. They stop 4.5 m above the ground, where the lane begins, except in the 0.5 m strip, where they may reach it' },
        { kind: 'ladder', size: [0.6, 8, 0.3], note: 'the ladder that goes nowhere: on the wall that closes the north leg (the south face of b2-rear), from 1 m up to a blank wall at 9 m. At x = 1, clear of the catwalk deck, which ends at x = 0.5' },
      ],
    },
    P: {
      summary: 'pocket yard, a dead end with a vending-machine shrine',
      intent:
        'A yard 10 m square at the end of the alley, walled on every side but the one it is entered from, with a shrine made of three vending machines against the podium wall. ' +
        'It is a dead end on purpose, so it should feel like a find: quiet, enclosed, lit mostly by the machines, a place to stop. ' +
        'On entering, the player must see the shrine ahead and the catwalk stairs climbing to the roof garden overhead; of the plaza, only the top of the Root\'s crown shows over the south wall.',
      assets: [
        { kind: 'vending-shrine', size: [4, 3, 1.2], from: 'pocket-yard', note: 'what is built around the three machines: a step, offerings, candles, a small canopy. Against the podium wall, facing west' },
        { kind: 'vending-machine', size: [1, 1.9, 0.8], from: 'vending-machine', note: 'three, side by side, lit' },
        { kind: 'yard-wall', size: [11, 8, 1], from: 'yard-wall-south', note: 'two pieces, 11 m and 2 m long, 8 m tall and 1 m thick; the other sides are the walls of B2 and B3. No taller, or the crown of the Root is lost from the yard' },
        { kind: 'planter', size: [2, 1, 2], from: 'planter', note: 'one' },
        { kind: 'lamp-post', size: [0.3, 5, 0.3], from: 'lamp-post', note: 'one, dim' },
      ],
    },
    T: {
      summary: 'service trench, 3 m deep, a through-route from one end ramp to the other',
      intent:
        'A dry drainage channel 6 m wide and 3 m deep across the whole site: 64 m of floor with a 10 m ramp up to the plaza at each end. ' +
        'It is the low, quiet way across, a through-route and not a pit: pipes along the walls, moss, pools of low light, the plaza heard overhead. ' +
        'From the floor the player must see along the channel to daylight on the far ramp, the footbridge and the catwalk crossing above, and the crown of the Root over the south rim.',
      assets: [
        { kind: 'trench-channel', size: [64, 1, 6], from: 'trench-floor', note: 'the floor, with a shallow drain down the middle. The two sides are the 3 m faces of the ground slabs' },
        { kind: 'trench-ramp', size: [6, 3, 10], from: 'trench-ramp-west', note: 'two, mirror images, as wide as the trench: 16.7 degrees' },
        { kind: 'trench-landing', size: [3, 4, 6], from: 'trench-landing-west', note: 'two: the plaza-level ground at the head of each ramp, against the side wall' },
        { kind: 'pipe-run', size: [0.6, 0.6, 64], from: 'trench-floor', note: 'along the foot of both walls. The middle 4 m of the floor stays clear from ramp to ramp, and nothing stands under the footbridge' },
        { kind: 'moss-patch', size: [3, 0.2, 2], from: 'trench-floor', note: 'moss and damp at the foot of the walls; flat, no collision' },
        { kind: 'wall-light', size: [0.3, 0.3, 0.2], note: 'caged lamps on the walls 2 m above the floor, one about every 8 m' },
      ],
    },
    F: {
      summary: 'footbridge across the trench, an open span',
      intent:
        'A footbridge across the trench on the Root\'s north-south axis, joining the court side to the alley mouth: an open span 3 m wide and 6 m long with railings. ' +
        'It is a threshold: for a few steps the player is out over the drop, with the trench running away on both sides. ' +
        'From the deck the player must see along the trench both ways, the alley mouth ahead and the Root behind; from the trench floor, daylight on both sides of the deck.',
      assets: [
        { kind: 'footbridge-deck', size: [3, 0.25, 6], from: 'footbridge', note: 'one span with no piers. It must not be thicker or wider: 3 m long with 2.75 m under it is what the underpass exemption allows' },
        { kind: 'footbridge-railing', size: [0.1, 1.1, 6], note: 'an open railing down each side (railing in src/bake/thin.js), not a wall, so the camera can hang outside it' },
      ],
    },
    K: {
      summary: 'catwalk loop at +6 m',
      intent:
        'Steel grating 2.5 m wide at +6 m with open railings: from the top of R1 north above the market\'s east stalls, over the trench, east along the face of B1, through the alley and over the yard to stairs up to the roof garden, with a spur to a balcony ringing the Root. ' +
        'It is the plaza\'s second circuit and its gallery, so it should feel airy and exposed, with the ground showing through the deck. ' +
        'From it the player must be able to look down into every zone it passes, and see the Root from the whole of the market run and the spur.',
      assets: [
        { kind: 'catwalk-deck', size: [2.5, 0.25, 44.5], from: 'k-market', note: 'grating (grating in src/bake/thin.js) in straight runs 2.5 m wide and 0.25 m thick: 44.5, 31, 24, 18.5 and 11 m long, and a 3.5 by 3 m landing at the top of R1' },
        { kind: 'balcony-ring', size: [13, 0.25, 13], from: 'root-balcony', note: 'a ring round the stack, 13 m across outside and 8 m inside: the rim is 2.5 m wide' },
        { kind: 'catwalk-railing', size: [0.1, 1.1, 44.5], note: 'an open railing along every free edge, with gaps where runs join and at R1, the spur and the stairs' },
        { kind: 'catwalk-support', size: [0.4, 5.75, 0.4], note: 'posts under the deck, or brackets off the wall along B1 and in the alley. No post stands in a lane or in the trench' },
        { kind: 'roof-stairs', size: [2.5, 3, 6], from: 'k-roof-stairs', note: 'drawn as steps, collides as a ramp of 26.6 degrees. Its underside stays 6 m above the yard' },
      ],
    },
    G: {
      summary: 'roof garden at +9 m',
      intent:
        'The roof of the B3 podium at +9 m, 25 m by 10 m: terraced planters, a solar canopy and a small greenhouse. ' +
        'It is the one clearly solarpunk space and the reward for climbing, so it should feel bright, tended and open, the opposite of the trench. ' +
        'From the walk between the planters the player must see the Root and the court across the plaza below, with the tower of B3 closing the view behind.',
      assets: [
        { kind: 'planter', size: [2, 1, 2], from: 'planter', note: 'seven, in two rows either side of the walk' },
        { kind: 'terrace-planter', size: [12, 1.5, 2], from: 'garden-terrace-south', note: 'two stepped strips of planting, 12 m and 11 m long' },
        { kind: 'solar-canopy', size: [10, 0.5, 5], from: 'solar-canopy', note: 'panels on slim posts. The underside is at +15 m, 6 m above the garden' },
        { kind: 'greenhouse', size: [5, 3.5, 4], from: 'greenhouse', note: 'glazed, with its door in the south face' },
        { kind: 'roof-railing', size: [25, 1.1, 0.1], note: 'an open railing along the free edges of the podium roof' },
      ],
    },
    D: {
      summary: 'cart depot',
      intent:
        'A cart depot against the east wall: a long shed with a roller door on the Root\'s east-west axis and a 15 m apron in front of it, with charging bays, two golf carts, a kei truck and crates. ' +
        'It is low clutter to weave through at speed, so it should feel like a working yard: practical, a little untidy, nothing but the shed taller than the player. ' +
        'From the apron the player must see the roller door, and through the 4 m gate between the two planting beds, the Root.',
      assets: [
        { kind: 'depot-shed', size: [8, 7, 28], from: 'depot-shed', note: 'a facade, not entered. The roller door is in the middle of the west face, about 4 m wide and 3.5 m tall' },
        { kind: 'golf-cart', size: [1.2, 1.8, 2.4], from: 'golf-cart', note: 'two, in the charging bays against the shed, facing out' },
        { kind: 'kei-truck', size: [1.5, 1.8, 3.4], from: 'kei-truck', note: 'one, parked' },
        { kind: 'crate', size: [1, 1, 1], from: 'crate', note: 'seven, in loose groups with room to run between them' },
        { kind: 'charging-post', size: [0.4, 1.5, 0.4], note: 'one beside each golf cart, against the shed' },
        { kind: 'planting-bed', size: [3, 1, 12], from: 'depot-bed-north', note: 'two, screening the apron from the court, with the 4 m gate between them' },
        { kind: 'lamp-post', size: [0.3, 5, 0.3], from: 'lamp-post', note: 'one' },
      ],
    },
    S: {
      summary: 'service lane, a loop around the court',
      intent:
        'A lane 4 m wide in a square loop around the court, 36 m a side: the only vehicle route in the plaza, though the carts and trucks that use it are parked props. ' +
        'It is the open floor that everything else is seen across, so it should feel wide and easy to run, and it is kept clear of everything. ' +
        'From any point on it the player must see the Root on one hand and, on the other, the zone that side of the plaza belongs to: the market to the west, the depot to the east, the trench and the housing to the north, the overlook to the south.',
      assets: [
        { kind: 'lane-marking', size: [4, 0.05, 36], from: 'service-lane-west', note: 'paint on the plaza floor: worn edge lines and arrows; flat, no collision' },
        { kind: 'bollard', size: [0.3, 0.9, 0.3], note: 'along the outer edge of the lane and never inside it. None is placed in the blockout yet' },
        { kind: 'lamp-post', size: [0.3, 5, 0.3], from: 'lamp-post', note: 'four, outside the corners of the loop' },
      ],
    },
    O: {
      summary: 'overlook: the south edge, a drop into fog',
      intent:
        'The south edge of the plaza: a promenade 4 m deep with a railing over a drop into fog, and a skyline in silhouette far beyond it. ' +
        'It is the long view and the edge of the world, so it should feel open and a little dizzying after the walled-in plaza. ' +
        'From the railing the player must see nothing but fog and skyline to the south and, on turning round, the whole plaza with the Root in the middle of it.',
      assets: [
        { kind: 'overlook-railing', size: [62, 1.1, 0.1], from: 'overlook-promenade', note: 'an open railing along the south edge from the east wall to the foot of R1. Whether it stops the player is not decided: design.md lets a fall here end in a respawn' },
        { kind: 'skyline', size: [300, 80, 1], note: 'a silhouette beyond the fog, south of the site and outside its box, so the size is a guess and not from a volume: a few hundred triangles, no collision' },
        { kind: 'planter', size: [2, 1, 2], from: 'planter', note: 'three along the promenade; the stretch around x = 0 stays clear' },
        { kind: 'lamp-post', size: [0.3, 5, 0.3], from: 'lamp-post', note: 'three at the railing' },
      ],
    },
    B1: {
      summary: 'stack housing, the backdrop',
      intent:
        'A wall of stacked housing 38 m wide and 40 m tall that closes the north-west of the basin; a facade, nothing is entered. ' +
        'It is the backdrop that makes the basin feel deep and lived in: balconies, lit windows, washing, AC units, with the catwalk along its foot at +6 m. ' +
        'From the court and the overlook it must read as one huge inhabited face behind the trench, and its east wall is the west side of the alley.',
      assets: [
        { kind: 'housing-facade', size: [38, 40, 20], from: 'b1', note: 'two faces are seen: the south one over the terrace and the east one in the alley. The roof is seen from nowhere a player can stand' },
        { kind: 'balcony-module', size: [3, 1.2, 1], note: 'a repeating balcony with a railing and clutter, on the south face from +8 m up, clear of the catwalk and its railing' },
      ],
    },
    B2: {
      summary: 'tenement, in two blocks with the alley between them',
      intent:
        'A tenement in two blocks: a 20 m front block on the terrace and a 28 m rear block behind it, with the east leg of the alley between them. ' +
        'Its walls are what the player squeezes between, so they carry the close-up detail of the alley: pipes, AC units, vines, the ladder. ' +
        'From the court it must read as lower and older than B1, with the alley mouth a dark slot between the two buildings.',
      assets: [
        { kind: 'tenement-front', size: [12, 20, 7], from: 'b2-front', note: 'all four faces are seen: south over the terrace, west and north in the alley, east in the pocket yard' },
        { kind: 'tenement-rear', size: [26, 28, 9], from: 'b2-rear', note: 'only the south face is seen, from the alley and the yard' },
      ],
    },
    B3: {
      summary: 'hab block: a podium with the roof garden and a tower behind it',
      intent:
        'A hab block: a 9 m podium whose roof is the garden, a small wing of the same height where ramp R2 lands, and a 32 m tower closing the north side behind them. ' +
        'It is the newest and cleanest of the three buildings, the one with something growing on it. ' +
        'From the plaza the player must see green spilling over the edge of the podium, which is what says there is something up there to climb to.',
      assets: [
        { kind: 'hab-podium', size: [25, 9, 10], from: 'b3-podium', note: 'the south face is seen from the terrace and the west face is the east wall of the pocket yard. The roof is the garden floor: flat and walked on' },
        { kind: 'hab-landing', size: [4, 9, 3], from: 'b3-landing', note: 'the wing at the top of R2, level with the garden' },
        { kind: 'hab-tower', size: [25, 32, 7], from: 'b3-tower', note: 'only the south face is seen, rising 23 m above the garden' },
      ],
    },
    R1: {
      summary: 'ramp from the overlook up to the catwalk',
      intent:
        'A straight ramp 3 m wide along the overlook edge, from the south-west of the plaza up to the catwalk: 6 m in 15 m. ' +
        'It is the obvious way up and should feel like an invitation: open at the sides, the void on one hand and the plaza on the other. ' +
        'From it the player must see the Root all the way up, and the catwalk landing at the top.',
      assets: [
        { kind: 'ramp-r1', size: [3, 6, 15], from: 'r1', note: '21.8 degrees, solid underneath so that nobody walks under it, with an open railing on each side' },
      ],
    },
    R2: {
      summary: 'ramp from the terrace up to the roof garden',
      intent:
        'A straight ramp 3 m wide along the south face of the B3 podium, from the east end of the terrace up to the roof garden: 9 m in 18 m. ' +
        'It is the second way up and the quieter one, tucked against the building. ' +
        'From its foot the player must see where it leads, the green edge of the roof garden; from its top, the trench and the court behind.',
      assets: [
        { kind: 'ramp-r2', size: [3, 9, 18], from: 'r2', note: '26.6 degrees, solid underneath, with an open railing on the south side' },
      ],
    },
    site: {
      summary: 'the basin itself: ground slabs and the two side walls',
      intent:
        'The basin: two ground slabs with the trench between them, and a 12 m wall down the west and east sides. ' +
        'It is the container, so it should be plain enough for everything standing on it to read against it: stained concrete, drains, expansion joints, moss in the cracks. ' +
        'With the buildings, the side walls must close every view out of the plaza except the one to the south.',
      assets: [
        { kind: 'ground-slab', size: [90, 4, 40], from: 'plaza-floor', note: 'two: 90 by 40 m south of the trench, with the round court cut out of it, and 90 by 24 m north of it. Only the tops and the trench faces are seen' },
        { kind: 'basin-wall', size: [1, 12, 70], from: 'wall-east', note: 'two: 70 m long on the east side and 50 m on the west. Only the inner face is seen' },
      ],
    },
  },

  volumes: [
    // --- The basin: ground and side walls --------------------------------
    // The ground is 4 m thick so that the trench (3 m deep) has sides. It is
    // in pieces because the trench cuts it from wall to wall.
    { name: 'plaza-floor', zone: 'site', kind: 'floor', level: 'plaza', centre: [-5, -2, -2], size: [90, 4, 40], yaw: 0, walkable: true, holes: ['court-step-1'] },
    { name: 'north-floor', zone: 'site', kind: 'floor', level: 'plaza', centre: [-5, -2, 36], size: [90, 4, 24], yaw: 0, walkable: true },
    { name: 'wall-west', zone: 'site', kind: 'wall', level: 'plaza', centre: [39.5, 6, 3], size: [1, 12, 50], yaw: 0 },
    { name: 'wall-east', zone: 'site', kind: 'wall', level: 'plaza', centre: [-49.5, 6, 13], size: [1, 12, 70], yaw: 0 },

    // --- C: the Root and the sunken court --------------------------------
    // A round floor 22 m across at -1 m, ringed by three 1 m treads that
    // climb 0.25 m each to the plaza. Each ring is a disc with the next
    // smaller disc cut out of it.
    { name: 'court-floor', zone: 'C', kind: 'floor', level: 'plaza', shape: 'cylinder', centre: [0, -2.5, 0], size: [22, 3, 22], yaw: 0, walkable: true },
    { name: 'court-step-3', zone: 'C', kind: 'floor', level: 'plaza', shape: 'cylinder', centre: [0, -2.375, 0], size: [24, 3.25, 24], yaw: 0, walkable: true, holes: ['court-floor'] },
    { name: 'court-step-2', zone: 'C', kind: 'floor', level: 'plaza', shape: 'cylinder', centre: [0, -2.25, 0], size: [26, 3.5, 26], yaw: 0, walkable: true, holes: ['court-step-3'] },
    { name: 'court-step-1', zone: 'C', kind: 'floor', level: 'plaza', shape: 'cylinder', centre: [0, -2.125, 0], size: [28, 3.75, 28], yaw: 0, walkable: true, holes: ['court-step-2'] },
    // The dead cooling stack: 8 m across, 25 m tall, standing on the court floor.
    { name: 'root-stack', zone: 'C', kind: 'structure', level: 'plaza', shape: 'cylinder', centre: [0, 11.5, 0], size: [8, 25, 8], yaw: 0 },
    // Room for the tree's crown. Foliage only: it starts 6 m above the balcony.
    { name: 'root-canopy', zone: 'C', kind: 'prop-area', level: 'roof', shape: 'cylinder', centre: [0, 21, 0], size: [26, 18, 26], yaw: 0 },
    // Raised planting beds between the market and the court. 1 m tall, so
    // they block walking (there is no jump) and their trees break the view
    // from the market to the court. The 6 m gap between them is on the
    // Root's east-west axis; the paths either side of them are 3.5 m wide.
    { name: 'grove-bed-north', zone: 'C', kind: 'structure', level: 'plaza', centre: [23.5, 0.5, 7.5], size: [4, 1, 9], yaw: 0 },
    { name: 'grove-bed-south', zone: 'C', kind: 'structure', level: 'plaza', centre: [23.5, 0.5, -7.5], size: [4, 1, 9], yaw: 0 },

    // --- S: service lane, four legs of a square loop around the court ----
    { name: 'service-lane-west', zone: 'S', kind: 'lane', level: 'plaza', centre: [16, 2.25, 0], size: [4, 4.5, 36], yaw: 0 },
    { name: 'service-lane-east', zone: 'S', kind: 'lane', level: 'plaza', centre: [-16, 2.25, 0], size: [4, 4.5, 36], yaw: 0 },
    { name: 'service-lane-south', zone: 'S', kind: 'lane', level: 'plaza', centre: [0, 2.25, -16], size: [36, 4.5, 4], yaw: 0 },
    { name: 'service-lane-north', zone: 'S', kind: 'lane', level: 'plaza', centre: [0, 2.25, 16], size: [36, 4.5, 4], yaw: 0 },

    // --- M: market lane, against the west wall ---------------------------
    // 4 m wide, 30 m long, a row of stalls on each side.
    { name: 'market-lane', zone: 'M', kind: 'lane', level: 'plaza', centre: [34, 2.25, 1], size: [4, 4.5, 30], yaw: 0 },
    { name: 'market-stalls-west', zone: 'M', kind: 'prop-area', level: 'plaza', centre: [37.5, 1.5, 1], size: [3, 3, 30], yaw: 0 },
    { name: 'market-stalls-east', zone: 'M', kind: 'prop-area', level: 'plaza', centre: [30.5, 1.5, 1], size: [3, 3, 30], yaw: 0 },

    // --- O: overlook, the strip along the south edge ---------------------
    { name: 'overlook-promenade', zone: 'O', kind: 'prop-area', level: 'plaza', centre: [-18, 1.5, -20], size: [62, 3, 4], yaw: 0 },

    // --- D: cart depot, against the east wall ----------------------------
    // The shed's roller door is in the middle of its west face, on the
    // Root's east-west axis. Two raised beds (1 m, like the grove's) screen
    // the apron from the court and leave a 4 m gate on that axis.
    { name: 'depot-shed', zone: 'D', kind: 'building', level: 'plaza', centre: [-45, 3.5, 0], size: [8, 7, 28], yaw: 0 },
    { name: 'depot-apron', zone: 'D', kind: 'prop-area', level: 'plaza', centre: [-33.5, 1.5, 0], size: [15, 3, 28], yaw: 0 },
    { name: 'depot-bed-north', zone: 'D', kind: 'structure', level: 'plaza', centre: [-22.5, 0.5, 8], size: [3, 1, 12], yaw: 0 },
    { name: 'depot-bed-south', zone: 'D', kind: 'structure', level: 'plaza', centre: [-22.5, 0.5, -8], size: [3, 1, 12], yaw: 0 },

    // --- T and F: the trench and the footbridge --------------------------
    // The trench is the 6 m gap between plaza-floor and north-floor: one
    // floor from the foot of one end ramp to the foot of the other. Its two
    // ends are landings at plaza level where the ramps come up. The
    // footbridge is a deck across it on the Root's north-south axis, an open
    // span with nothing standing in the trench under it.
    { name: 'trench-landing-west', zone: 'T', kind: 'floor', level: 'plaza', centre: [38.5, -2, 21], size: [3, 4, 6], yaw: 0, walkable: true },
    { name: 'trench-landing-east', zone: 'T', kind: 'floor', level: 'plaza', centre: [-48.5, -2, 21], size: [3, 4, 6], yaw: 0, walkable: true },
    { name: 'trench-floor', zone: 'T', kind: 'floor', level: 'trench', centre: [-5, -3.5, 21], size: [64, 1, 6], yaw: 0, walkable: true },
    { name: 'footbridge', zone: 'F', kind: 'floor', level: 'plaza', centre: [0, -0.125, 21], size: [3, 0.25, 6], yaw: 0, walkable: true, underpass: true },

    // --- A1: the alley ----------------------------------------------------
    // First leg: the 4 m terrace between the trench and the buildings.
    // Second leg: north between B1 and B2, on the Root's north-south axis, so
    // the Root is framed by the alley mouth. Third leg: east behind the
    // front block of B2 into the pocket yard. The two inner legs are 4 m
    // between walls: this 3.5 m lane plus a 0.5 m strip for wall clutter
    // (west wall of the north leg, north wall of the east leg).
    { name: 'a1-terrace', zone: 'A1', kind: 'lane', level: 'plaza', centre: [-5, 2.25, 26], size: [88, 4.5, 4], yaw: 0 },
    { name: 'a1-leg-north', zone: 'A1', kind: 'lane', level: 'plaza', centre: [-0.25, 2.25, 33.5], size: [3.5, 4.5, 11], yaw: 0 },
    { name: 'a1-leg-east', zone: 'A1', kind: 'lane', level: 'plaza', centre: [-6.25, 2.25, 36.75], size: [15.5, 4.5, 3.5], yaw: 0 },

    // --- P: pocket yard, 10 m square, walled on every side but the alley --
    { name: 'pocket-yard', zone: 'P', kind: 'prop-area', level: 'plaza', centre: [-19, 1.5, 34], size: [10, 3, 10], yaw: 0 },
    { name: 'yard-wall-south', zone: 'P', kind: 'wall', level: 'plaza', centre: [-19.5, 4, 28.5], size: [11, 8, 1], yaw: 0 },
    { name: 'yard-wall-east', zone: 'P', kind: 'wall', level: 'plaza', centre: [-24.5, 4, 30], size: [1, 8, 2], yaw: 0 },

    // --- B1 to B3: facades only, nothing is entered ----------------------
    { name: 'b1', zone: 'B1', kind: 'building', level: 'plaza', centre: [21, 20, 38], size: [38, 40, 20], yaw: 0 },
    { name: 'b2-front', zone: 'B2', kind: 'building', level: 'plaza', centre: [-8, 10, 31.5], size: [12, 20, 7], yaw: 0 },
    { name: 'b2-rear', zone: 'B2', kind: 'building', level: 'plaza', centre: [-11, 14, 43.5], size: [26, 28, 9], yaw: 0 },
    // B3 is a 9 m podium whose roof is the garden, a small wing of the same
    // height where ramp R2 arrives, and a 32 m tower closing the north side.
    { name: 'b3-podium', zone: 'B3', kind: 'building', level: 'roof', centre: [-36.5, 4.5, 36], size: [25, 9, 10], yaw: 0, walkable: true },
    { name: 'b3-landing', zone: 'B3', kind: 'building', level: 'roof', centre: [-47, 4.5, 29.5], size: [4, 9, 3], yaw: 0, walkable: true },
    { name: 'b3-tower', zone: 'B3', kind: 'building', level: 'plaza', centre: [-36.5, 16, 44.5], size: [25, 32, 7], yaw: 0 },

    // --- G: roof garden, on top of the B3 podium -------------------------
    { name: 'greenhouse', zone: 'G', kind: 'structure', level: 'roof', centre: [-45.5, 10.75, 39], size: [5, 3.5, 4], yaw: 0 },
    // The solar canopy's underside is 6 m above the garden: the camera rule.
    { name: 'solar-canopy', zone: 'G', kind: 'structure', level: 'roof', centre: [-37, 15.25, 37.5], size: [10, 0.5, 5], yaw: 0 },
    // Two strips of terraced planters with a walk between them under the canopy.
    { name: 'garden-terrace-south', zone: 'G', kind: 'prop-area', level: 'roof', centre: [-34.5, 9.75, 33], size: [12, 1.5, 2], yaw: 0 },
    { name: 'garden-terrace-north', zone: 'G', kind: 'prop-area', level: 'roof', centre: [-34, 9.75, 39.5], size: [11, 1.5, 2], yaw: 0 },

    // --- K: the catwalk, steel grating at +6 m ----------------------------
    // Route: top of R1 -> north above the east row of market stalls ->
    // over the west trench ramp -> east along the face of B1 -> north through
    // the alley -> east above the alley into the yard -> stairs to the roof
    // garden. The spur leaves it on the Root's axis and ends at a balcony
    // ringing the stack.
    { name: 'k-r1-landing', zone: 'K', kind: 'catwalk', level: 'catwalk', centre: [29.75, 5.875, -20.5], size: [3.5, 0.25, 3], yaw: 0, walkable: true },
    { name: 'k-market', zone: 'K', kind: 'catwalk', level: 'catwalk', centre: [30.25, 5.875, 3.25], size: [2.5, 0.25, 44.5], yaw: 0, walkable: true },
    { name: 'k-terrace', zone: 'K', kind: 'catwalk', level: 'catwalk', centre: [16, 5.875, 26.75], size: [31, 0.25, 2.5], yaw: 0, walkable: true },
    { name: 'k-alley', zone: 'K', kind: 'catwalk', level: 'catwalk', centre: [-0.75, 5.875, 31], size: [2.5, 0.25, 11], yaw: 0, walkable: true },
    { name: 'k-yard', zone: 'K', kind: 'catwalk', level: 'catwalk', centre: [-8.75, 5.875, 37.75], size: [18.5, 0.25, 2.5], yaw: 0, walkable: true },
    { name: 'k-spur', zone: 'K', kind: 'catwalk', level: 'catwalk', centre: [17, 5.875, 0], size: [24, 0.25, 2.5], yaw: 0, walkable: true, holes: ['root-balcony'] },
    { name: 'root-balcony', zone: 'K', kind: 'catwalk', level: 'catwalk', shape: 'cylinder', centre: [0, 5.875, 0], size: [13, 0.25, 13], yaw: 0, walkable: true, holes: ['root-stack'] },
  ],

  ramps: [
    // 6 m up in 15 m: 21.8 degrees.
    { name: 'r1', zone: 'R1', kind: 'ramp', from: 'plaza', to: 'catwalk', start: [13, 0, -20.5], end: [28, 6, -20.5], width: 3 },
    // 9 m up in 18 m: 26.6 degrees. Runs along the south face of the podium.
    { name: 'r2', zone: 'R2', kind: 'ramp', from: 'plaza', to: 'roof', start: [-27, 0, 29.5], end: [-45, 9, 29.5], width: 3 },
    // 3 m up in 6 m: 26.6 degrees. Its underside stays 6 m above the yard.
    { name: 'k-roof-stairs', zone: 'K', kind: 'stairs', from: 'catwalk', to: 'roof', start: [-18, 6, 37.75], end: [-24, 9, 37.75], width: 2.5 },
    // 3 m up in 10 m: 16.7 degrees. As wide as the trench.
    { name: 'trench-ramp-west', zone: 'T', kind: 'ramp', from: 'trench', to: 'plaza', start: [27, -3, 21], end: [37, 0, 21], width: 6 },
    { name: 'trench-ramp-east', zone: 'T', kind: 'ramp', from: 'trench', to: 'plaza', start: [-37, -3, 21], end: [-47, 0, 21], width: 6 },
  ],

  // Twelve places on a ring of radius 8 m on the court floor, every 30
  // degrees, each facing the Root. (4 and 6.93 are 8 sin 30 and 8 cos 30.)
  spawns: [
    { name: 'spawn-n', position: [0, -1, 8], yaw: 180 * DEG },
    { name: 'spawn-nnw', position: [4, -1, 6.93], yaw: -150 * DEG },
    { name: 'spawn-wnw', position: [6.93, -1, 4], yaw: -120 * DEG },
    { name: 'spawn-w', position: [8, -1, 0], yaw: -90 * DEG },
    { name: 'spawn-wsw', position: [6.93, -1, -4], yaw: -60 * DEG },
    { name: 'spawn-ssw', position: [4, -1, -6.93], yaw: -30 * DEG },
    { name: 'spawn-s', position: [0, -1, -8], yaw: 0 },
    { name: 'spawn-sse', position: [-4, -1, -6.93], yaw: 30 * DEG },
    { name: 'spawn-ese', position: [-6.93, -1, -4], yaw: 60 * DEG },
    { name: 'spawn-e', position: [-8, -1, 0], yaw: 90 * DEG },
    { name: 'spawn-ene', position: [-6.93, -1, 4], yaw: 120 * DEG },
    { name: 'spawn-nne', position: [-4, -1, 6.93], yaw: 150 * DEG },
  ],

  landmarks: [
    { name: 'root-foot', zone: 'C', position: [0, -1, 6] },
    { name: 'grove-path', zone: 'C', position: [23.5, 0, 0] },
    { name: 'market-south-end', zone: 'M', position: [34, 0, -15] },
    { name: 'market-north-end', zone: 'M', position: [34, 0, 17] },
    { name: 'kei-truck-stall', zone: 'M', position: [35, 0, 4] },
    { name: 'overlook-rail', zone: 'O', position: [0, 0, -21.5] },
    { name: 'r1-foot', zone: 'R1', position: [12, 0, -20.5] },
    { name: 'r1-top', zone: 'R1', position: [29.75, 6, -20.5] },
    { name: 'catwalk-junction', zone: 'K', position: [30.25, 6, 0] },
    { name: 'root-balcony-south', zone: 'K', position: [0, 6, -5.25] },
    { name: 'catwalk-over-trench', zone: 'K', position: [30.25, 6, 21] },
    { name: 'catwalk-over-yard', zone: 'K', position: [-10, 6, 37.75] },
    { name: 'footbridge-middle', zone: 'F', position: [0, 0, 21] },
    // In the trench: on the west ramp where the catwalk crosses 8 m overhead
    // (the ramp is 2.1 m down at x = 30), and on the floor under the footbridge
    // (south of the trench's centre line, where its name is clear of the
    // floor's on the drawing).
    { name: 'trench-under-catwalk', zone: 'T', position: [30, -2.1, 21] },
    { name: 'under-footbridge', zone: 'T', position: [0, -3, 19.5] },
    { name: 'trench-ramp-top-west', zone: 'T', position: [38, 0, 21] },
    { name: 'trench-ramp-top-east', zone: 'T', position: [-48, 0, 21] },
    { name: 'alley-mouth', zone: 'A1', position: [0, 0, 29] },
    // The "ladder that goes nowhere" hangs on the wall that closes the north leg.
    { name: 'ladder-to-nowhere', zone: 'A1', position: [0, 0, 37.5] },
    { name: 'vending-shrine', zone: 'P', position: [-21, 0, 34] },
    { name: 'r2-foot', zone: 'R2', position: [-26, 0, 26.5] },
    { name: 'r2-top', zone: 'R2', position: [-47, 9, 29.5] },
    { name: 'roof-garden-walk', zone: 'G', position: [-30, 9, 36] },
    { name: 'greenhouse-door', zone: 'G', position: [-45.5, 9, 36] },
    { name: 'depot-roller-door', zone: 'D', position: [-39.5, 0, 0] },
  ],

  // Walks that must exist, each on the surfaces of one zone only.
  routes: [
    { name: 'trench-through', zone: 'T', from: 'trench-ramp-top-west', to: 'trench-ramp-top-east', note: 'down the west ramp, under the catwalk, along the floor, under the footbridge, up the east ramp' },
  ],

  // Viewpoints for screenshots once the place exists. Eye height 3 m above
  // the walking surface is where the game's own camera rides. Negative
  // pitch looks down.
  cameras: [
    { name: 'overview-from-south', position: [-5, 60, -75], yaw: 0, pitch: -35 * DEG, sees: ['root-stack', 'b1', 'b3-tower', 'market-lane', 'depot-shed'], note: 'the whole site from over the void' },
    { name: 'spawn-view', position: [0, 3, -16], yaw: 0, pitch: -10 * DEG, sees: ['root-stack', 'root-balcony'], note: 'what a player sees on spawning at spawn-s: the Root. The footbridge and the alley mouth are on the same axis, hidden behind the stack' },
    { name: 'market-lane-view', position: [34, 3, -20], yaw: 0, pitch: -5 * DEG, sees: ['market-lane', 'market-stalls-west', 'k-market'], note: 'down the market lane, catwalk overhead on the right' },
    { name: 'market-gap-view', position: [35, 3, 0], yaw: -90 * DEG, pitch: 0, sees: ['root-stack', 'k-spur', 'grove-path'], note: 'the Root framed by the gap in the east stalls, under the spur' },
    { name: 'alley-mouth-view', position: [0, 3, 14], yaw: 0, pitch: 0, sees: ['footbridge', 'a1-leg-north', 'k-alley', 'b2-front'], note: 'the alley mouth between B1 and B2' },
    { name: 'alley-reveal-view', position: [0, 3, 37], yaw: 180 * DEG, pitch: 0, sees: ['root-stack', 'footbridge'], note: 'looking back out of the alley: the Root on axis' },
    { name: 'yard-view', position: [-15, 4, 37], yaw: -110 * DEG, pitch: -10 * DEG, sees: ['vending-shrine', 'k-roof-stairs'], note: 'entering the yard: shrine ahead, stairs to the roof overhead' },
    { name: 'trench-west-view', position: [25, -1, 21], yaw: -90 * DEG, pitch: 0, sees: ['trench-floor', 'footbridge'], note: 'east along the trench from the foot of the west ramp: the footbridge crosses overhead and the trench carries on under it' },
    { name: 'trench-east-view', position: [-35, -1, 21], yaw: 90 * DEG, pitch: 0, sees: ['trench-floor', 'footbridge'], note: 'west along the trench from the foot of the east ramp, the footbridge 35 m ahead' },
    { name: 'spur-view', position: [33, 9, 0], yaw: -90 * DEG, pitch: -15 * DEG, sees: ['k-spur', 'root-balcony', 'root-stack'], note: 'from the catwalk junction along the spur' },
    { name: 'roof-garden-view', position: [-30, 13, 38], yaw: 142 * DEG, pitch: -15 * DEG, sees: ['root-stack', 'service-lane-north'], note: 'the reward for climbing: the court from the roof garden. The footbridge is hidden by B2 and the yard wall' },
    { name: 'depot-view', position: [-27, 3, -9], yaw: -65 * DEG, pitch: -5 * DEG, sees: ['depot-shed', 'depot-apron'], note: 'the depot apron and the roller door' },
    { name: 'overlook-view', position: [-18, 3, -12], yaw: 180 * DEG, pitch: -5 * DEG, sees: ['overlook-promenade'], note: 'the railing and the void beyond it' },
    { name: 'r1-view', position: [8, 3, -20.5], yaw: 90 * DEG, pitch: 0, sees: ['r1', 'k-r1-landing'], note: 'up ramp R1 to the catwalk' },
  ],

  // Nominal sizes [width, height, depth] in metres, front = local +Z. These
  // are the boxes an asset should fit in, and the boxes the checker uses.
  propKinds: {
    'kei-truck': { size: [1.5, 1.8, 3.4] },
    'golf-cart': { size: [1.2, 1.8, 2.4] },
    // Awnings stay on the stall or above 4.5 m (design.md section 6).
    stall: { size: [3, 3, 2.5] },
    'vending-machine': { size: [1, 1.9, 0.8] },
    planter: { size: [2, 1, 2] },
    'lamp-post': { size: [0.3, 5, 0.3] },
    'ac-unit': { size: [1, 0.9, 0.5] },
    crate: { size: [1, 1, 1] },
  },

  props: [
    // Market, west row: backs to the wall, facing east. The kei truck is the
    // stall-conversion from design.md, parked along the lane.
    { kind: 'stall', position: [37.75, 0, -12], yaw: -90 * DEG },
    { kind: 'stall', position: [37.75, 0, -8], yaw: -90 * DEG },
    { kind: 'stall', position: [37.75, 0, -4], yaw: -90 * DEG },
    { kind: 'stall', position: [37.75, 0, 0], yaw: -90 * DEG },
    { kind: 'kei-truck', position: [37.5, 0, 4], yaw: 0 },
    { kind: 'stall', position: [37.75, 0, 8], yaw: -90 * DEG },
    { kind: 'stall', position: [37.75, 0, 12], yaw: -90 * DEG },
    { kind: 'vending-machine', position: [38.5, 0, 15], yaw: -90 * DEG },
    // Market, east row: facing west, under the catwalk. The 5 m gap at
    // z = 0 is the way through to the court.
    { kind: 'stall', position: [30.25, 0, -12], yaw: 90 * DEG },
    { kind: 'stall', position: [30.25, 0, -8], yaw: 90 * DEG },
    { kind: 'stall', position: [30.25, 0, -4], yaw: 90 * DEG },
    { kind: 'stall', position: [30.25, 0, 4], yaw: 90 * DEG },
    { kind: 'stall', position: [30.25, 0, 8], yaw: 90 * DEG },
    { kind: 'stall', position: [30.25, 0, 12], yaw: 90 * DEG },
    { kind: 'lamp-post', position: [36.5, 0, -15], yaw: 0 },
    { kind: 'lamp-post', position: [36.5, 0, 17], yaw: 0 },

    // Court: a planter in each corner between the round court and the
    // square lane, lamp posts outside the lane. The south-west post stands
    // half a metre north of the others' line, clear of the flank of R1.
    { kind: 'planter', position: [11.5, 0, 11.5], yaw: 0 },
    { kind: 'planter', position: [-11.5, 0, 11.5], yaw: 0 },
    { kind: 'planter', position: [11.5, 0, -11.5], yaw: 0 },
    { kind: 'planter', position: [-11.5, 0, -11.5], yaw: 0 },
    { kind: 'lamp-post', position: [19, 0, -18.5], yaw: 0 },
    { kind: 'lamp-post', position: [-19, 0, -19], yaw: 0 },
    { kind: 'lamp-post', position: [19, 0, 13.5], yaw: 0 },
    { kind: 'lamp-post', position: [-19.5, 0, 13.5], yaw: 0 },

    // Overlook promenade. The stretch around x = 0 stays clear: it is the
    // south end of the Root's axis.
    { kind: 'planter', position: [6, 0, -20.5], yaw: 0 },
    { kind: 'planter', position: [-20, 0, -20.5], yaw: 0 },
    { kind: 'planter', position: [-40, 0, -20.5], yaw: 0 },
    { kind: 'lamp-post', position: [10, 0, -21], yaw: 0 },
    { kind: 'lamp-post', position: [-10, 0, -21], yaw: 0 },
    { kind: 'lamp-post', position: [-30, 0, -21], yaw: 0 },

    // Depot: two golf carts in the charging bays against the shed, facing
    // out (west); a parked kei truck; crates to weave through.
    { kind: 'golf-cart', position: [-39.5, 0, 4], yaw: 90 * DEG },
    { kind: 'golf-cart', position: [-39.5, 0, 7], yaw: 90 * DEG },
    { kind: 'kei-truck', position: [-38.5, 0, -6], yaw: 90 * DEG },
    { kind: 'crate', position: [-30, 0, -8], yaw: 0 },
    { kind: 'crate', position: [-31.5, 0, -8.5], yaw: 20 * DEG },
    { kind: 'crate', position: [-29.5, 0, -5.5], yaw: 0 },
    { kind: 'crate', position: [-36, 0, -10], yaw: 0 },
    { kind: 'crate', position: [-33, 0, 8], yaw: 0 },
    { kind: 'crate', position: [-34.5, 0, 9], yaw: -15 * DEG },
    { kind: 'crate', position: [-29, 0, 6], yaw: 0 },
    { kind: 'lamp-post', position: [-26.5, 0, 11.5], yaw: 0 },

    // Alley, north leg: ground units in the 0.5 m strip on B1's wall, and
    // units hung 7 m up the same wall, above the lane and clear of the
    // catwalk on the other side.
    { kind: 'ac-unit', position: [1.75, 0, 30.5], yaw: -90 * DEG },
    { kind: 'ac-unit', position: [1.75, 0, 33], yaw: -90 * DEG },
    { kind: 'ac-unit', position: [1.75, 7, 31.5], yaw: -90 * DEG },
    { kind: 'ac-unit', position: [1.75, 7, 36], yaw: -90 * DEG },
    // Alley, east leg: ground units in the strip on the north wall, hung
    // units on the south wall (the back of B2's front block).
    { kind: 'ac-unit', position: [-5, 0, 38.75], yaw: 180 * DEG },
    { kind: 'ac-unit', position: [-9, 0, 38.75], yaw: 180 * DEG },
    { kind: 'ac-unit', position: [-6, 7, 35.25], yaw: 0 },
    { kind: 'ac-unit', position: [-11, 7, 35.25], yaw: 0 },

    // Pocket yard: three vending machines against the podium wall, facing
    // west into the yard; a planter and a lamp.
    { kind: 'vending-machine', position: [-23.6, 0, 33], yaw: 90 * DEG },
    { kind: 'vending-machine', position: [-23.6, 0, 34.2], yaw: 90 * DEG },
    { kind: 'vending-machine', position: [-23.6, 0, 35.4], yaw: 90 * DEG },
    { kind: 'planter', position: [-15.5, 0, 30.5], yaw: 0 },
    { kind: 'lamp-post', position: [-20, 0, 30], yaw: 0 },

    // Roof garden: two rows of planters. The strip from R2's landing to the
    // greenhouse and the head of the catwalk stairs stay clear.
    { kind: 'planter', position: [-30, 9, 33], yaw: 0 },
    { kind: 'planter', position: [-33, 9, 33], yaw: 0 },
    { kind: 'planter', position: [-36, 9, 33], yaw: 0 },
    { kind: 'planter', position: [-39, 9, 33], yaw: 0 },
    { kind: 'planter', position: [-30, 9, 39.5], yaw: 0 },
    { kind: 'planter', position: [-34, 9, 39.5], yaw: 0 },
    { kind: 'planter', position: [-38, 9, 39.5], yaw: 0 },
  ],
}
