// Layout rules for a blockout scene (scenes/sump.blockout.js), as code.
//
// A blockout is a list of boxes, ramps, points and props. Whether it is a
// place a third-person character can actually use is a set of questions with
// yes/no answers: can every landmark be walked to, is every alley wide enough,
// does anything hang too low over the camera. design.md (A5, section 6) asks
// for those answers to come from a program, because the layout will be edited
// by models that cannot see it. Each rule below is one exported function that
// takes a scene and returns a list of problems as sentences; an empty list
// means the rule holds. `checks` collects them and test/blockout.test.js runs
// every one against the real scene.
//
// How it works: one coarse grid
// -----------------------------
// Most rules are questions about what is above and below a spot on the map.
// So the site is cut into square cells of 0.5 m, and for each cell the checker
// records its COLUMN: every solid thing whose outline contains the cell's
// centre, as a vertical interval { name, zone, bottom, top, walkable, ... }. A
// building is one tall interval; the ground is an interval from -4 m up to
// 0; a catwalk deck is a thin interval at +6 m (and the only kind with
// `deck` set); a ramp is an interval whose top depends on where along the
// ramp the cell is (`top` is the height at the cell's centre; `topAt(x, z)`
// gives it at any other point). Props count as solid boxes of their kind's
// nominal size. Volumes of kind `lane` and `prop-area` are air and do not
// appear in columns.
//
// With columns in hand the rules are short:
//   - two intervals in one column that overlap vertically are two solids in
//     the same place;
//   - the player can STAND on a walkable top if nothing occupies the 2 m
//     above it. Things up to one step (0.35 m, the controller's auto-step in
//     design.md D19) higher are steps, not obstacles;
//   - the player FITS if that is also true of the eight cells around, which
//     accounts for the capsule being 1 m wide (a cell is 0.5 m, the capsule's
//     radius);
//   - walking is moving to one of the four neighbouring cells whose surface
//     is within one step up or down, and reachability is a flood fill of
//     that. A ROUTE is the same fill kept to the surfaces of one zone, which
//     proves a way through a place and not merely a way to it;
//   - whatever is in the column above the player's head is a roof, and its
//     height above the feet is the camera clearance.
//
// What a grid costs: anything narrower than a cell can slip between two cell
// centres, and round outlines are judged by cell centres. For walking that is
// harmless, and the scene keeps its walls and floors on the half-metre. For
// the two rules about things being in each other's way (overlaps, clear
// lanes) it is not: a lamp post is 0.3 m across and stands wherever it
// likes. Those two rules use the same columns on a grid four times finer.
// This is a check of a layout, not of the final collision mesh; design.md A5
// asks for the same flood fill over the baked mesh later.
//
// The coordinate convention is the game's (src/shared/orientation.js):
// right-handed, +Y up, yaw 0 faces +Z, forward = (sin yaw, 0, cos yaw).

/** The numbers the rules use, each from design.md. */
export const RULES = Object.freeze({
  cell: 0.5, // grid resolution in metres; also the capsule's radius
  fineCell: 0.125, // grid for overlaps and lanes: under half the thinnest prop (a 0.3 m lamp post)
  playerHeight: 2, // the capsule is 2 m tall
  stepHeight: 0.35, // auto-step of the character controller (D19)
  maxRampDegrees: 30, // section 6: ramps stay at or below about 30 degrees
  minLaneWidth: 3.5, // section 6: alleys are at least 3.5 m wide
  minClearance: 6, // section 6: nothing roofs a walkable area below 6 m
  maxDeckThickness: 0.25, // a catwalk this thin is measured to its deck level, a thicker one to its underside
  // The exemption from the 6 m for a volume marked `underpass: true`, such as
  // a footbridge over a trench. checkClearance says where the 3 m comes from.
  maxUnderpassLength: 3, // the roof's shorter side on the plan: the stretch walked under
  minUnderpassClearance: 2.5, // feet to underside: the 2 m capsule and half a metre of air
  minCatwalkWidth: 2,
  cameraHalfFovDegrees: 45, // a target this far off a camera's axis is out of frame
})

const AIR_KINDS = ['lane', 'prop-area']

// Slack for comparing heights that were computed with floating point.
const EPS = 1e-6

// Slack for a height that a person typed: half a centimetre, which is what two
// decimal places can say. A point on a ramp is rarely at a round height.
const TYPED_EPS = 0.005

// ---------------------------------------------------------------------------
// Outlines: the shape of a thing seen from above
// ---------------------------------------------------------------------------

/**
 * A rectangle (or circle) on the ground plane, possibly turned by a yaw.
 * The rectangle's local axes are the thing's own: local +Z is its forward.
 */
function outline(x, z, sizeX, sizeZ, yaw = 0, round = false) {
  return { x, z, halfX: sizeX / 2, halfZ: sizeZ / 2, cos: Math.cos(yaw), sin: Math.sin(yaw), round }
}

/** World (x, z) to the outline's local (x, z). */
function toLocal(o, x, z) {
  const dx = x - o.x
  const dz = z - o.z
  return [dx * o.cos - dz * o.sin, dx * o.sin + dz * o.cos]
}

function contains(o, x, z) {
  const [lx, lz] = toLocal(o, x, z)
  if (o.round) return lx * lx + lz * lz < o.halfX * o.halfX
  return Math.abs(lx) < o.halfX && Math.abs(lz) < o.halfZ
}

/** The four corners of an outline as world [x, z] pairs (a circle gives its bounding square). */
export function corners(o) {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => {
    const lx = sx * o.halfX
    const lz = sz * o.halfZ
    return [o.x + lx * o.cos + lz * o.sin, o.z - lx * o.sin + lz * o.cos]
  })
}

export function volumeOutline(v) {
  return outline(v.centre[0], v.centre[2], v.size[0], v.size[2], v.yaw, v.shape === 'cylinder')
}

/** A ramp's outline is a rectangle whose local +Z runs from its start to its end. */
export function rampOutline(r) {
  const dx = r.end[0] - r.start[0]
  const dz = r.end[2] - r.start[2]
  return outline((r.start[0] + r.end[0]) / 2, (r.start[2] + r.end[2]) / 2, r.width, Math.hypot(dx, dz), Math.atan2(dx, dz))
}

export function propOutline(p, propKinds) {
  const [width, , depth] = propKinds[p.kind].size
  return outline(p.position[0], p.position[2], width, depth, p.yaw)
}

// ---------------------------------------------------------------------------
// Solids and the grid of columns
// ---------------------------------------------------------------------------

/**
 * Everything in the scene that is matter, in one list with one shape:
 * an outline, the outlines cut out of it, a bottom height, and a top height
 * that may depend on the position (ramps).
 */
function solids(scene) {
  const volumes = new Map(scene.volumes.map((v) => [v.name, v]))
  const list = []
  for (const v of scene.volumes) {
    if (AIR_KINDS.includes(v.kind)) continue
    const top = v.centre[1] + v.size[1] / 2
    list.push({
      name: v.name,
      outline: volumeOutline(v),
      // A hole is the OUTER outline of the named volume (its own holes are
      // ignored), which is what makes nested rings work.
      holes: (v.holes ?? []).filter((n) => volumes.has(n)).map((n) => volumeOutline(volumes.get(n))),
      zone: v.zone,
      bottom: v.centre[1] - v.size[1] / 2,
      topAt: () => top,
      walkable: v.walkable === true,
      // The two exemptions of the clearance rule, each only for a volume of
      // the shape the exemption was written for: a thin deck, a short span.
      deck: v.kind === 'catwalk' && v.size[1] <= RULES.maxDeckThickness + EPS,
      underpass: v.underpass === true && Math.min(v.size[0], v.size[2]) <= RULES.maxUnderpassLength + EPS,
    })
  }
  for (const r of scene.ramps) {
    const o = rampOutline(r)
    list.push({
      name: r.name,
      outline: o,
      holes: [],
      zone: r.zone,
      // Solid down to its lower end: a wedge.
      bottom: Math.min(r.start[1], r.end[1]),
      // Local z runs from -halfZ at the start to +halfZ at the end.
      topAt: (x, z) => r.start[1] + (r.end[1] - r.start[1]) * (toLocal(o, x, z)[1] / (2 * o.halfZ) + 0.5),
      walkable: true,
    })
  }
  scene.props.forEach((p, i) => {
    const kind = scene.propKinds[p.kind]
    if (!kind) return // reported by checkNames
    const top = p.position[1] + kind.size[1]
    list.push({ name: `${p.kind} #${i}`, outline: propOutline(p, scene.propKinds), holes: [], bottom: p.position[1], topAt: () => top, walkable: false })
  })
  return list
}

/**
 * The site as columns. Cell (i, j) covers x from min.x + (i - 1) * cell, so
 * row and column 0 and the last ones lie just OUTSIDE the site: their columns
 * are empty unless something sticks out, and stepping into them is how the
 * fall rule notices an open edge.
 *
 * Every rule that needs the grid builds its own (about 20 ms for the Sump,
 * 200 ms at the fine resolution). Caching it per scene would be faster and
 * would also hand a stale grid to anyone who edits a scene object and checks
 * it again.
 */
function gridOf(scene, cell = RULES.cell) {
  const [minX, , minZ] = scene.site.min
  const [maxX, , maxZ] = scene.site.max
  const nx = Math.round((maxX - minX) / cell) + 2
  const nz = Math.round((maxZ - minZ) / cell) + 2
  const columns = Array.from({ length: nx * nz }, () => [])
  const centre = (i, j) => [minX + (i - 0.5) * cell, minZ + (j - 0.5) * cell]
  const clamp = (n, max) => Math.min(Math.max(n, 0), max)

  for (const s of solids(scene)) {
    // Only the cells near the outline need testing.
    const reach = Math.hypot(s.outline.halfX, s.outline.halfZ)
    const i0 = clamp(Math.floor((s.outline.x - reach - minX) / cell), nx - 1)
    const i1 = clamp(Math.ceil((s.outline.x + reach - minX) / cell) + 1, nx - 1)
    const j0 = clamp(Math.floor((s.outline.z - reach - minZ) / cell), nz - 1)
    const j1 = clamp(Math.ceil((s.outline.z + reach - minZ) / cell) + 1, nz - 1)
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const [x, z] = centre(i, j)
        if (!contains(s.outline, x, z) || s.holes.some((h) => contains(h, x, z))) continue
        columns[i + j * nx].push({ name: s.name, zone: s.zone, bottom: s.bottom, top: s.topAt(x, z), topAt: s.topAt, walkable: s.walkable, deck: s.deck, underpass: s.underpass })
      }
    }
  }

  return {
    nx,
    nz,
    centre,
    column: (i, j) => (i >= 0 && j >= 0 && i < nx && j < nz ? columns[i + j * nx] : []),
    cellAt: (x, z) => [Math.floor((x - minX) / cell) + 1, Math.floor((z - minZ) / cell) + 1],
  }
}

/** Does this interval occupy any of the space a player with feet at `feet` needs? */
function blocks(item, feet) {
  return item.bottom < feet + RULES.playerHeight - EPS && item.top > feet + RULES.stepHeight + EPS
}

/** The walkable tops in a column that have 2 m of free space above them. */
function standable(column) {
  return column.filter((f) => f.walkable && !column.some((o) => blocks(o, f.top)))
}

/**
 * Can a 1 m wide player stand on `floor` (an item of cell (i, j)'s column)?
 * The eight cells around must be free too. The floor's own surface never
 * counts against it: on a ramp that runs diagonally across the grid, the
 * corner neighbours are up to 0.41 m higher at 30 degrees, which is the
 * ramp's slope and not an obstacle.
 */
function fits(grid, i, j, floor) {
  for (let dj = -1; dj <= 1; dj++) {
    for (let di = -1; di <= 1; di++) {
      if (grid.column(i + di, j + dj).some((o) => o.name !== floor.name && blocks(o, floor.top))) return false
    }
  }
  return true
}

/**
 * Where a player at a point stands: the cell and the walkable item of its
 * column, or undefined if there is no surface there with room for the
 * capsule. The surface's height is taken AT THE POINT (`topAt`), not at the
 * cell's centre: on a 30 degree ramp the two differ by up to 0.2 m. Where
 * two surfaces qualify the player is on the UPPER one: at the foot of a ramp
 * that stands on a floor, the floor is still within a step of the point, but
 * it is buried under the ramp.
 */
function standingAt(grid, [x, y, z]) {
  const [i, j] = grid.cellAt(x, z)
  const floors = grid.column(i, j).filter((f) => f.walkable && Math.abs(f.topAt(x, z) - y) <= RULES.stepHeight && fits(grid, i, j, f))
  const floor = floors.sort((a, b) => b.topAt(x, z) - a.topAt(x, z))[0]
  return floor && { i, j, floor }
}

const FOUR_NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const surfaceKey = (i, j, floor) => `${i},${j},${round2(floor.top)}`

/**
 * Every surface that can be walked to from `start` (a result of standingAt):
 * a flood fill over cells, moving to a neighbour whose surface is within one
 * step (0.35 m) up or down and where the capsule fits. Dropping off a ledge
 * is not walking. `allowed` narrows the walk to some surfaces. Returns the
 * surfaceKey of everything visited.
 */
function walkFrom(grid, start, allowed = () => true) {
  const visited = new Set([surfaceKey(start.i, start.j, start.floor)])
  const queue = [[start.i, start.j, start.floor.top]]
  while (queue.length > 0) {
    const [i, j, y] = queue.pop()
    for (const [di, dj] of FOUR_NEIGHBOURS) {
      for (const floor of grid.column(i + di, j + dj)) {
        if (!floor.walkable || !allowed(floor) || Math.abs(floor.top - y) > RULES.stepHeight + EPS) continue
        const key = surfaceKey(i + di, j + dj, floor)
        if (visited.has(key) || !fits(grid, i + di, j + dj, floor)) continue
        visited.add(key)
        queue.push([i + di, j + dj, floor.top])
      }
    }
  }
  return visited
}

const at = ([x, y, z]) => `(${x}, ${y}, ${z})`
const notStanding = (p) => `${p.name} at ${at(p.position)} is not on a walkable surface with room to stand`
const round2 = (n) => Math.round(n * 100) / 100

// ---------------------------------------------------------------------------
// The rules
// ---------------------------------------------------------------------------

/**
 * The records are well formed: names are unique, every reference by name
 * resolves, and sizes are positive. (A box with a negative side contains no
 * point, so every other rule would treat it as air.)
 */
export function checkNames(scene) {
  const problems = []
  const solidNames = new Set()
  const duplicate = (name, seen, what) => {
    if (seen.has(name)) problems.push(`${what} name "${name}" is used twice`)
    seen.add(name)
  }
  for (const item of [...scene.volumes, ...scene.ramps]) duplicate(item.name, solidNames, 'volume/ramp')
  const pointNames = new Set()
  for (const p of [...scene.spawns, ...scene.landmarks, ...scene.cameras]) duplicate(p.name, pointNames, 'point')

  const volumeNames = new Set(scene.volumes.map((v) => v.name))
  for (const v of scene.volumes) {
    for (const hole of v.holes ?? []) {
      if (!volumeNames.has(hole)) problems.push(`${v.name}: hole "${hole}" is not a volume`)
    }
    if (!(v.level in scene.levels)) problems.push(`${v.name}: level "${v.level}" is not in levels`)
    if (!v.size.every((side) => side > 0)) problems.push(`${v.name}: every component of size must be positive`)
  }
  for (const r of scene.ramps) {
    for (const level of [r.from, r.to]) {
      if (!(level in scene.levels)) problems.push(`${r.name}: level "${level}" is not in levels`)
    }
    if (!(r.width > 0)) problems.push(`${r.name}: width must be positive`)
  }
  for (const item of [...scene.volumes, ...scene.ramps, ...scene.landmarks]) {
    if (!(item.zone in scene.zones)) problems.push(`${item.name}: zone "${item.zone}" is not in zones`)
  }
  for (const [i, p] of scene.props.entries()) {
    if (!(p.kind in scene.propKinds)) problems.push(`prop #${i}: kind "${p.kind}" is not in propKinds`)
  }
  for (const c of scene.cameras) {
    for (const name of c.sees) {
      if (!targetOf(scene, name)) problems.push(`camera ${c.name}: sees "${name}", which is not a volume, ramp or landmark`)
    }
  }
  for (const route of scene.routes ?? []) {
    if (!(route.zone in scene.zones)) problems.push(`route ${route.name}: zone "${route.zone}" is not in zones`)
    for (const end of [route.from, route.to]) {
      if (!scene.landmarks.some((l) => l.name === end)) problems.push(`route ${route.name}: "${end}" is not a landmark`)
    }
  }
  return problems
}

/** Everything lies inside the site box. Cameras are exempt: an overview hangs outside. */
export function checkInsideSite(scene) {
  const problems = []
  const { min, max } = scene.site
  const inside = (x, y, z) => x >= min[0] - EPS && x <= max[0] + EPS && y >= min[1] - EPS && y <= max[1] + EPS && z >= min[2] - EPS && z <= max[2] + EPS
  const box = (name, o, bottom, top) => {
    if (!corners(o).every(([x, z]) => inside(x, bottom, z) && inside(x, top, z))) problems.push(`${name} sticks out of the site`)
  }
  for (const v of scene.volumes) box(v.name, volumeOutline(v), v.centre[1] - v.size[1] / 2, v.centre[1] + v.size[1] / 2)
  for (const r of scene.ramps) box(r.name, rampOutline(r), Math.min(r.start[1], r.end[1]), Math.max(r.start[1], r.end[1]))
  for (const [i, p] of scene.props.entries()) {
    const kind = scene.propKinds[p.kind]
    if (kind) box(`${p.kind} #${i} at ${at(p.position)}`, propOutline(p, scene.propKinds), p.position[1], p.position[1] + kind.size[1])
  }
  for (const p of [...scene.spawns, ...scene.landmarks]) {
    if (!inside(...p.position)) problems.push(`${p.name} at ${at(p.position)} is outside the site`)
  }
  return problems
}

/**
 * No two solids (volumes, ramps, props) occupy the same space. Touching is
 * fine. On the fine grid, so that an overlap is found once it is deeper than
 * 0.125 m, whatever the size of the things.
 */
export function checkNoOverlap(scene) {
  const grid = gridOf(scene, RULES.fineCell)
  const pairs = new Map()
  for (let j = 0; j < grid.nz; j++) {
    for (let i = 0; i < grid.nx; i++) {
      const column = grid.column(i, j)
      for (let a = 0; a < column.length; a++) {
        for (let b = a + 1; b < column.length; b++) {
          if (column[a].bottom < column[b].top - EPS && column[b].bottom < column[a].top - EPS) {
            const key = `${column[a].name} overlaps ${column[b].name}`
            if (!pairs.has(key)) pairs.set(key, grid.centre(i, j))
          }
        }
      }
    }
  }
  return [...pairs].map(([pair, [x, z]]) => `${pair} (for example at x ${x}, z ${z})`)
}

/** Every ramp is at or below 30 degrees. */
export function checkRampSlopes(scene) {
  const problems = []
  for (const r of scene.ramps) {
    const run = Math.hypot(r.end[0] - r.start[0], r.end[2] - r.start[2])
    const degrees = (Math.atan2(Math.abs(r.end[1] - r.start[1]), run) * 180) / Math.PI
    if (degrees > RULES.maxRampDegrees + EPS) problems.push(`ramp ${r.name} is ${round2(degrees)} degrees; the limit is ${RULES.maxRampDegrees}`)
  }
  return problems
}

/**
 * Every `lane` volume is at least 3.5 m across and really is empty: the
 * ground under all of it is walkable at the lane's own floor height and no
 * solid reaches into it. On the fine grid, because the thing most likely to
 * be left standing in a lane is a thin one.
 */
export function checkLaneWidths(scene) {
  const grid = gridOf(scene, RULES.fineCell)
  const problems = []
  for (const lane of scene.volumes.filter((v) => v.kind === 'lane')) {
    const width = Math.min(lane.size[0], lane.size[2])
    if (width < RULES.minLaneWidth - EPS) problems.push(`lane ${lane.name} is ${width} m wide; the minimum is ${RULES.minLaneWidth}`)

    const o = volumeOutline(lane)
    const bottom = lane.centre[1] - lane.size[1] / 2
    const top = lane.centre[1] + lane.size[1] / 2
    const intruders = new Set()
    let unfloored = 0
    const xs = corners(o).map((c) => c[0])
    const zs = corners(o).map((c) => c[1])
    const [i0, j0] = grid.cellAt(Math.min(...xs), Math.min(...zs))
    const [i1, j1] = grid.cellAt(Math.max(...xs), Math.max(...zs))
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        if (!contains(o, ...grid.centre(i, j))) continue
        const column = grid.column(i, j)
        if (!column.some((f) => f.walkable && Math.abs(f.top - bottom) < EPS)) unfloored++
        for (const item of column) {
          if (item.bottom < top - EPS && item.top > bottom + EPS) intruders.add(item.name)
        }
      }
    }
    if (unfloored > 0) problems.push(`lane ${lane.name} has no walkable floor at its own level under ${round2(unfloored * RULES.fineCell ** 2)} m2 of it`)
    if (intruders.size > 0) problems.push(`lane ${lane.name} is not clear: ${[...intruders].join(', ')}`)
  }
  return problems
}

/**
 * Nothing roofs a place where a player can stand with less than 6 m of
 * clearance. The clearance is measured from the feet to the underside of
 * whatever is overhead, with two exceptions.
 *
 * A catwalk deck is measured to its DECK LEVEL (design.md: "the catwalk
 * crosses ... at +6 m above the walking surface"). That is for `catwalk`
 * volumes no thicker than 0.25 m. It is not for everything walkable, or a
 * thick terrace with its top at +9 m could hang 3 m over an alley and pass;
 * and it is not for a catwalk of any thickness, or a slab called a catwalk
 * could do the same at +6 m.
 *
 * A volume marked `underpass: true` may be as low as 2.5 m if it is at most
 * 3 m long. That 2.5 m is always to the underside, also for a catwalk deck:
 * it is room for the capsule, not a level. The 6 m is for the camera, which rides 8 m behind the player and
 * 4 m above the feet and looks at the capsule's centre, 1 m up
 * (src/client/loop.js); with the camera level, its line of sight is 1 + 3d/8 m
 * above the floor at d metres behind the player. Take a 0.25 m deck at plaza
 * level over a 3 m trench: underside at 2.75 m, top at 3 m. The line of sight
 * is inside the deck's thickness only between d = 4.67 and 5.33 m, so a 3 m
 * span hides the player from when its far edge is 4.67 m behind until its
 * near edge is 5.33 m behind: 3.67 m of walking, under 0.4 s at 10 m/s,
 * which camera collision (D18) is there to cover. Under the span itself the
 * view is clear, and the camera passes a metre above the deck. A longer roof
 * hides the player for its own length plus that 0.67 m, which is what the
 * 6 m is there to prevent. "Long" is the roof's shorter side on the plan,
 * because the checker does not know which way people walk: mark a volume
 * only where the walk crosses it the short way.
 */
export function checkClearance(scene) {
  const grid = gridOf(scene)
  const problems = []
  for (const v of scene.volumes.filter((v) => v.underpass === true)) {
    const length = Math.min(v.size[0], v.size[2])
    if (length > RULES.maxUnderpassLength + EPS) problems.push(`${v.name} is marked as an underpass but is ${length} m long; the limit is ${RULES.maxUnderpassLength}, so it is held to ${RULES.minClearance} m of clearance`)
  }
  const worst = new Map()
  for (let j = 0; j < grid.nz; j++) {
    for (let i = 0; i < grid.nx; i++) {
      const column = grid.column(i, j)
      for (const floor of standable(column)) {
        for (const roof of column) {
          if (roof.bottom < floor.top + RULES.playerHeight - EPS) continue // not overhead
          const minimum = roof.underpass ? RULES.minUnderpassClearance : RULES.minClearance
          const clearance = (roof.deck && !roof.underpass ? roof.top : roof.bottom) - floor.top
          const key = `${roof.name} roofs ${floor.name}`
          if (clearance < minimum - EPS && !(worst.get(key)?.clearance <= clearance)) worst.set(key, { clearance, minimum })
        }
      }
    }
  }
  for (const [pair, { clearance, minimum }] of worst) problems.push(`${pair} with ${round2(clearance)} m of clearance; the minimum is ${minimum}`)
  return problems
}

/**
 * Every catwalk deck has its walking surface at the catwalk level and is at
 * least 2 m wide. A box is as wide as its shorter side. A disc with a disc
 * cut out of it (the balcony round the stack) is as wide as its rim, taking
 * the two as concentric.
 */
export function checkCatwalk(scene) {
  const problems = []
  for (const v of scene.volumes.filter((v) => v.kind === 'catwalk')) {
    const top = v.centre[1] + v.size[1] / 2
    if (Math.abs(top - scene.levels.catwalk) > EPS) problems.push(`catwalk ${v.name} has its deck at ${top} m; it must be at ${scene.levels.catwalk}`)
    const hole = scene.volumes.find((h) => h.shape === 'cylinder' && v.holes?.includes(h.name))
    const width = v.shape === 'cylinder' && hole ? (v.size[0] - hole.size[0]) / 2 : Math.min(v.size[0], v.size[2])
    if (width < RULES.minCatwalkWidth - EPS) problems.push(`catwalk ${v.name} is ${width} m wide; the minimum is ${RULES.minCatwalkWidth}`)
  }
  return problems
}

/**
 * Every spawn point is on a walkable surface with room for the capsule, and
 * its y is the height of that surface at the point itself.
 */
export function checkSpawns(scene) {
  const grid = gridOf(scene)
  const problems = []
  for (const s of scene.spawns) {
    const [x, y, z] = s.position
    const surface = standingAt(grid, s.position)?.floor.topAt(x, z)
    if (surface === undefined) problems.push(notStanding(s))
    else if (Math.abs(surface - y) > TYPED_EPS) problems.push(`${s.name} is at y ${y} but the surface there is at ${round2(surface)}`)
  }
  return problems
}

/**
 * Every spawn and every landmark can be walked to from the first spawn (see
 * walkFrom). Dropping off a ledge does not count, so a landmark that can only
 * be fallen into fails.
 */
export function checkReachable(scene) {
  const grid = gridOf(scene)
  const problems = []
  if (scene.spawns.length === 0) return ['there are no spawn points']

  const start = scene.spawns[0]
  const from = standingAt(grid, start.position)
  if (!from) return [`${start.name}, where the flood fill starts, is not on a walkable surface`]
  const walked = walkFrom(grid, from)

  for (const p of [...scene.spawns, ...scene.landmarks]) {
    const here = standingAt(grid, p.position)
    if (!here) problems.push(notStanding(p))
    else if (!walked.has(surfaceKey(here.i, here.j, here.floor))) problems.push(`${p.name} at ${at(p.position)} cannot be walked to from ${start.name}`)
  }
  return problems
}

/**
 * Every route in `scene.routes` can be walked from its `from` landmark to its
 * `to` landmark without leaving the surfaces of its `zone`. Reachability
 * alone does not say this: the two halves of a trench cut by a causeway are
 * both reachable, each down its own ramp, and the trench is still not a way
 * through.
 */
export function checkRoutes(scene) {
  const grid = gridOf(scene)
  const problems = []
  for (const route of scene.routes ?? []) {
    const [from, to] = [route.from, route.to].map((name) => scene.landmarks.find((l) => l.name === name))
    if (!from || !to) continue // reported by checkNames
    const [a, b] = [from, to].map((l) => standingAt(grid, l.position))
    if (!a || !b) problems.push(`route ${route.name}: ${notStanding(a ? to : from)}`)
    else if (!walkFrom(grid, a, (floor) => floor.zone === route.zone).has(surfaceKey(b.i, b.j, b.floor))) {
      problems.push(`route ${route.name}: ${route.to} cannot be walked to from ${route.from} on the surfaces of zone ${route.zone}`)
    }
  }
  return problems
}

/**
 * Stepping off any walkable edge either meets a wall, lands on something, or
 * (south of the site only) falls into the void below the overlook. A fall is
 * a neighbouring cell with nothing in it from the player's head down.
 */
export function checkFalls(scene) {
  const grid = gridOf(scene)
  const found = new Map()
  for (let j = 1; j < grid.nz - 1; j++) {
    for (let i = 1; i < grid.nx - 1; i++) {
      for (const floor of standable(grid.column(i, j))) {
        for (const [di, dj] of FOUR_NEIGHBOURS) {
          const below = grid.column(i + di, j + dj).some((o) => o.bottom < floor.top + RULES.playerHeight - EPS)
          const south = j + dj === 0 // the row just outside the site's south edge
          if (below || south) continue
          const entry = found.get(floor.name) ?? { cells: 0, where: grid.centre(i, j) }
          entry.cells++
          found.set(floor.name, entry)
        }
      }
    }
  }
  return [...found].map(([name, { cells, where }]) => `a fall from ${name} lands on nothing (${cells} edge cells, for example at x ${where[0]}, z ${where[1]})`)
}

/** What a camera's `sees` name points at: the centre of a volume, the middle of a ramp, or a landmark. */
function targetOf(scene, name) {
  const volume = scene.volumes.find((v) => v.name === name)
  if (volume) return volume.centre
  const ramp = scene.ramps.find((r) => r.name === name)
  if (ramp) return ramp.start.map((s, k) => (s + ramp.end[k]) / 2)
  return scene.landmarks.find((l) => l.name === name)?.position
}

/**
 * Every camera is in open air and faces what it says it sees: each target's
 * bearing is within 45 degrees of the camera's yaw. This is not a visibility
 * test (walls are ignored); it catches a yaw with the wrong sign, which is
 * the mistake the axis convention invites.
 */
export function checkCameras(scene) {
  const grid = gridOf(scene)
  const problems = []
  for (const c of scene.cameras) {
    const [x, y, z] = c.position
    const inside = grid.column(...grid.cellAt(x, z)).find((o) => o.bottom < y && o.top > y)
    if (inside) problems.push(`camera ${c.name} is inside ${inside.name}`)
    for (const name of c.sees) {
      const target = targetOf(scene, name)
      if (!target) continue // reported by checkNames
      const bearing = Math.atan2(target[0] - x, target[2] - z) // same formula as yaw: 0 is +Z
      const off = Math.abs(Math.atan2(Math.sin(bearing - c.yaw), Math.cos(bearing - c.yaw))) * (180 / Math.PI)
      if (off > RULES.cameraHalfFovDegrees) problems.push(`camera ${c.name} faces ${round2(off)} degrees away from ${name}`)
    }
  }
  return problems
}

/** Every rule, by name. */
export const checks = {
  names: checkNames,
  'inside the site': checkInsideSite,
  'no overlapping solids': checkNoOverlap,
  'ramp slopes': checkRampSlopes,
  'lane widths': checkLaneWidths,
  'camera clearance': checkClearance,
  'catwalk deck': checkCatwalk,
  'spawns on walkable ground': checkSpawns,
  'landmarks reachable': checkReachable,
  'routes walkable end to end': checkRoutes,
  'falls land on something': checkFalls,
  'camera viewpoints': checkCameras,
}

/** Run every rule. Returns { ruleName: [problem, ...] }. */
export function checkBlockout(scene) {
  return Object.fromEntries(Object.entries(checks).map(([name, check]) => [name, check(scene)]))
}
