// The soccer ball of design.md D30: a giant football of radius 0.5 m, 1 m
// tall (resized from a size-5 ball's 0.11 m on 2026-12-06), the origin at
// its centre. The server simulates it as a sphere of
// that radius and the client draws this mesh where the server says the
// ball is, so nothing here collides (`collision: false`).
//
// It is the classic ball itself: a truncated icosahedron, 12 black
// pentagons and 20 white hexagons, 116 triangles. A grid cannot hold that
// shape at this size (the whole ball is 22 cm, and the sharp mesher bevels
// every edge that is oblique to all three axes, which here is all of them),
// and thin.js has no pentagon, so the faces are written directly as
// triangles. That is safe for the reason thin.js gives for its own shapes:
// the polyhedron is convex, so each face is a fan from its first corner,
// ordered counter-clockwise about its outward normal, and the surface is
// closed and wound outward by construction.
//
// How the faces are found: cut each of the icosahedron's 12 corners off a
// third of the way along its 5 edges. The cuts are the pentagons; what is
// left of each of the 20 triangles is a regular hexagon.

import { materialIndex } from '../../src/bake/palette.js'

// The ball's radius, taken at the middle of its edges. The vertices are 2%
// further out and the middle of a hexagon 7% further in, so the drawn ball
// reads as this size; resting on the ground it floats by 5 to 7 mm, which
// nobody sees at the camera's 8 m.
const RADIUS = 0.5 // must equal BALL_RADIUS in src/server/ball.js

const PHI = (1 + Math.sqrt(5)) / 2

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const scaled = (a, s) => [a[0] * s, a[1] * s, a[2] * s]
const unit = (a) => scaled(a, 1 / Math.hypot(...a))
const mean = (points) => scaled(points.reduce((sum, p) => [sum[0] + p[0], sum[1] + p[1], sum[2] + p[2]], [0, 0, 0]), 1 / points.length)

// The icosahedron: (0, +-1, +-PHI) and its two cyclic shifts, edge length 2.
function icosahedron() {
  const corners = []
  for (const a of [-1, 1]) for (const b of [-PHI, PHI]) corners.push([0, a, b], [a, b, 0], [b, 0, a])
  const touching = (i, j) => i !== j && Math.abs(Math.hypot(...sub(corners[i], corners[j])) - 2) < 1e-9
  return { corners, touching }
}

// A face's corners in counter-clockwise order seen from outside.
function aroundOutward(points) {
  const centre = mean(points)
  const normal = unit(centre)
  const u = unit(sub(points[0], centre))
  const w = cross(normal, u)
  const angle = (p) => Math.atan2(dot(sub(p, centre), w), dot(sub(p, centre), u))
  return [...points].sort((a, b) => angle(a) - angle(b))
}

export default {
  collision: false,

  build() {
    const { corners, touching } = icosahedron()
    // The point a third of the way from corner i toward corner j.
    const cut = (i, j) => sub(corners[i], scaled(sub(corners[i], corners[j]), 1 / 3))
    const all = corners.map((_, i) => i)

    const faces = []
    for (const i of all) {
      faces.push({ points: all.filter((j) => touching(i, j)).map((j) => cut(i, j)), material: 'plastic.black' })
      for (const j of all) for (const k of all) {
        if (i < j && j < k && touching(i, j) && touching(j, k) && touching(i, k)) {
          faces.push({ points: [cut(i, j), cut(j, i), cut(j, k), cut(k, j), cut(k, i), cut(i, k)], material: 'plastic.white' })
        }
      }
    }

    // Every edge of this solid is as far from the centre as every other, and
    // the edge from cut(i, j) to cut(j, i) has the middle of the
    // icosahedron's edge i-j as its own middle: scale that to RADIUS.
    const neighbour = all.find((j) => touching(0, j))
    const scale = RADIUS / Math.hypot(...mean([corners[0], corners[neighbour]]))

    const positions = []
    const materials = []
    for (const face of faces) {
      const ring = aroundOutward(face.points).map((p) => scaled(p, scale))
      const material = materialIndex(face.material)
      for (let n = 1; n + 1 < ring.length; n++) {
        positions.push(...ring[0], ...ring[n], ...ring[n + 1])
        materials.push(material)
      }
    }
    return { thin: { positions: new Float32Array(positions), materials: new Uint8Array(materials) } }
  },
}
