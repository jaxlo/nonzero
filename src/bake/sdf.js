// Signed distance fields as an expression tree: how every asset is described.
//
// A signed distance field (SDF) is a function of a point in space that says
// how far the point is from a surface: negative inside the shape, positive
// outside, zero exactly on it. Shapes written this way combine with one-line
// operators (the union of two shapes is the smaller of their distances), and
// the result is always a closed surface, which is why the project uses them
// for generated assets (design.md D5).
//
// Asset code does not write the function itself. It calls the constructors
// below, which return plain data objects ("nodes"), and nests them:
//
//   const post = cylinder(0.1, 3, 'metal.dark')              // radius, height
//   const lamp = translate([0, 1.6, 0], sphere(0.25, 'neon.amber'))
//   const tree = union(post, lamp)
//
// Because the result is data and not an opaque closure, the bake can inspect
// it (design.md A1). This module provides what the bake needs from a tree:
//
//   distanceAt(tree, x, y, z)     the field's value at a point
//   materialAt(tree, x, y, z)     the material name of the nearest surface
//   tree.bounds                   a box that is guaranteed to contain the surface
//   hashTree(tree)                a fingerprint that changes when the shape does
//   thinFeatures(tree, cellSize)  parts the sampling grid is likely to miss
//
// Conventions
// -----------
// - Units are metres, +Y is up, angles are radians. Primitives are centred on
//   the origin; move them with translate().
// - Argument order: parameters first, child nodes last. Primitives take their
//   material name last, and it may be omitted (DEFAULT_MATERIAL).
// - Vectors are arrays: [x, y, z].
// - Materials are names from src/bake/palette.js. Every primitive carries
//   one, and paint() overrides the material of everything inside it.
// - Constructors throw on nonsense (a negative radius, a missing child), so a
//   mistake stops the bake at the line that made it.
//
// Which material wins where shapes meet: a union shows the material of
// whichever child is nearest, an intersection the child that actually bounds
// the point, and a subtraction always keeps the material of the shape being
// cut (the cut-outs only remove). When children are equally near, the one
// listed first wins.
//
// How evaluation works
// --------------------
// distanceAt() is one recursive function with a case per node kind. There is
// no compilation step: for the grid sizes baked here, walking a tree of a few
// dozen nodes per sample is fast enough, and a plain recursive evaluator is
// easy to read and to extend.
//
// The one optimisation is bounding-box pruning. Every node knows a box that
// contains its surface, so a point outside that box is at least as far from
// the surface as it is from the box. A union uses this to skip children that
// cannot be the nearest one without evaluating them, which keeps a tree of
// many small parts (a facade of windows) from costing the full tree at every
// sample. Pruning never changes which side of the surface a point is on.
//
// The distances do not have to be exact, and inside a union they are not:
// deep inside two overlapping shapes the smaller distance is to a surface
// that is no longer there. Smooth blends, noise and custom() functions bend
// the field further. The mesher is built to rely only on the SIGN of the
// field (which side of the surface a point is on); see src/bake/mesher.js.

import { createHash } from 'node:crypto'
import { DEFAULT_MATERIAL } from './palette.js'
import { valueNoise } from './random.js'

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

/** A ball of the given radius. */
export function sphere(radius, material = DEFAULT_MATERIAL) {
  positive(radius, 'sphere radius')
  return node('sphere', { radius, material, bounds: cube(radius) })
}

/** A box given by its full size [width, height, depth]. */
export function box(size, material = DEFAULT_MATERIAL) {
  const half = vec3(size, 'box size').map((s) => positive(s, 'box size') / 2)
  return node('box', { half, material, bounds: { min: half.map((h) => -h), max: half } })
}

/** An upright cylinder (its axis is Y) of the given radius and full height. */
export function cylinder(radius, height, material = DEFAULT_MATERIAL) {
  positive(radius, 'cylinder radius')
  const halfHeight = positive(height, 'cylinder height') / 2
  const bounds = { min: [-radius, -halfHeight, -radius], max: [radius, halfHeight, radius] }
  return node('cylinder', { radius, halfHeight, material, bounds })
}

/** A sausage: everything within `radius` of the line segment from `a` to `b`. */
export function capsule(a, b, radius, material = DEFAULT_MATERIAL) {
  a = vec3(a, 'capsule start')
  b = vec3(b, 'capsule end')
  positive(radius, 'capsule radius')
  const bounds = {
    min: a.map((v, i) => Math.min(v, b[i]) - radius),
    max: a.map((v, i) => Math.max(v, b[i]) + radius),
  }
  return node('capsule', { a, b, radius, material, bounds })
}

/**
 * Everything on one side of a plane: the solid half is where
 * dot(normal, point) <= offset. So halfSpace([0, 1, 0], 2) is all of space
 * below y = 2.
 *
 * It is infinite, so it cannot be meshed alone. Use it to cut: intersect a
 * box with a tilted half-space to get a ramp or a pitched roof, or subtract
 * one to slice the top off something.
 */
export function halfSpace(normal, offset, material = DEFAULT_MATERIAL) {
  const [nx, ny, nz] = vec3(normal, 'halfSpace normal')
  const length = Math.sqrt(nx * nx + ny * ny + nz * nz)
  positive(length, 'halfSpace normal length')
  finite(offset, 'halfSpace offset')
  const unit = [nx / length, ny / length, nz / length]
  const distance = offset / length
  // Infinite in every direction, except that a plane square to an axis gives
  // one exact limit. That keeps "cut at ground level" from making bounds vague.
  const bounds = { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, Infinity, Infinity] }
  for (let axis = 0; axis < 3; axis++) {
    if (unit[axis] === 1) bounds.max[axis] = distance
    if (unit[axis] === -1) bounds.min[axis] = 0 - distance // not -distance: that would make a -0
  }
  return node('halfSpace', { normal: unit, offset: distance, material, bounds })
}

/**
 * The escape hatch: any function `fn(x, y, z, params) -> distance`.
 *
 * `bounds` ({ min: [x, y, z], max: [x, y, z] }) must contain the whole
 * surface; nothing can work that out from a function, and the mesher refuses
 * a shape that pokes out of its bounds. Pass what the function depends on
 * through `params` where you can: it keeps the function readable on its own.
 *
 * A function cannot be fingerprinted. Its source text can be the same while
 * a variable it captures, or a helper it calls, has changed. So the bake
 * never skips an asset that contains a custom node (containsCustom below):
 * using custom() costs that asset its place in the cache.
 */
export function custom(fn, bounds, material = DEFAULT_MATERIAL, params = {}) {
  check(typeof fn === 'function', 'custom needs a function')
  check(bounds && bounds.min && bounds.max, 'custom needs bounds: { min: [x, y, z], max: [x, y, z] }')
  const min = vec3(bounds.min, 'custom bounds.min')
  const max = vec3(bounds.max, 'custom bounds.max')
  return node('custom', { fn, params, material, bounds: { min, max } })
}

// ---------------------------------------------------------------------------
// Operators
// ---------------------------------------------------------------------------

/** All of the children together. */
export function union(...children) {
  nodes(children, 'union')
  return node('union', { children, bounds: enclose(children.map((c) => c.bounds)) })
}

/**
 * All of the children together, with their junctions rounded off. `radius` is
 * roughly how far from a junction the blend reaches, in metres.
 */
export function smoothUnion(radius, ...children) {
  positive(radius, 'smoothUnion radius')
  nodes(children, 'smoothUnion')
  // Each blend can push the surface outward by up to a quarter of the radius,
  // and blending many children at one spot adds up, but never beyond the
  // radius itself.
  const bulge = Math.min(radius, ((children.length - 1) * radius) / 4)
  return node('smoothUnion', { radius, children, bounds: grow(enclose(children.map((c) => c.bounds)), bulge) })
}

/** The first child with every other child cut out of it. */
export function subtract(base, ...cutters) {
  nodes([base, ...cutters], 'subtract')
  return node('subtract', { base, cutters, bounds: base.bounds })
}

/** Only the space that is inside every child. */
export function intersect(...children) {
  nodes(children, 'intersect')
  const bounds = {
    min: [0, 1, 2].map((axis) => Math.max(...children.map((c) => c.bounds.min[axis]))),
    max: [0, 1, 2].map((axis) => Math.min(...children.map((c) => c.bounds.max[axis]))),
  }
  return node('intersect', { children, bounds })
}

/** The child, with every surface in it given one material. */
export function paint(material, child) {
  nodes([child], 'paint')
  return node('paint', { material, child, bounds: child.bounds })
}

/**
 * Roughen the child's surface with smooth noise: bumps up to `amplitude`
 * metres high and about `wavelength` metres apart. Different seeds give
 * different bumps. Keep amplitude well below wavelength, or the bumps turn
 * into detached blobs.
 */
export function displace({ amplitude, wavelength, seed = 0 }, child) {
  positive(amplitude, 'displace amplitude')
  positive(wavelength, 'displace wavelength')
  finite(seed, 'displace seed')
  nodes([child], 'displace')
  return node('displace', { amplitude, wavelength, seed, child, bounds: grow(child.bounds, amplitude) })
}

// ---------------------------------------------------------------------------
// Transforms and domain helpers
// ---------------------------------------------------------------------------

/** Move the child by [x, y, z]. */
export function translate(offset, child) {
  offset = vec3(offset, 'translate offset')
  nodes([child], 'translate')
  const bounds = {
    min: child.bounds.min.map((v, i) => v + offset[i]),
    max: child.bounds.max.map((v, i) => v + offset[i]),
  }
  return node('translate', { offset, child, bounds })
}

/**
 * Turn the child about the Y axis. A positive angle turns +Z toward +X, the
 * same sense as a player's yaw (src/shared/orientation.js).
 */
export function rotateY(angle, child) {
  const c = Math.cos(finite(angle, 'rotateY angle'))
  const s = Math.sin(angle)
  return rotate([c, 0, s, 0, 1, 0, -s, 0, c], child)
}

/** Turn the child about the X axis. A positive angle turns +Y toward +Z. */
export function rotateX(angle, child) {
  const c = Math.cos(finite(angle, 'rotateX angle'))
  const s = Math.sin(angle)
  return rotate([1, 0, 0, 0, c, -s, 0, s, c], child)
}

/** Turn the child about the Z axis. A positive angle turns +X toward +Y. */
export function rotateZ(angle, child) {
  const c = Math.cos(finite(angle, 'rotateZ angle'))
  const s = Math.sin(angle)
  return rotate([c, -s, 0, s, c, 0, 0, 0, 1], child)
}

// `matrix` is the rotation as nine numbers, row by row. The node's bounds are
// the box around the child's eight rotated corners.
function rotate(matrix, child) {
  nodes([child], 'rotate')
  const { min, max } = child.bounds
  let bounds = { min: [-Infinity, -Infinity, -Infinity], max: [Infinity, Infinity, Infinity] }
  if ([...min, ...max].every(Number.isFinite)) {
    bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
    for (let corner = 0; corner < 8; corner++) {
      const p = [0, 1, 2].map((axis) => ((corner >> axis) & 1 ? max : min)[axis])
      for (let row = 0; row < 3; row++) {
        const v = matrix[row * 3] * p[0] + matrix[row * 3 + 1] * p[1] + matrix[row * 3 + 2] * p[2]
        bounds.min[row] = Math.min(bounds.min[row], v)
        bounds.max[row] = Math.max(bounds.max[row], v)
      }
    }
  }
  return node('rotate', { matrix, child, bounds })
}

/**
 * Enlarge or shrink the child by one factor in every direction. (Stretching
 * by different amounts per axis is not offered: it would make distances
 * wrong by the same amounts.)
 */
export function scale(factor, child) {
  positive(factor, 'scale factor')
  nodes([child], 'scale')
  const bounds = { min: child.bounds.min.map((v) => v * factor), max: child.bounds.max.map((v) => v * factor) }
  return node('scale', { factor, child, bounds })
}

/**
 * Make the child symmetric across a plane through the origin. `axis` is 'x',
 * 'y' or 'z'; the half of the child on the positive side of that axis is kept
 * and reflected onto the negative side. Model one half, get both.
 */
export function mirror(axis, child) {
  axis = axisIndex(axis)
  nodes([child], 'mirror')
  const reach = child.bounds.max[axis]
  check(reach > 0, 'mirror keeps the positive side of the axis, and the child has nothing there')
  const bounds = { min: [...child.bounds.min], max: [...child.bounds.max] }
  bounds.min[axis] = -reach
  return node('mirror', { axis, child, bounds })
}

/**
 * `count` copies of the child in a row along an axis, `spacing` metres apart.
 * The first copy is the child where it stands; the others follow in the
 * positive direction.
 *
 * This costs one evaluation of the child however many copies there are, which
 * is the point of using it instead of a loop of translate() calls. In return
 * the child must be centred on the axis and narrower than the spacing, so
 * that copies cannot overlap; anything else throws.
 */
export function repeat(axis, spacing, count, child) {
  axis = axisIndex(axis)
  positive(spacing, 'repeat spacing')
  check(Number.isInteger(count) && count >= 1, 'repeat count must be a whole number, 1 or more')
  nodes([child], 'repeat')
  check(
    child.bounds.min[axis] >= -spacing / 2 && child.bounds.max[axis] <= spacing / 2,
    'repeat needs a child centred on the axis and narrower than the spacing; use a loop of translate() instead'
  )
  const bounds = { min: [...child.bounds.min], max: [...child.bounds.max] }
  bounds.max[axis] += (count - 1) * spacing
  return node('repeat', { axis, spacing, count, child, bounds })
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

// The material of the surface that the most recent distanceAt() call
// measured. Every primitive sets it as it is evaluated and every operator
// leaves the winning child's value in it, so one walk of the tree yields both
// the distance and the material. A module variable (instead of returning a
// pair) keeps the walk free of allocations: it runs millions of times a bake.
let hitMaterial = DEFAULT_MATERIAL

// How much nearer (in metres) a child must be to take the material from a
// child listed before it. Overlapping parts are often EXACTLY equally near,
// for instance two boxes standing on the same ground plane, and rounding
// errors would then choose between their materials at random, triangle by
// triangle. With this margin a tie goes to the child listed first.
const TIE = 1e-6

/** The signed distance from the point (x, y, z) to the tree's surface: negative inside. */
export function distanceAt(tree, x, y, z) {
  switch (tree.kind) {
    case 'sphere':
      hitMaterial = tree.material
      return Math.sqrt(x * x + y * y + z * z) - tree.radius

    case 'box': {
      hitMaterial = tree.material
      // q is how far the point is past each pair of faces (negative = between them).
      const qx = Math.abs(x) - tree.half[0]
      const qy = Math.abs(y) - tree.half[1]
      const qz = Math.abs(z) - tree.half[2]
      return outside(qx, qy, qz) + Math.min(Math.max(qx, qy, qz), 0)
    }

    case 'cylinder': {
      hitMaterial = tree.material
      // The same idea as the box, in two dimensions: past the side, past the caps.
      const qr = Math.sqrt(x * x + z * z) - tree.radius
      const qy = Math.abs(y) - tree.halfHeight
      return outside(qr, qy, 0) + Math.min(Math.max(qr, qy), 0)
    }

    case 'capsule': {
      hitMaterial = tree.material
      const { a, b } = tree
      const px = x - a[0], py = y - a[1], pz = z - a[2]
      const sx = b[0] - a[0], sy = b[1] - a[1], sz = b[2] - a[2]
      // t is where along the segment the nearest point lies, clamped to its ends.
      // (`|| 1` covers a == b, where the capsule is a sphere.)
      const t = Math.min(Math.max((px * sx + py * sy + pz * sz) / (sx * sx + sy * sy + sz * sz || 1), 0), 1)
      const dx = px - sx * t, dy = py - sy * t, dz = pz - sz * t
      return Math.sqrt(dx * dx + dy * dy + dz * dz) - tree.radius
    }

    case 'halfSpace':
      hitMaterial = tree.material
      return x * tree.normal[0] + y * tree.normal[1] + z * tree.normal[2] - tree.offset

    case 'custom':
      hitMaterial = tree.material
      return tree.fn(x, y, z, tree.params)

    case 'union': {
      let best = Infinity
      let bestMaterial = hitMaterial
      for (const child of tree.children) {
        // Pruning: a child whose box is further away than the best distance
        // so far cannot be nearer. A point inside the box (gap 0) is always
        // evaluated, because the child's distance may be negative there.
        const gap = distanceToBox(child.bounds, x, y, z)
        if (gap > 0 && gap >= best) continue
        const d = distanceAt(child, x, y, z)
        if (d < best - TIE) bestMaterial = hitMaterial
        if (d < best) best = d
      }
      hitMaterial = bestMaterial
      return best
    }

    case 'smoothUnion': {
      // A union whose minimum is rounded: where two distances are within
      // `radius` of each other, the result dips below both, by up to
      // radius / 4 where they are equal. That dip is the fillet.
      const k = tree.radius
      let best = Infinity
      let bestMaterial = hitMaterial
      for (const child of tree.children) {
        // A child more than `radius` further away than the best so far
        // neither wins nor blends.
        const gap = distanceToBox(child.bounds, x, y, z)
        if (gap > 0 && gap >= best + k) continue
        const d = distanceAt(child, x, y, z)
        const blend = Math.max(k - Math.abs(best - d), 0) / k
        if (d < best - TIE) bestMaterial = hitMaterial
        best = Math.min(best, d) - blend * blend * k * 0.25
      }
      hitMaterial = bestMaterial
      return best
    }

    case 'subtract': {
      let d = distanceAt(tree.base, x, y, z)
      const baseMaterial = hitMaterial
      for (const cutter of tree.cutters) {
        // A cutter changes the result only where the point is deeper inside
        // the base than it is far from the cutter.
        const gap = distanceToBox(cutter.bounds, x, y, z)
        if (gap > 0 && gap >= -d) continue
        d = Math.max(d, -distanceAt(cutter, x, y, z))
      }
      hitMaterial = baseMaterial
      return d
    }

    case 'intersect': {
      let worst = -Infinity
      let worstMaterial = hitMaterial
      for (const child of tree.children) {
        const d = distanceAt(child, x, y, z)
        if (d > worst + TIE) worstMaterial = hitMaterial
        if (d > worst) worst = d
      }
      hitMaterial = worstMaterial
      return worst
    }

    case 'paint': {
      const d = distanceAt(tree.child, x, y, z)
      hitMaterial = tree.material
      return d
    }

    case 'displace': {
      const w = tree.wavelength
      return distanceAt(tree.child, x, y, z) + tree.amplitude * valueNoise(x / w, y / w, z / w, tree.seed)
    }

    // A transform moves the shape by moving the sample point the opposite way.
    case 'translate':
      return distanceAt(tree.child, x - tree.offset[0], y - tree.offset[1], z - tree.offset[2])

    case 'rotate': {
      // The inverse of a rotation matrix is its transpose, hence columns here.
      const m = tree.matrix
      return distanceAt(
        tree.child,
        m[0] * x + m[3] * y + m[6] * z,
        m[1] * x + m[4] * y + m[7] * z,
        m[2] * x + m[5] * y + m[8] * z
      )
    }

    case 'scale':
      // Distances measured in the child's space are `factor` times too small or large.
      return distanceAt(tree.child, x / tree.factor, y / tree.factor, z / tree.factor) * tree.factor

    case 'mirror':
      return distanceAt(
        tree.child,
        tree.axis === 0 ? Math.abs(x) : x,
        tree.axis === 1 ? Math.abs(y) : y,
        tree.axis === 2 ? Math.abs(z) : z
      )

    case 'repeat': {
      // Fold the point into the nearest copy's cell: find which copy it is
      // closest to, then shift it back onto the original.
      const along = tree.axis === 0 ? x : tree.axis === 1 ? y : z
      const copy = Math.min(Math.max(Math.round(along / tree.spacing), 0), tree.count - 1)
      const shift = copy * tree.spacing
      return distanceAt(
        tree.child,
        tree.axis === 0 ? x - shift : x,
        tree.axis === 1 ? y - shift : y,
        tree.axis === 2 ? z - shift : z
      )
    }

    default:
      throw new Error(`not an SDF node: ${JSON.stringify(tree)}`)
  }
}

/** The material name of the surface nearest to the point (x, y, z). */
export function materialAt(tree, x, y, z) {
  distanceAt(tree, x, y, z)
  return hitMaterial
}

// Length of the positive parts of (a, b, c): how far outside a point is, given
// how far it is past the limits on each axis.
function outside(a, b, c) {
  a = Math.max(a, 0)
  b = Math.max(b, 0)
  c = Math.max(c, 0)
  return Math.sqrt(a * a + b * b + c * c)
}

// Distance from a point to a bounding box; 0 anywhere inside it.
function distanceToBox({ min, max }, x, y, z) {
  return outside(
    Math.max(min[0] - x, x - max[0]),
    Math.max(min[1] - y, y - max[1]),
    Math.max(min[2] - z, z - max[2])
  )
}

// ---------------------------------------------------------------------------
// Analysis
// ---------------------------------------------------------------------------

/**
 * A fingerprint of the tree (hex SHA-256): equal trees give equal hashes on
 * every run and machine, and any change to a number, a material, the
 * structure or a custom function's source changes it. The bake uses it to
 * skip assets that have not changed (design.md D8). It cannot see what a
 * custom function captures or calls; see containsCustom.
 */
export function hashTree(tree) {
  // JSON walks the whole tree and prints numbers reproducibly. Functions are
  // not JSON, so a custom node's function goes in as its source text.
  const text = JSON.stringify(tree, (key, value) => (typeof value === 'function' ? String(value) : value))
  return createHash('sha256').update(text).digest('hex')
}

/**
 * True if there is a custom() node anywhere in the tree. Such a tree's hash
 * does not prove that the shape is unchanged (see custom), so the bake does
 * not cache it.
 */
export function containsCustom(n) {
  if (n.kind === 'custom') return true
  if (n.kind === 'subtract') return containsCustom(n.base) || n.cutters.some(containsCustom)
  return (n.children ?? (n.child ? [n.child] : [])).some(containsCustom)
}

/**
 * Primitives that the sampling grid will probably lose: a feature needs to be
 * about two cells thick to survive sampling (design.md D7).
 *
 * Returns one entry per distinct thin primitive:
 *   { kind, material, thickness, count, cut }
 * where `thickness` is its thinnest dimension in metres after scaling, `count`
 * how many times it occurs, and `cut` whether it is a cut-out (a thin slot
 * vanishes just like a thin bar does).
 *
 * This reads the tree and does not look at the result, so it has blind spots:
 * it cannot see a thin wall LEFT BEHIND between two cuts or between a shell
 * and its hollow, it cannot see inside custom(), and it flags a thin
 * primitive even when it is buried in something thick. Treat the list as
 * "look here", not as proof either way.
 */
export function thinFeatures(tree, cellSize) {
  const found = new Map()
  const visit = (n, factor, cut) => {
    let thickness
    switch (n.kind) {
      case 'sphere':
      case 'capsule':
        thickness = n.radius * 2
        break
      case 'box':
        thickness = Math.min(...n.half) * 2
        break
      case 'cylinder':
        thickness = Math.min(n.radius, n.halfHeight) * 2
        break
      case 'halfSpace':
      case 'custom':
        return
      case 'subtract':
        visit(n.base, factor, cut)
        for (const cutter of n.cutters) visit(cutter, factor, true)
        return
      default:
        for (const child of n.children ?? [n.child]) visit(child, n.kind === 'scale' ? factor * n.factor : factor, cut)
        return
    }
    thickness *= factor
    if (thickness >= cellSize * 2) return
    const key = `${n.kind} ${n.material} ${thickness} ${cut}`
    const entry = found.get(key) ?? { kind: n.kind, material: n.material, thickness, count: 0, cut }
    entry.count++
    found.set(key, entry)
  }
  visit(tree, 1, false)
  return [...found.values()]
}

// ---------------------------------------------------------------------------
// Construction helpers
// ---------------------------------------------------------------------------

// Nodes are frozen so that asset code cannot change one after its bounds were
// computed from it (or after it was reused somewhere else in the tree).
function node(kind, fields) {
  return Object.freeze({ kind, ...fields })
}

function check(condition, message) {
  if (!condition) throw new Error(`sdf: ${message}`)
}

function finite(value, what) {
  check(Number.isFinite(value), `${what} must be a number, got ${value}`)
  return value
}

function positive(value, what) {
  check(Number.isFinite(value) && value > 0, `${what} must be a positive number, got ${value}`)
  return value
}

function vec3(value, what) {
  check(Array.isArray(value) && value.length === 3, `${what} must be an array [x, y, z]`)
  return value.map((v) => finite(v, what))
}

function nodes(list, what) {
  check(list.length > 0, `${what} needs at least one child node`)
  for (const item of list) {
    check(item && typeof item.kind === 'string' && item.bounds, `${what} was given something that is not an SDF node: ${item}`)
  }
}

function axisIndex(axis) {
  const index = ['x', 'y', 'z'].indexOf(axis)
  check(index >= 0, `axis must be 'x', 'y' or 'z', got ${axis}`)
  return index
}

// Bounds of a primitive that reaches `r` in every direction.
function cube(r) {
  return { min: [-r, -r, -r], max: [r, r, r] }
}

// The smallest box around several boxes.
function enclose(boxes) {
  return {
    min: [0, 1, 2].map((axis) => Math.min(...boxes.map((b) => b.min[axis]))),
    max: [0, 1, 2].map((axis) => Math.max(...boxes.map((b) => b.max[axis]))),
  }
}

// A box made larger by `amount` on every side.
function grow(bounds, amount) {
  return { min: bounds.min.map((v) => v - amount), max: bounds.max.map((v) => v + amount) }
}
