// A blockout as a scene: plain boxes now, the real place one zone at a time.
//
// scenes/sump.blockout.js measures the plaza as volumes, ramps, spawns,
// landmarks and cameras. This module turns those measurements into the data
// of a real scene (src/bake/scene.js), so the plaza can be baked, walked and
// photographed before any of its art exists, and then lets many authors
// replace it piece by piece without touching each other's files:
//
//   greybox(blockout)                 every solid volume and ramp as a named
//                                     placement of a generic asset, plus the
//                                     spawns, points and camera views
//   composeScene(name, grey, fragments, zonesOf)   the greybox with each fragment's
//                                     `replaces` taken out and its own
//                                     placements, points and views put in
//
// The generic assets live in assets/grey/: 'grey/block', 'grey/slab' and
// 'grey/deck' are the same box-or-cylinder on 0.5, 0.25 and 0.125 m grids
// (big buildings, floors and walls, 0.25 m decks; see VOLUME_ASSETS), and
// 'grey/ramp' is a wedge for ramps and stairs. Each takes its size (and the
// outlines of its holes) as params, so one module serves every volume.
//
// What becomes what
// -----------------
// - A volume of kind `lane` or `prop-area` is AIR (the blockout's own rule)
//   and is not placed. Every other volume becomes one placement, named after
//   the volume. Its origin is the centre of its BASE, the convention of every
//   asset (sitting on the ground at its centre), so `at` is the volume's
//   centre lowered by half its height.
// - `holes` names other volumes whose plan outline is cut out of this one
//   (the round court out of the plaza floor). They are passed on as params,
//   in the volume's own frame, and cut all the way through.
// - A ramp is placed at its `start` and turned toward its `end`. It is solid
//   from its slope down to just below its lower end (0.5 m below the ground,
//   0.25 m below a catwalk deck, the deck's thickness), so nobody walks
//   under it; stairs are a ramp here, as they collide as one anyway.
// - Spawns, landmarks and cameras become the scene's spawns, points and
//   camera views. A blockout camera is a position, a yaw and a pitch; a
//   scene's view is a position and a target, so the target is put 20 m along
//   the camera's line of sight, or, where that is outside the site, half way
//   along the part of the line that is inside it (the bake insists that every
//   target is inside the scene).
//
// Fragments
// ---------
// A fragment is a plain object, normally the default export of one file:
//
//   { replaces: ['b1'], placements: [...], points: {...}, cameraViews: [...] }
//
// - `replaces` lists greybox placements (by volume or ramp name) that the
//   fragment builds itself; they are left out of the scene. A name nobody
//   placed, or one that two fragments both replace, is an error: both are
//   mistakes that would otherwise show only as a missing or doubled wall.
// - `placements`, `points` and `cameraViews` have the shape of a scene's
//   (src/bake/scene.js) and are added to it. A point or view name that is
//   already taken is an error.
// - `ladders` ([{ name, at, yaw, width, height }], design.md D28) are
//   concatenated into the scene's `ladders`, like the placements.
// - Every field may be left out, so `export default {}` is a fragment that
//   changes nothing, and its zone stays greybox.

const DEG = Math.PI / 180

// The generic assets for volumes, from the coarsest grid to the finest. They
// are one shape on three grids: a volume goes to the coarsest whose cells
// fit twice into its thinnest side (design.md D7), and a walkable floor to
// no coarser than 'grey/slab', whose 0.25 m cells keep the court's round
// steps round.
const VOLUME_ASSETS = [
  { asset: 'grey/block', cell: 0.5 },
  { asset: 'grey/slab', cell: 0.25 },
  { asset: 'grey/deck', cell: 0.125 },
]
const SOLID_KINDS = new Set(['floor', 'catwalk', 'building', 'wall', 'structure'])

function volumeAsset(volume) {
  const thinnest = Math.min(...volume.size)
  const finest = volume.kind === 'floor' || volume.kind === 'catwalk' ? 0.25 : Infinity
  const fits = VOLUME_ASSETS.find(({ cell }) => cell <= finest && 2 * cell <= thinnest + 1e-9)
  return (fits ?? VOLUME_ASSETS.at(-1)).asset
}

// A colour per kind, so a greybox picture can be read: floors pale, catwalks
// metal, buildings darker than the walls in front of them.
const MATERIAL_FOR_KIND = {
  floor: 'paving',
  catwalk: 'metal.galvanised',
  building: 'concrete',
  wall: 'concrete.cool',
  structure: 'concrete.warm',
  ramp: 'concrete.light',
  stairs: 'metal',
}

// The two kinds of volume that are air.
const AIR = new Set(['lane', 'prop-area'])

// How far along a camera's line of sight its target goes, metres.
const TARGET_DISTANCE = 20

const FRAGMENT_FIELDS = new Set(['replaces', 'placements', 'points', 'cameraViews', 'ladders'])

/**
 * The greybox of a blockout.
 *
 * @param {object} blockout  e.g. `sump` from scenes/sump.blockout.js
 * @returns {{ placements: { name: string, zone: string, placement: object }[], spawns: object[],
 *   points: Record<string, {x:number,y:number,z:number}>, cameraViews: object[] }}
 *   `placements` are in blockout order, volumes then ramps, each with the name
 *   a fragment's `replaces` uses and the blockout zone it belongs to.
 */
export function greybox(blockout) {
  const byName = new Map(blockout.volumes.map((v) => [v.name, v]))
  const placements = []
  for (const volume of blockout.volumes) {
    if (AIR.has(volume.kind)) continue
    if (!SOLID_KINDS.has(volume.kind)) throw new Error(`greybox: volume '${volume.name}' is of kind '${volume.kind}', which has no generic asset`)
    const asset = volumeAsset(volume)
    const [cx, cy, cz] = volume.centre
    const [, height] = volume.size
    const yaw = volume.yaw ?? 0
    const holes = (volume.holes ?? []).map((holeName) => {
      const hole = byName.get(holeName)
      if (!hole) throw new Error(`greybox: volume '${volume.name}' has a hole '${holeName}' that is not a volume`)
      // The hole's centre in the volume's own frame (turned back by its yaw).
      const dx = hole.centre[0] - cx
      const dz = hole.centre[2] - cz
      const offset = [dx * Math.cos(yaw) - dz * Math.sin(yaw), 0, dx * Math.sin(yaw) + dz * Math.cos(yaw)]
      return { shape: hole.shape ?? 'box', offset, size: hole.size, yaw: (hole.yaw ?? 0) - yaw }
    })
    const params = { shape: volume.shape ?? 'box', size: volume.size, material: MATERIAL_FOR_KIND[volume.kind] }
    if (holes.length > 0) params.holes = holes
    placements.push({ name: volume.name, zone: volume.zone, placement: { asset, at: [cx, cy - height / 2, cz], yaw, params } })
  }
  for (const ramp of blockout.ramps) {
    const [sx, sy, sz] = ramp.start
    const [ex, ey, ez] = ramp.end
    const params = {
      run: Math.hypot(ex - sx, ez - sz),
      rise: ey - sy,
      width: ramp.width,
      foundation: ramp.from === 'catwalk' ? 0.25 : 0.5,
      material: MATERIAL_FOR_KIND[ramp.kind] ?? MATERIAL_FOR_KIND.ramp,
    }
    placements.push({ name: ramp.name, zone: ramp.zone, placement: { asset: 'grey/ramp', at: [sx, sy, sz], yaw: Math.atan2(ex - sx, ez - sz), params } })
  }

  const spawns = blockout.spawns.map(({ position: [x, y, z], yaw }) => ({ x, y, z, yaw }))
  const points = Object.fromEntries(blockout.landmarks.map(({ name, position: [x, y, z] }) => [name, { x, y, z }]))
  const cameraViews = blockout.cameras.map(({ name, position, yaw, pitch }) => ({
    name,
    position,
    target: cameraTarget(position, yaw, pitch, blockout.site),
  }))
  return { placements, spawns, points, cameraViews }
}

/**
 * The scene: the greybox, less what the fragments replace, plus what they add.
 *
 * @param {string} name  the scene's name (its file's name)
 * @param {ReturnType<typeof greybox>} grey
 * @param {Record<string, object>} fragments  fragment key -> fragment (see the header)
 * @param {Record<string, string[]>} [zonesOf]  fragment key -> the blockout
 *   zones it owns. When given, a fragment may replace only placements of its
 *   own zones, so two authors can never take out each other's greybox.
 * @returns {object} a scene, as src/bake/scene.js reads it
 */
export function composeScene(name, grey, fragments, zonesOf) {
  const replacedBy = new Map()
  const zoneOf = new Map(grey.placements.map((p) => [p.name, p.zone]))
  for (const [key, fragment] of Object.entries(fragments)) {
    for (const field of Object.keys(fragment ?? {})) {
      if (!FRAGMENT_FIELDS.has(field)) throw new Error(`fragment ${key}: unknown field '${field}' (a fragment has ${[...FRAGMENT_FIELDS].join(', ')})`)
    }
    for (const replaced of fragment.replaces ?? []) {
      if (!zoneOf.has(replaced)) throw new Error(`fragment ${key} replaces '${replaced}', which is not a greybox placement`)
      if (zonesOf && !(zonesOf[key] ?? []).includes(zoneOf.get(replaced))) {
        throw new Error(`fragment ${key} replaces '${replaced}' of zone ${zoneOf.get(replaced)}, which is not one of its zones (${(zonesOf[key] ?? []).join(', ') || 'none'})`)
      }
      if (replacedBy.has(replaced)) throw new Error(`fragments ${replacedBy.get(replaced)} and ${key} both replace '${replaced}'`)
      replacedBy.set(replaced, key)
    }
  }

  const scene = {
    name,
    placements: grey.placements.filter((p) => !replacedBy.has(p.name)).map((p) => p.placement),
    spawns: grey.spawns,
    points: { ...grey.points },
    cameraViews: [...grey.cameraViews],
    ladders: [],
  }
  const viewNames = new Set(scene.cameraViews.map((view) => view.name))
  for (const [key, fragment] of Object.entries(fragments)) {
    scene.placements.push(...(fragment.placements ?? []))
    scene.ladders.push(...(fragment.ladders ?? []))
    for (const [pointName, point] of Object.entries(fragment.points ?? {})) {
      if (Object.hasOwn(scene.points, pointName)) throw new Error(`fragment ${key}: the point '${pointName}' is already taken`)
      scene.points[pointName] = point
    }
    for (const view of fragment.cameraViews ?? []) {
      if (viewNames.has(view.name)) throw new Error(`fragment ${key}: the camera view '${view.name}' is already taken`)
      viewNames.add(view.name)
      scene.cameraViews.push(view)
    }
  }
  return scene
}

/**
 * Where a camera at `position` with `yaw` and `pitch` (radians; positive
 * pitch looks up) looks: TARGET_DISTANCE along its line of sight, or the
 * middle of the part of that line inside `site` ({ min, max }) when that
 * point is outside it. Rounded to the centimetre, for readable JSON.
 */
export function cameraTarget(position, yaw, pitch, site) {
  const direction = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]
  const at = (t) => position.map((p, axis) => Math.round((p + direction[axis] * t) * 100) / 100)
  const inside = (p) => p.every((v, axis) => v >= site.min[axis] && v <= site.max[axis])
  if (inside(at(TARGET_DISTANCE))) return at(TARGET_DISTANCE)
  // Where the line enters and leaves the site's box (the slab method).
  let enter = 0
  let leave = Infinity
  for (let axis = 0; axis < 3; axis++) {
    if (Math.abs(direction[axis]) < 1e-12) {
      if (position[axis] < site.min[axis] || position[axis] > site.max[axis]) leave = -1
      continue
    }
    const a = (site.min[axis] - position[axis]) / direction[axis]
    const b = (site.max[axis] - position[axis]) / direction[axis]
    enter = Math.max(enter, Math.min(a, b))
    leave = Math.min(leave, Math.max(a, b))
  }
  if (!(leave > enter)) throw new Error(`a camera at (${position}) facing yaw ${(yaw / DEG).toFixed(0)} pitch ${(pitch / DEG).toFixed(0)} never looks into the site`)
  return at((enter + leave) / 2)
}
