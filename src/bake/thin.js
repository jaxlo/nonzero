// Direct-geometry primitives for thin objects (design.md, amendment A3).
//
// WHY THIS EXISTS. Every other asset is a signed distance function that the
// bake samples on a grid (25 cm cells by default, D7). A feature needs about
// two cells of thickness to survive sampling, so a 3 cm cable, a railing or a
// sheet-metal sign simply vanishes. Those are the staples of the scene, so
// this module emits their triangles directly and the bake appends them to the
// meshed world.
//
// WHAT IT PRODUCES. The mesh contract shared by all bake geometry:
//
//   { positions: Float32Array, materials: Uint8Array }
//
// positions holds 9 floats per triangle (three corners, not indexed), in
// metres with +Y up. Triangles are wound counter-clockwise when seen from
// outside, which is what makes the renderer's back-face culling and per-face
// normals come out right. materials holds one palette index (0..255) per
// triangle. Asset code names its materials (A2), so every primitive takes a
// material NAME from src/bake/palette.js ('metal.dark') and stores its index;
// a name that is not in the palette stops the bake, as it does for an SDF
// primitive. A bare index is accepted too, for code that has no name to give.
//
// HOW IT STAYS SAFE WITHOUT A MESHER. The argument for SDFs was that they
// cannot produce an invalid surface. Hand-emitted triangles can, so the
// module is kept to three shapes whose validity is easy to prove and to test:
//
//   tube   a regular polygon swept along a polyline
//   panel  a quad, or a quad given thickness (a box)
//   loft   a solid through a row of rings of corners (tapered prisms: the
//          faceted body parts of the avatar, assets/avatar/parts.js)
//
// railing and grating are only arrangements of the first two. Every solid they
// produce is closed and wound outward; test/thin.test.js checks both for each
// primitive (every edge is matched by its reverse; the signed volume is
// positive).
//
// CONVENTIONS.
//   - A point is a plain array [x, y, z].
//   - Functions are pure and never modify their arguments. They use no
//     randomness and no clock, as the bake cache requires (D8).
//   - Bad input throws. An asset written by a model that passes a negative
//     radius should fail the bake loudly, not produce an empty mesh.
//   - Thin geometry is drawn only. It adds nothing to the collision mesh, so
//     a grating needs a solid floor from elsewhere to be walked on.

import { materialIndex } from './palette.js'

const TAU = Math.PI * 2

// A mitred corner stretches the tube's cross-section by 1 / cos(bend / 2) so
// the pipe keeps its thickness through the bend. That factor grows without
// limit as a path doubles back on itself: it is 2 at a 120 degree bend and a
// spike soon after. A bend sharper than this (the cosine of 120 degrees) is
// therefore bevelled: split into two mitres of half the angle, which cuts
// the outer corner flat and keeps the pipe at full thickness. Neon letters
// and zigzags are full of such corners.
const SHARPEST_MITRE = -0.5

// Points closer together than this (1 nanometre) count as the same point.
const SAME_POINT = 1e-9

// ---------------------------------------------------------------------------
// Vector helpers on [x, y, z] arrays. Local on purpose: the bake must not pull
// Three.js in for six one-liners.

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
const length = (a) => Math.hypot(a[0], a[1], a[2])
const normalize = (a) => mul(a, 1 / length(a))

// A horizontal unit vector at right angles to unit vector `dir` (along Z when
// dir is close to vertical, where "horizontal and across" is ambiguous).
const across = (dir) => normalize(cross(Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], dir))

// ---------------------------------------------------------------------------
// Triangle output. Primitives push corners into a plain number array and
// convert once at the end.

function tri(out, a, b, c) {
  out.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
}

// A quad a-b-c-d (counter-clockwise from outside) as two triangles.
function quad(out, a, b, c, d) {
  tri(out, a, b, c)
  tri(out, a, c, d)
}

function toMesh(out, material, name) {
  if (typeof material === 'string') material = materialIndex(material) // throws on an unknown name
  if (!Number.isInteger(material) || material < 0 || material > 255) {
    throw new RangeError(`${name}: material must be a material name or a palette index 0..255, got ${material}`)
  }
  // One check catches every way a NaN can get in: a bad point or a bad size.
  // A NaN vertex would otherwise corrupt the world's bounding box silently.
  if (!out.every(Number.isFinite)) {
    throw new RangeError(`${name}: produced a non-finite coordinate; check the points and sizes passed in`)
  }
  return {
    positions: Float32Array.from(out),
    materials: new Uint8Array(out.length / 9).fill(material),
  }
}

function requirePositive(name, what, value) {
  if (!(value > 0)) throw new RangeError(`${name}: ${what} must be positive, got ${value}`)
}

// Drop points that repeat the one before them: a zero-length segment has no
// direction to sweep along. The test is written as "not close" so that a NaN
// point is kept and reaches the check in toMesh instead of vanishing here.
function distinct(path) {
  return path.filter((p, i) => i === 0 || !(length(sub(p, path[i - 1])) <= SAME_POINT))
}

// ---------------------------------------------------------------------------
// tube

// Rotate u by the smallest rotation that turns unit vector `from` into unit
// vector `to` (Rodrigues' formula with the angle folded in). This is "parallel
// transport": it carries the cross-section's reference direction around a
// bend without spinning it about the path, which is what stops a swept tube
// from twisting. The formula divides by 1 + cos(angle), so it must be kept away
// from an exact reversal, which tube() never asks for: it turns by at most 60
// degrees at a time.
function transport(u, from, to) {
  const c = dot(from, to)
  const axis = cross(from, to)
  return add(add(mul(u, c), cross(axis, u)), mul(axis, dot(axis, u) / (1 + c)))
}

/**
 * Sweep a regular polygon along a polyline: cables, pipes, neon tubes, rails.
 *
 * One ring of `sides` vertices is placed at every path point. At a bend the
 * ring lies in the plane that bisects the two segments and is stretched in
 * the bend direction (a mitre, like the corner of a picture frame), so each
 * straight run is an exact prism of the requested radius. A bend sharper than
 * 120 degrees gets two rings and a flat outer corner (see SHARPEST_MITRE).
 *
 * `radius` is measured to the polygon's corners, and a level tube always has
 * a flat face on top. With 4 sides the tube is a square bar whose faces are
 * radius * sqrt(2) wide, two of them horizontal.
 *
 * Triangles: 2 * sides per segment and per bevelled bend, plus
 * 2 * (sides - 2) when the ends are closed. A bevelled bend can come out up
 * to 4 short, because its two rings share the corners that lie on the bend's
 * axis. A cable reads fine with 4 sides; a fat pipe wants 6 to 8.
 *
 * @param {number[][]} path  at least two distinct [x, y, z] points
 * @param {number} radius    metres, to the corners of the cross-section
 * @param {object} [options]
 * @param {string|number} [options.material=0]       material name, or palette index 0..255
 * @param {number} [options.sides=6]          corners of the cross-section, >= 3
 * @param {boolean} [options.closedEnds=true] cap both ends; pass false when the
 *   ends are buried in other geometry and the caps would never be seen
 * @returns {{positions: Float32Array, materials: Uint8Array}}
 */
export function tube(path, radius, { material = 0, sides = 6, closedEnds = true } = {}) {
  requirePositive('tube', 'radius', radius)
  if (!Number.isInteger(sides) || sides < 3) {
    throw new RangeError(`tube: sides must be an integer of at least 3, got ${sides}`)
  }
  const points = distinct(path)
  if (points.length < 2) throw new RangeError('tube: path needs at least two distinct points')

  // Unit direction of each segment.
  const dirs = []
  for (let i = 1; i < points.length; i++) dirs.push(normalize(sub(points[i], points[i - 1])))

  // Bevel the sharp bends: use the corner point twice and give the
  // zero-length "segment" between the two copies the direction halfway round
  // the bend. The loop below then sees two bends of half the angle. An exact
  // reversal has no halfway direction, so any direction across the path will
  // do. Walking backwards keeps the indices still to be visited valid.
  for (let i = dirs.length - 1; i > 0; i--) {
    if (dot(dirs[i - 1], dirs[i]) < SHARPEST_MITRE) {
      const sum = add(dirs[i - 1], dirs[i])
      dirs.splice(i, 0, length(sum) > 1e-6 ? normalize(sum) : across(dirs[i]))
      points.splice(i, 0, points[i])
    }
  }

  // u and v span the cross-section. The starting u is horizontal, which makes
  // v point up on a level tube. From there u is only ever carried forward by
  // transport(), never picked afresh, so the cross-section cannot flip
  // partway along.
  let u = across(dirs[0])

  const rings = []
  for (let i = 0; i < points.length; i++) {
    const before = dirs[Math.max(i - 1, 0)]
    const after = dirs[Math.min(i, dirs.length - 1)]

    // The ring's plane is perpendicular to the bisector of the two segments.
    // At the ends, before === after and the bisector is the segment itself.
    const tangent = normalize(add(before, after))
    u = transport(u, before, tangent)
    const v = cross(tangent, u)

    // Mitre: `bend` lies in the ring's plane and points across the corner.
    // Stretching the ring along it by 1 / cos(half the bend angle) makes the
    // ring the exact cut of both neighbouring prisms.
    const bend = sub(after, before)
    const bendSquared = dot(bend, bend)
    const stretch = 1 / dot(tangent, before) - 1

    const ring = []
    for (let k = 0; k < sides; k++) {
      // v points up on a level tube (a quarter turn from u). Starting half a
      // step past it centres a flat face, not a corner, on top.
      const angle = TAU / 4 + (k + 0.5) * TAU / sides
      let offset = add(mul(u, radius * Math.cos(angle)), mul(v, radius * Math.sin(angle)))
      if (bendSquared > 1e-12) {
        offset = add(offset, mul(bend, stretch * dot(offset, bend) / bendSquared))
      }
      const corner = add(points[i], offset)
      // The two rings of a bevel are hinged on the bend's axis, so a corner
      // lying on that axis is in the same place in both, give or take
      // rounding. Make it the very same point, for the test further down.
      const twin = i > 0 && points[i] === points[i - 1] ? rings[i - 1][k] : null
      ring.push(twin && length(sub(corner, twin)) <= SAME_POINT ? twin : corner)
    }
    rings.push(ring)

    u = transport(u, tangent, after)
  }

  // Ring vertices run counter-clockwise when seen from ahead on the path
  // (u x v = tangent), so a side quad a[k], a[k+1], b[k+1], b[k] faces outward.
  const out = []
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i]
    const b = rings[i + 1]
    for (let k = 0; k < sides; k++) {
      const next = (k + 1) % sides
      // The quad a[k], a[next], b[next], b[k] as two triangles, leaving out
      // one that has collapsed to a line because the rings share its corner.
      // It would draw nothing, but to whatever reads the mesh next it is a
      // normal of NaN and an edge that looks open.
      if (a[next] !== b[next]) tri(out, a[k], a[next], b[next])
      if (a[k] !== b[k]) tri(out, a[k], b[next], b[k])
    }
  }
  if (closedEnds) {
    // A fan over each end polygon. The start cap faces backwards along the
    // path, so its order is reversed.
    const first = rings[0]
    const last = rings[rings.length - 1]
    for (let k = 1; k + 1 < sides; k++) {
      tri(out, first[0], first[k + 1], first[k])
      tri(out, last[0], last[k], last[k + 1])
    }
  }
  return toMesh(out, material, 'tube')
}

/**
 * Path of a cable hanging between two points, for tube().
 *
 * A real hanging cable is a catenary; a parabola is indistinguishable at
 * these sizes and needs no solving. The lowest point is `sag` metres below
 * the middle of the straight line between the ends.
 *
 * @param {number[]} from
 * @param {number[]} to
 * @param {number} sag             metres the middle hangs below a taut line
 * @param {number} [segments=6]    straight pieces; the path has segments + 1 points
 * @returns {number[][]}
 */
export function cablePath(from, to, sag, segments = 6) {
  if (!Number.isInteger(segments) || segments < 1) {
    throw new RangeError(`cablePath: segments must be a positive integer, got ${segments}`)
  }
  const path = []
  for (let i = 0; i <= segments; i++) {
    const s = i / segments
    const p = add(from, mul(sub(to, from), s))
    p[1] -= 4 * sag * s * (1 - s) // 0 at both ends, `sag` at s = 0.5
    path.push(p)
  }
  return path
}

// ---------------------------------------------------------------------------
// panel

/**
 * A flat four-cornered sheet: signs, awnings, screens, solar panels.
 *
 * Without `thickness` the panel is a bare quad. It is double-sided by default
 * (4 triangles) so it shows from both sides whichever way the corners were
 * listed; pass doubleSided: false for a sign flat against a wall (2
 * triangles), and then the corner order matters.
 *
 * With `thickness` it is a closed box of 12 triangles, extruded by half the
 * thickness to each side of the quad. A box is wound outward whichever way
 * the corners were listed.
 *
 * The corners must go round the quad, and the quad must be convex. Listing
 * them in a Z (top-left, top-right, bottom-left, bottom-right) throws: that
 * shape is a bow tie, and it would draw as a sign with a bite out of it.
 *
 * @param {number[][]} corners  four [x, y, z] points around the quad, counter-clockwise
 *   when seen from the front
 * @param {object} [options]
 * @param {string|number} [options.material=0]        material name, or palette index 0..255
 * @param {number} [options.thickness=0]       metres; 0 gives a bare quad
 * @param {boolean} [options.doubleSided=true] bare quad only: also emit the back face
 * @returns {{positions: Float32Array, materials: Uint8Array}}
 */
export function panel(corners, { material = 0, thickness = 0, doubleSided = true } = {}) {
  if (corners.length !== 4) throw new RangeError(`panel: needs exactly 4 corners, got ${corners.length}`)
  if (!(thickness >= 0)) throw new RangeError(`panel: thickness must be zero or positive, got ${thickness}`)
  const [a, b, c, d] = corners
  const out = []

  // The cross product of the diagonals is the front-facing normal, and stays
  // sensible when the four corners are not quite in one plane. Walking round
  // a convex quad, every corner turns the same way about that normal. A
  // corner that does not means a bow tie, a dart, a quad with no area or a
  // NaN, none of which two triangles can draw correctly.
  const normal = cross(sub(c, a), sub(d, b))
  for (let i = 0; i < 4; i++) {
    const here = corners[(i + 1) % 4]
    const turn = cross(sub(here, corners[i]), sub(corners[(i + 2) % 4], here))
    if (!(dot(turn, normal) > 0)) {
      throw new RangeError('panel: corners must be four finite points in order round a convex quad')
    }
  }

  if (thickness === 0) {
    quad(out, a, b, c, d)
    if (doubleSided) quad(out, a, d, c, b)
    return toMesh(out, material, 'panel')
  }

  const half = mul(normalize(normal), thickness / 2)
  const front = corners.map((p) => add(p, half))
  const back = corners.map((p) => sub(p, half))
  quad(out, front[0], front[1], front[2], front[3])
  quad(out, back[0], back[3], back[2], back[1])
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4
    quad(out, back[i], back[j], front[j], front[i])
  }
  return toMesh(out, material, 'panel')
}

// ---------------------------------------------------------------------------
// lattices: railing and grating

/**
 * A railing: vertical posts along a path, joined by one or more rails.
 *
 * `path` runs along the floor edge the railing stands on. Rails follow it
 * (so a railing on a ramp slopes with the ramp); posts are always vertical.
 * There is a post at every path point and enough evenly spaced ones between
 * that no gap exceeds `spacing`. Rails sit at equal steps up to `height`:
 * rails: 2 gives a top rail and a mid rail.
 *
 * Posts are half as thick again as the rails and stand a little proud of the
 * top rail. Besides looking like a railing, that keeps post faces from lying
 * in the same plane as rail faces, where they would flicker.
 *
 * Triangles with the default square section: 12 per post; each rail is 8 per
 * path segment plus 4.
 *
 * @param {number[][]} path  floor-level [x, y, z] points, at least two distinct
 * @param {object} [options]
 * @param {string|number} [options.material=0]  material name, or palette index 0..255
 * @param {number} [options.height=1.1]  metres from the path to the top rail's centre
 * @param {number} [options.spacing=2]   largest gap between posts, metres
 * @param {number} [options.rails=2]     number of rails, >= 1
 * @param {number} [options.radius=0.03] rail radius, metres (see tube)
 * @param {number} [options.sides=4]     cross-section corners of rails and posts
 * @returns {{positions: Float32Array, materials: Uint8Array}}
 */
export function railing(path, { material = 0, height = 1.1, spacing = 2, rails = 2, radius = 0.03, sides = 4 } = {}) {
  requirePositive('railing', 'height', height)
  requirePositive('railing', 'spacing', spacing)
  if (!Number.isInteger(rails) || rails < 1) {
    throw new RangeError(`railing: rails must be a positive integer, got ${rails}`)
  }
  const points = distinct(path)
  if (points.length < 2) throw new RangeError('railing: path needs at least two distinct points')
  const raise = (p, dy) => [p[0], p[1] + dy, p[2]]
  const parts = []

  for (let r = 1; r <= rails; r++) {
    parts.push(tube(points.map((p) => raise(p, height * r / rails)), radius, { material, sides }))
  }

  // Each segment contributes its start and its interior posts; the end of one
  // segment is the start of the next, so only the path's last point is added
  // separately. On a closed loop the first post already stands there.
  const feet = []
  for (let i = 0; i + 1 < points.length; i++) {
    const span = sub(points[i + 1], points[i])
    // The small bias stops a 6 m run at 2 m spacing becoming 4 gaps through rounding.
    const gaps = Math.max(1, Math.ceil(length(span) / spacing - 1e-9))
    for (let g = 0; g < gaps; g++) feet.push(add(points[i], mul(span, g / gaps)))
  }
  const last = points[points.length - 1]
  if (length(sub(last, points[0])) > SAME_POINT) feet.push(last)

  for (const foot of feet) {
    parts.push(tube([foot, raise(foot, height + radius)], radius * 1.5, { material, sides }))
  }
  return mergeMeshes(parts)
}

/**
 * A rectangular grid of bars: catwalk floors, drain covers, vents.
 *
 * The grating is centred on the origin in the XZ plane with its top surface
 * at y = 0; place it with transformMesh. It is built like real bar grating:
 * full-depth bars running along X carry the load, and half-depth cross bars
 * running along Z are threaded through their middles. The two sets therefore
 * share no plane, which matters because overlapping coplanar faces flicker.
 *
 * `spacing` is a target: bars are spread evenly so the outer ones sit flush
 * with the edges. Triangles: 12 per bar. The default 0.5 m is far coarser
 * than real grating and reads as grating at game scale; halving it doubles
 * the triangle count.
 *
 * It is drawn only. Put a collision floor under anything meant to be walked on.
 *
 * @param {number} sizeX  metres along X
 * @param {number} sizeZ  metres along Z
 * @param {object} [options]
 * @param {string|number} [options.material=0]  material name, or palette index 0..255
 * @param {number} [options.spacing=0.5] target distance between bar centres, metres
 * @param {number} [options.bar=0.05]    bar width, and depth of the main bars, metres
 * @returns {{positions: Float32Array, materials: Uint8Array}}
 */
export function grating(sizeX, sizeZ, { material = 0, spacing = 0.5, bar = 0.05 } = {}) {
  requirePositive('grating', 'spacing', spacing)
  requirePositive('grating', 'bar', bar)
  if (!(sizeX > 3 * bar && sizeZ > 3 * bar)) {
    throw new RangeError(`grating: sizes must exceed three bar widths, got ${sizeX} x ${sizeZ} with bar ${bar}`)
  }
  // Bar centres spread evenly from -reach to +reach, about `spacing` apart.
  const centres = (reach) => {
    const gaps = Math.max(1, Math.round(2 * reach / spacing))
    return Array.from({ length: gaps + 1 }, (_, i) => -reach + 2 * reach * i / gaps)
  }
  const parts = []
  const halfX = sizeX / 2
  const halfZ = sizeZ / 2
  const w = bar / 2

  // Main bars along X: full length, top at y = 0, outer faces flush with the
  // Z edges. Each is a horizontal quad at mid-depth, thickened into a box.
  for (const z of centres(halfZ - w)) {
    parts.push(panel(
      [[-halfX, -w, z - w], [-halfX, -w, z + w], [halfX, -w, z + w], [halfX, -w, z - w]],
      { material, thickness: bar },
    ))
  }
  // Cross bars along Z: half as deep and centred in the main bars' depth.
  // They end inside the outermost main bars and are inset one bar width from
  // the X edges, so none of their faces coincides with a main bar's.
  for (const x of centres(halfX - bar)) {
    parts.push(panel(
      [[x - w, -w, -halfZ + w], [x - w, -w, halfZ - w], [x + w, -w, halfZ - w], [x + w, -w, -halfZ + w]],
      { material, thickness: w },
    ))
  }
  return mergeMeshes(parts)
}

// ---------------------------------------------------------------------------
// loft

/**
 * A closed solid through a row of rings: a tapered prism, or a faceted limb,
 * torso or head when there are more than two rings.
 *
 * Every ring is a list of [x, y, z] corners, all rings with the same count,
 * listed the same way round (corner k of one ring is joined to corner k of
 * the next). Between two rings each pair of neighbouring corners makes a
 * quad of two triangles, which need not be planar: that is the facet look.
 * Each end is closed by a fan from the ring's centroid (so a ring should be
 * convex seen along the loft), and the last ring's fan can be pulled to
 * another point with `endCentre`: a pinched hat crown, a pointed tie.
 *
 * Which way round the corners go does not matter: the solid is turned
 * outward afterwards by the sign of its volume. A ring that collapses to a
 * point would make triangles of no area, which throws; end a shape on a
 * small ring instead.
 *
 * Triangles: 2 * corners * (rings - 1) + 2 * corners.
 *
 * @param {number[][][]} rings  at least two rings of at least three [x, y, z] corners each
 * @param {object} [options]
 * @param {string|number} [options.material=0]  material name, or palette index 0..255
 * @param {number[]} [options.endCentre]        where the last ring's fan meets; its centroid by default
 * @returns {{positions: Float32Array, materials: Uint8Array}}
 */
export function loft(rings, { material = 0, endCentre } = {}) {
  const n = rings[0]?.length
  if (rings.length < 2 || !(n >= 3) || rings.some((ring) => ring.length !== n)) {
    throw new RangeError('loft: needs at least two rings with the same number (at least 3) of corners')
  }
  const centroid = (ring) => mul(ring.reduce(add, [0, 0, 0]), 1 / n)
  const out = []
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n
      quad(out, rings[r][k], rings[r][j], rings[r + 1][j], rings[r + 1][k])
    }
  }
  const first = rings[0]
  const last = rings[rings.length - 1]
  const start = centroid(first)
  const end = endCentre ?? centroid(last)
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n
    tri(out, start, first[j], first[k])
    tri(out, end, last[k], last[j])
  }
  // Six times the signed volume (tetrahedra against the first corner). The
  // triangles above share one winding, so one sign says whether all of them
  // face in; a solid of no volume at all is an error.
  const o = first[0]
  let six = 0
  for (let i = 0; i < out.length; i += 9) {
    const a = sub(out.slice(i, i + 3), o)
    const b = sub(out.slice(i + 3, i + 6), o)
    const c = sub(out.slice(i + 6, i + 9), o)
    six += dot(a, cross(b, c))
    if (!(length(cross(sub(b, a), sub(c, a))) > SAME_POINT)) {
      throw new RangeError(`loft: triangle ${i / 9} has no area; rings must not repeat or collapse to a point`)
    }
  }
  if (six < 0) {
    for (let i = 0; i < out.length; i += 9) {
      for (let k = 3; k < 6; k++) [out[i + k], out[i + k + 3]] = [out[i + k + 3], out[i + k]]
    }
  }
  return toMesh(out, material, 'loft')
}

// ---------------------------------------------------------------------------
// mesh helpers

/**
 * Concatenate meshes into one. Triangle order follows the list order.
 *
 * @param {{positions: Float32Array, materials: Uint8Array}[]} meshes
 * @returns {{positions: Float32Array, materials: Uint8Array}}
 */
export function mergeMeshes(meshes) {
  const positions = new Float32Array(meshes.reduce((total, mesh) => total + mesh.positions.length, 0))
  const materials = new Uint8Array(positions.length / 9)
  let offset = 0
  for (const mesh of meshes) {
    positions.set(mesh.positions, offset)
    materials.set(mesh.materials, offset / 9)
    offset += mesh.positions.length
  }
  return { positions, materials }
}

/**
 * A moved copy of a mesh: scaled, then turned about +Y, then translated.
 *
 * Yaw follows the project's orientation convention (src/shared/orientation.js):
 * a mesh built facing +Z ends up facing (sin yaw, 0, cos yaw). Scale is a
 * single positive number; a negative or per-axis mirror would turn every
 * triangle inside out.
 *
 * @param {{positions: Float32Array, materials: Uint8Array}} mesh
 * @param {object} [options]
 * @param {number[]} [options.translate=[0,0,0]] metres
 * @param {number} [options.yaw=0]               radians about +Y
 * @param {number} [options.scale=1]             uniform, positive
 * @returns {{positions: Float32Array, materials: Uint8Array}}
 */
export function transformMesh(mesh, { translate = [0, 0, 0], yaw = 0, scale = 1 } = {}) {
  requirePositive('transformMesh', 'scale', scale)
  if (translate.length !== 3 || ![...translate, yaw, scale].every(Number.isFinite)) {
    throw new RangeError(`transformMesh: needs a finite [x, y, z] translate, yaw and scale, got [${translate}], ${yaw} and ${scale}`)
  }
  const sin = Math.sin(yaw)
  const cos = Math.cos(yaw)
  const from = mesh.positions
  const positions = new Float32Array(from.length)
  for (let i = 0; i < from.length; i += 3) {
    const x = from[i] * scale
    const z = from[i + 2] * scale
    positions[i] = x * cos + z * sin + translate[0]
    positions[i + 1] = from[i + 1] * scale + translate[1]
    positions[i + 2] = z * cos - x * sin + translate[2]
  }
  return { positions, materials: mesh.materials.slice() }
}
