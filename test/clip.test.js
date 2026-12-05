// Cutting a mesh down to a box (src/bake/clip.js), and the script that draws
// what is left (scripts/look.mjs).
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { clipMesh } from '../src/bake/clip.js'
import { meshBounds } from '../src/bake/asset.js'
import { encodeMesh } from '../src/shared/mesh-format.js'
import { look, parseArgs } from '../scripts/look.mjs'
import { boxMesh, joinMeshes } from './helpers/box-mesh.js'
import { signedVolume } from './helpers/mesh-topology.js'

const temporary = []
after(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true })
})

const area = ({ positions: p }) => {
  let total = 0
  for (let i = 0; i < p.length; i += 9) {
    const u = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]]
    const v = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]]
    total += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
  }
  return total
}

test('a box cut in half keeps the half inside, with its materials, its winding and an open cut', () => {
  const cube = boxMesh([-1, 0, -1], [1, 2, 1])
  const half = clipMesh(cube, { min: [0, -Infinity, -Infinity], max: [Infinity, Infinity, Infinity] })
  assert.deepEqual(meshBounds(half), { min: [0, 0, -1], max: [1, 2, 1] })
  // Five faces of a 1 x 2 x 2 box, the cut one missing: the +X face (4 m2),
  // top and bottom (2 each), front and back (2 each).
  assert.ok(Math.abs(area(half) - 12) < 1e-5, `area ${area(half)}`)
  assert.ok(signedVolume(half) > 0, 'still wound outward')
  assert.ok(new Set(half.materials).size === 5, 'every face but the cut one keeps its material')
})

test('what lies inside is kept as it is, what lies outside is dropped, and a large triangle is cut to the box', () => {
  const two = joinMeshes(boxMesh([0, 0, 0], [1, 1, 1]), boxMesh([10, 0, 0], [11, 1, 1]))
  const kept = clipMesh(two, { min: [-1, -1, -1], max: [2, 2, 2] })
  assert.deepEqual([...kept.positions], [...boxMesh([0, 0, 0], [1, 1, 1]).positions])
  // A floor 100 m across, cut to a 4 m square.
  const floor = boxMesh([-50, -1, -50], [50, 0, 50])
  const corner = clipMesh(floor, { min: [0, -0.5, 0], max: [4, Infinity, 4] })
  assert.deepEqual(meshBounds(corner), { min: [0, 0, 0], max: [4, 0, 4] }, "the sides of the floor are 50 m away")
  assert.ok(Math.abs(area(corner) - 16) < 1e-5, 'only the top face is in the box')
})

test('look: the command line', () => {
  assert.deepEqual(parseArgs(['--scene', 'sump', '--box', '-6,10,8,42', '--y', '-5,8', '--collision', '--out', 'a.png', '--size', '800x600']), {
    scene: 'sump', box: [-6, 10, 8, 42], y: [-5, 8], collision: true, out: 'a.png', width: 800, height: 600, params: {}, seed: undefined,
  })
  assert.deepEqual(parseArgs(['--asset', 'kit/shell', '--params', '{"floors":3}', '--seed', '4', '--out', 'b.png']).params, { floors: 3 })
  assert.throws(() => parseArgs(['--scene', 'sump', '--out', 'a.png']), /--scene needs --box/)
  assert.throws(() => parseArgs(['--scene', 'sump', '--box', '1,2,3', '--out', 'a.png']), /--box must be 4 numbers/)
  assert.throws(() => parseArgs(['--asset', 'x']), /--out is required/)
  assert.throws(() => parseArgs(['--asset', 'x', '--scene', 'y', '--out', 'a']), /exactly one of --scene and --asset/)
})

test('look: draws the part of a baked scene in the box, and an asset with params', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'nonzero-look-test-'))
  temporary.push(root)
  mkdirSync(path.join(root, 'public', 'baked', 'scenes'), { recursive: true })
  writeFileSync(path.join(root, 'public', 'baked', 'scenes', 'yard.mesh.bin'), encodeMesh(boxMesh([-20, -1, -20], [20, 0, 20])))
  const out = path.join(root, 'yard.png')
  assert.match(await look(parseArgs(['--scene', 'yard', '--box', '0,0,5,5', '--out', out]), { root }), /^\d+ of 12 triangles of yard in the box/)
  assert.ok(readFileSync(out).subarray(1, 4).toString() === 'PNG')
  await assert.rejects(look(parseArgs(['--scene', 'nowhere', '--box', '0,0,1,1', '--out', out]), { root }), /no baked scene at public\/baked\/scenes\/nowhere\.mesh\.bin: run npm run bake first/)

  // The repository's own assets: the kerb, raised.
  const kerb = path.join(root, 'kerb.png')
  assert.match(await look(parseArgs(['--asset', 'kerb', '--params', '{"height":0.6}', '--out', kerb])), /^kerb: 12 triangles, 12 to collide with; bounds \{"min":\[-4,-0\.5,-2\.5\],"max":\[4,0\.6,2\.5\]\}/)
})
