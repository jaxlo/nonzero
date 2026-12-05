// Shapes the Root's assets share: regular polygonal prisms and rings.
// Not an asset (the "_" says so).
//
// Why polygons and not cylinders: the court and the stack are round, and a
// true cylinder on a 0.25 m grid bakes as hundreds of slightly different
// facets, each its own triangles and its own tone (the greybox court cost
// about 12 000 triangles). A regular polygon with flat sides costs two
// triangles a side, reads as concrete panels in the game's flat-colour look,
// and every side is a plane turned about +Y only, which the sharp mesher
// bakes exactly (docs/authoring.md, section 8).
//
// A prism is the intersection of one half-space per side; the region
// OUTSIDE a prism (to cut a ring's hole with its own material) is the union
// of the opposite half-spaces. Side 0 faces +Z; the sides go round toward +X.

import { box, halfSpace, intersect, translate, union } from '../../src/bake/sdf.js'

/** The outward normal of each side of a regular polygon, side 0 facing +Z. */
export function sideNormals(sides) {
  return Array.from({ length: sides }, (_, i) => {
    const a = (2 * Math.PI * i) / sides
    return [Math.sin(a), 0, Math.cos(a)]
  })
}

/** Corner radius of a regular polygon with the given inradius (centre to the middle of a side). */
export function cornerRadius(sides, inradius) {
  return inradius / Math.cos(Math.PI / sides)
}

/**
 * An upright prism: a regular polygon `inradius` from the centre to each
 * side, from y0 to y1. Its sides are `side`, its top and bottom `cap`.
 */
export function prism(sides, inradius, y0, y1, side, cap = side) {
  const r = cornerRadius(sides, inradius) + 0.01
  const block = translate([0, (y0 + y1) / 2, 0], box([2 * r, y1 - y0, 2 * r], cap))
  return intersect(block, ...sideNormals(sides).map((n) => halfSpace(n, inradius, side)))
}

/** Everything outside the prism of that inradius (infinite: only to intersect with). */
export function outside(sides, inradius, material) {
  return union(...sideNormals(sides).map(([x, y, z]) => halfSpace([-x, -y, -z], -inradius, material)))
}

/** A flat ring between two inradii, from y0 to y1; its inner faces are `inner`. */
export function ring(sides, inner, outer, y0, y1, side, cap = side, innerMaterial = side) {
  return intersect(prism(sides, outer, y0, y1, side, cap), outside(sides, inner, innerMaterial))
}

/** The corners of the polygon of that inradius at height y, from side 0's right end, going round. */
export function polygon(sides, inradius, y) {
  const r = cornerRadius(sides, inradius)
  return Array.from({ length: sides }, (_, i) => {
    const a = (2 * Math.PI * (i - 0.5)) / sides
    return [r * Math.sin(a), y, r * Math.cos(a)]
  })
}
