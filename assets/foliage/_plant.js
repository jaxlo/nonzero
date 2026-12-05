// Helpers shared by the foliage assets (a file starting with '_' is not an
// asset; docs/authoring.md, section 3).
//
// Plants are mostly THIN geometry (src/bake/thin.js): a leaf is one flat quad,
// a stem or a vine is a 3-sided tube. A grid cannot hold anything that thin,
// and written directly a leaf costs two triangles, so a wall of vines stays
// cheap. The colour is flat per face, which is the game's style, so the read
// comes from many small facets turned slightly different ways, each catching
// the fixed light a little differently.
//
// Everything takes the asset's seeded `rng`: never Math.random (the bake's
// cache relies on the same seed giving the same plant).

import { materialIndex } from '../../src/bake/palette.js'
import { panel, tube } from '../../src/bake/thin.js'

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const unit = (a) => mul(a, 1 / Math.hypot(...a))

/**
 * One leaf: a diamond quad (stem, side, tip, side) centred on `at`.
 *
 * `facing` is roughly where the leaf's front looks; `up` is the direction
 * its tip points (made square to `facing` here). Single-sided by default,
 * two triangles: right for vines on a wall and for ground cover, which are
 * only ever seen from the front. Pass `doubleSided` for a leaf seen from
 * both sides (a fern frond, a trailing strand).
 */
export function leaf(at, { facing, up = [0, 1, 0], length = 0.4, width = 0.25, material = 'leaf', doubleSided = false }) {
  const n = unit(facing)
  const u = unit(cross(up, n)) // across the leaf, to its right seen from the front
  const v = cross(n, u) // along the leaf, toward the tip
  const half = length / 2
  const side = width / 2
  // stem, right, tip, left: counter-clockwise seen from the front (u x v = n).
  const corners = [add(at, mul(v, -half)), add(at, mul(u, side)), add(at, mul(v, half)), add(at, mul(u, -side))]
  return panel(corners, { material, doubleSided })
}

/**
 * A wandering stem from `start`, `length` metres along `dir` (a unit vector),
 * in steps of about `step` metres, drifting sideways by up to `wander` per
 * step and staying between `zMin` and `zMax` off the wall (z) if given.
 * Returns the points, so the caller can hang leaves on them.
 */
export function stemPath(rng, start, dir, length, { step = 0.6, wander = 0.15, zMin = -Infinity, zMax = Infinity } = {}) {
  const points = [start]
  const steps = Math.max(1, Math.round(length / step))
  let p = start
  for (let i = 0; i < steps; i++) {
    p = add(p, mul(dir, length / steps))
    p = [p[0] + rng.range(-wander, wander), p[1], Math.min(zMax, Math.max(zMin, p[2] + rng.range(-wander, wander) * 0.5))]
    points.push(p)
  }
  return points
}

/** A stem or vine as a 3-sided tube: 6 triangles a segment. */
export function stem(points, radius, material) {
  return tube(points, radius, { material, sides: 3, closedEnds: false })
}

/**
 * Points every `spacing` metres along a polyline (the first one half a
 * spacing in), for hanging leaves on a stem at even intervals.
 */
export function along(points, spacing) {
  const out = []
  let carry = spacing / 2
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const span = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
    while (carry <= span) {
      const s = carry / span
      out.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s, a[2] + (b[2] - a[2]) * s])
      carry += spacing
    }
    carry -= span
  }
  return out
}

/** Pick from `[[item, weight], ...]` by weight. */
export function weighted(rng, choices) {
  let r = rng.next() * choices.reduce((sum, [, w]) => sum + w, 0)
  for (const [item, w] of choices) {
    r -= w
    if (r <= 0) return item
  }
  return choices[choices.length - 1][0]
}

/** Throw a sentence unless `value` is a number in [min, max]. */
export function check(asset, name, value, min, max) {
  if (!(Number.isFinite(value) && value >= min && value <= max)) {
    throw new Error(`foliage/${asset}: ${name} must be a number from ${min} to ${max}, got ${value}`)
  }
}

/**
 * A low dome over an irregular outline: a fan of triangles from a raised
 * centre to a ring of seeded points on the ellipse width x depth, lying in
 * the XZ plane and facing up. `sides` triangles. For moss mats and the soil
 * under a tree.
 */
export function dome(rng, { width, depth, rise = 0.04, base = 0.02, sides = 10, material, ragged = 0.3 }) {
  const ring = []
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * 2 * Math.PI
    const r = 1 - ragged * rng.next()
    ring.push([Math.cos(a) * r * width / 2, base, Math.sin(a) * r * depth / 2])
  }
  const centre = [rng.range(-0.1, 0.1) * width, base + rise, rng.range(-0.1, 0.1) * depth]
  const out = []
  // Angle increasing from +X toward +Z turns clockwise seen from above, so
  // each triangle is centre, next, this to face up.
  for (let i = 0; i < sides; i++) out.push(...centre, ...ring[(i + 1) % sides], ...ring[i])
  return { positions: Float32Array.from(out), materials: new Uint8Array(sides).fill(materialIndex(material)) }
}

/**
 * A grass blade: a tapering quad from a base `width` wide at `at` to a
 * narrow tip `height` up, leaning by `lean` (an [x, z] offset of the tip),
 * turned `yaw` about +Y. Double-sided, 4 triangles: a blade is seen from
 * every side.
 */
export function blade(at, { height, width = 0.08, lean = [0, 0], yaw = 0, material = 'grass' }) {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const across = [c * width / 2, 0, -s * width / 2]
  const tip = [at[0] + lean[0], at[1] + height, at[2] + lean[1]]
  const tipAcross = mul(across, 0.15)
  return panel([add(at, mul(across, -1)), add(at, across), add(tip, tipAcross), add(tip, mul(tipAcross, -1))], { material })
}
