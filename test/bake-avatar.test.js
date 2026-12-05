// The avatar stage of the bake (scripts/bake-avatar.mjs): the files it
// writes are the ones the client reads, in the sizes their headers promise.
// Everything goes to a temporary directory. What is IN the mesh and the
// texture is checked in avatar.test.js and rig.test.js.
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { bakeAvatarFiles } from '../scripts/bake-avatar.mjs'
import { decodeMesh } from '../src/shared/mesh-format.js'

const outDir = mkdtempSync(path.join(tmpdir(), 'nonzero-avatar-test-'))
after(() => rmSync(outDir, { recursive: true, force: true }))

test('the avatar stage writes the mesh, the bone indices, the pose texture, the description and the pictures', async () => {
  const result = await bakeAvatarFiles(outDir)
  const dir = path.join(outDir, 'avatar')
  const info = JSON.parse(readFileSync(path.join(dir, 'avatar.json'), 'utf8'))
  assert.deepEqual(readdirSync(dir).sort(), [
    'avatar.bones.bin',
    ...info.clips.map((clip) => `avatar.${clip.name}.png`),
    'avatar.json',
    'avatar.mesh.bin',
    'avatar.png',
    'avatar.pose.bin',
  ].sort())

  const mesh = decodeMesh(readFileSync(path.join(dir, 'avatar.mesh.bin')))
  assert.equal(mesh.materials.length, info.triangles)
  assert.equal(result.triangles, info.triangles)
  assert.deepEqual(result, { name: 'avatar', skipped: false, triangles: info.triangles, seconds: result.seconds, warnings: [] })

  const bones = readFileSync(path.join(dir, 'avatar.bones.bin'))
  assert.equal(bones.length, info.triangles, 'one byte per triangle')
  assert.ok(bones.every((bone) => bone < info.bones.length))

  // Four little-endian float32 per texel. Bone 0 of row 0 is the hips in the
  // first frame of the idle, which do not turn: the identity quaternion.
  const pose = readFileSync(path.join(dir, 'avatar.pose.bin'))
  assert.equal(pose.length, info.pose.width * info.pose.height * 16)
  assert.deepEqual([0, 4, 8, 12].map((at) => pose.readFloatLE(at)), [0, 0, 0, 1])

  assert.equal(info.report.closed, true)
  assert.equal(readFileSync(path.join(dir, 'avatar.png')).subarray(1, 4).toString(), 'PNG')
})

test('baking the avatar twice gives identical bytes', async () => {
  const dir = path.join(outDir, 'avatar')
  const read = () => readdirSync(dir).sort().map((file) => readFileSync(path.join(dir, file)))
  await bakeAvatarFiles(outDir)
  const first = read()
  await bakeAvatarFiles(outDir)
  assert.deepEqual(read(), first)
})
