// Triangle-mesh levels for tests, so `npm test` can exercise the mesh path of
// the physics world (shared/level.js) without a bake.
//
// The meshes are made from the same box descriptions as the compound levels
// in test/helpers/level.js ({ halfExtents, position, rotation? }), so a test
// can build one level both ways and ask whether the character behaves the
// same on it. The output is the shared mesh shape that the bake writes to a
// `.col.bin` file: { positions (nine floats per triangle, counter-clockwise
// seen from outside), materials (one byte per triangle, unused by collision) }.
import { createLevel } from '../../src/shared/level.js'

/** Rotate the vector [x, y, z] by the unit quaternion q. */
function rotate(q, [x, y, z]) {
  // v + 2 * qv x (qv x v + w * v), the usual expansion of q v q*.
  const cx = q.y * z - q.z * y + q.w * x
  const cy = q.z * x - q.x * z + q.w * y
  const cz = q.x * y - q.y * x + q.w * z
  return [
    x + 2 * (q.y * cz - q.z * cy),
    y + 2 * (q.z * cx - q.x * cz),
    z + 2 * (q.x * cy - q.y * cx),
  ]
}

/**
 * The triangles of one box, as a flat list of numbers. `cells` splits the TOP
 * face into cells x cells rectangles (two triangles each, the diagonal
 * alternating like a chessboard), which is how a test gets a finely
 * tessellated floor; the other five faces stay two triangles each.
 */
function boxTriangles({ halfExtents: [hx, hy, hz], position, rotation = { x: 0, y: 0, z: 0, w: 1 } }, cells) {
  const out = []
  const corner = (p) => {
    const r = rotate(rotation, p)
    out.push(r[0] + position[0], r[1] + position[1], r[2] + position[2])
  }
  // a, b, c, d go round the face counter-clockwise seen from outside; `flip`
  // cuts the quad along its other diagonal.
  const quad = (a, b, c, d, flip = false) => {
    for (const p of flip ? [a, b, d, b, c, d] : [a, b, c, a, c, d]) corner(p)
  }
  quad([hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz])     // +x
  quad([-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]) // -x
  quad([-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz], [-hx, -hy, hz]) // -y
  quad([-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz])     // +z
  quad([hx, -hy, -hz], [-hx, -hy, -hz], [-hx, hy, -hz], [hx, hy, -hz]) // -z
  for (let i = 0; i < cells; i++) {                                     // +y
    for (let j = 0; j < cells; j++) {
      const x0 = -hx + (2 * hx * i) / cells
      const x1 = -hx + (2 * hx * (i + 1)) / cells
      const z0 = -hz + (2 * hz * j) / cells
      const z1 = -hz + (2 * hz * (j + 1)) / cells
      quad([x0, hy, z1], [x1, hy, z1], [x1, hy, z0], [x0, hy, z0], (i + j) % 2 === 1)
    }
  }
  return out
}

/**
 * A mesh from a list of boxes.
 * @param {{ halfExtents: number[], position: number[], rotation?: object }[]} boxes
 * @param {{ topCells?: number }} [options]  split every top face into topCells x topCells rectangles
 */
export function boxesToMesh(boxes, { topCells = 1 } = {}) {
  const positions = new Float32Array(boxes.flatMap((box) => boxTriangles(box, topCells)))
  return { positions, materials: new Uint8Array(positions.length / 9) }
}

/**
 * A mesh level (shared/level.js) with the geometry of a box level.
 * @param {object[]} boxes
 * @param {{ topCells?: number, spawns?: object[], ladders?: object[] }} [options]
 */
export function meshLevelFromBoxes(boxes, { topCells, spawns, ladders } = {}) {
  return createLevel({ name: 'test', mesh: boxesToMesh(boxes, { topCells }), spawns, ladders })
}
