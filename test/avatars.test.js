// The avatars (src/client/avatars.js): every player as an instance of one
// mesh, and the choice of animation from how a player moves.
//
// Three.js objects work in Node without a GPU, so everything up to the draw
// call is tested here against the real module and the real baked figure:
// which instances exist, where they stand, their colour and their row of the
// pose texture. What the shader then makes of it is checked with screenshots
// (CLAUDE.md, "Looking at the game").
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as THREE from 'three'
import { bakeAvatarFiles } from '../scripts/bake-avatar.mjs'
import { AVATAR_CAPACITY, createAvatars, loadAvatar, registerAvatars } from '../src/client/avatars.js'
import { createFeatures } from '../src/client/features.js'
import { CHARACTER_SKIN, MOVEMENT_SPEED } from '../src/shared/constants.js'

// The avatar exactly as the browser gets it: baked into a directory and read
// back through loadAvatar(), with fetch() answering from that directory.
const outDir = mkdtempSync(path.join(tmpdir(), 'nonzero-avatars-test-'))
after(() => rmSync(outDir, { recursive: true, force: true }))
await bakeAvatarFiles(outDir)

function fetchFromDisk(url) {
  try {
    const bytes = readFileSync(path.join(outDir, url.replace('/baked/', '')))
    return Promise.resolve({ ok: true, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) })
  } catch {
    return Promise.resolve({ ok: false, status: 404 })
  }
}
const realFetch = globalThis.fetch
globalThis.fetch = fetchFromDisk
const DATA = await loadAvatar()
globalThis.fetch = realFetch

const clipNamed = (name) => DATA.info.clips.find((clip) => clip.name === name)
const FRAME = 1 / 60

/** Avatars in a scene of their own, with the two meshes found for inspection. */
function setup(data = DATA) {
  const scene = new THREE.Scene()
  const avatars = createAvatars(scene, data)
  const meshes = scene.children.filter((object) => object.isInstancedMesh)
  return {
    avatars,
    figures: meshes.find((mesh) => mesh.material.isShaderMaterial),
    capsules: meshes.find((mesh) => !mesh.material.isShaderMaterial),
  }
}

/** Draw `figure` for `frames` frames, moving it by (dx, dz) metres each frame. */
function walk(avatars, figure, { frames, dx = 0, dz = 0, falling = false, from = [0, 0] }) {
  for (let i = 0; i < frames; i++) {
    avatars.beginFrame(FRAME)
    avatars.draw(figure, from[0] + dx * i, 1.02, from[1] + dz * i, 0, falling)
  }
}

test('the client reads what the bake wrote', () => {
  assert.equal(DATA.mesh.materials.length, DATA.info.triangles)
  assert.equal(DATA.bones.length, DATA.info.triangles)
  assert.equal(DATA.pose.length, DATA.info.pose.width * DATA.info.pose.height * 4)
  // Bone 0 (the hips) in the first frame of the idle does not turn.
  assert.deepEqual([...DATA.pose.subarray(0, 4)], [0, 0, 0, 1])
})

test('a missing avatar is reported and gives null, not an exception', async (t) => {
  const errors = t.mock.method(console, 'error', () => {})
  t.mock.method(globalThis, 'fetch', fetchFromDisk)
  assert.equal(await loadAvatar('/baked/nowhere/'), null)
  assert.match(errors.mock.calls[0].arguments[0], /avatar\.json: HTTP 404.*npm run bake/)
})

test('every vertex carries its bone, its face normal, its colour and whether the player colour replaces it', () => {
  const { figures } = setup()
  const { position, normal, bone, tint, faceColor } = figures.geometry.attributes
  assert.equal(position.count, DATA.info.triangles * 3)
  for (let triangle = 0; triangle < DATA.info.triangles; triangle += 7) {
    const isPlayer = DATA.mesh.materials[triangle] === DATA.info.playerMaterial
    const expected = new THREE.Color(DATA.info.colors[DATA.mesh.materials[triangle]])
    for (let corner = triangle * 3; corner < triangle * 3 + 3; corner++) {
      assert.equal(bone.getX(corner), DATA.bones[triangle])
      assert.equal(tint.getX(corner), isPlayer ? 1 : 0)
      assert.ok(Math.abs(Math.hypot(normal.getX(corner), normal.getY(corner), normal.getZ(corner)) - 1) < 1e-6)
      assert.ok(Math.abs(faceColor.getX(corner) - expected.r) < 1e-6)
    }
  }
  // The soles face down: a triangle of a foot at ground level has normal -Y.
  const sole = Array.from({ length: position.count }, (_, i) => i).find((i) => position.getY(i) < 1e-4 && normal.getY(i) < -0.99)
  assert.notEqual(sole, undefined)
})

test('each drawn player is one instance: feet on the ground under the capsule, turned by its yaw, in its colour', () => {
  const { avatars, figures, capsules } = setup()
  const red = avatars.createFigure('#ff0000')
  const blue = avatars.createFigure('#0000ff')
  avatars.beginFrame(FRAME)
  avatars.draw(red, 3, 1 + CHARACTER_SKIN, -2, 0, false)
  avatars.draw(blue, -5, 4, 7, Math.PI / 2, false)
  assert.equal(figures.count, 2)
  assert.equal(capsules.count, 2)
  assert.deepEqual(avatars.stats(), { figures: true, drawn: 2 })

  const matrix = new THREE.Matrix4()
  const at = (index, point) => {
    figures.getMatrixAt(index, matrix)
    return new THREE.Vector3(...point).applyMatrix4(matrix)
  }
  const close = (v, expected) => assert.ok(v.distanceTo(new THREE.Vector3(...expected)) < 1e-6, `${v.toArray()} is not ${expected}`)
  close(at(0, [0, 0, 0]), [3, 0, -2]) // a standing capsule's centre is 1 m plus the skin above the ground
  close(at(0, [0, 0, 1]), [3, 0, -1]) // yaw 0 faces +Z
  close(at(1, [0, 0, 0]), [-5, 4 - 1 - CHARACTER_SKIN, 7])
  close(at(1, [0, 0, 1]), [-4, 4 - 1 - CHARACTER_SKIN, 7]) // forward is (sin yaw, 0, cos yaw)

  const color = new THREE.Color()
  figures.getColorAt(1, color)
  assert.equal(color.getHexString(), '0000ff')
  // Both meshes read the same per-instance data.
  assert.equal(capsules.instanceMatrix, figures.instanceMatrix)
  assert.equal(capsules.instanceColor, figures.instanceColor)
})

test('a frame starts empty: a player that is not drawn again is gone', () => {
  const { avatars, figures } = setup()
  const a = avatars.createFigure('#ffffff')
  const b = avatars.createFigure('#ffffff')
  avatars.beginFrame(FRAME)
  avatars.draw(a, 0, 1, 0, 0, false)
  avatars.draw(b, 1, 1, 0, 0, false)
  avatars.beginFrame(FRAME)
  assert.equal(figures.count, 0)
  avatars.draw(b, 1, 1, 0, 0, false)
  assert.equal(figures.count, 1)
})

test('more players than instances: the surplus is not drawn', () => {
  const { avatars, figures } = setup()
  const figure = avatars.createFigure('#ffffff')
  avatars.beginFrame(FRAME)
  for (let i = 0; i < AVATAR_CAPACITY + 10; i++) avatars.draw(figure, i, 1, 0, 0, false)
  assert.equal(figures.count, AVATAR_CAPACITY)
  assert.equal(avatars.stats().drawn, AVATAR_CAPACITY)
})

test('a standing player idles, a moving one runs, and the instance gets the row of that clip', () => {
  const { avatars, figures } = setup()
  const figure = avatars.createFigure('#ffffff')
  const row = () => figures.geometry.attributes.poseRow.getX(0)
  const inClip = (clip) => row() >= clip.firstFrame && row() < clip.firstFrame + clip.frameCount

  walk(avatars, figure, { frames: 5 })
  assert.equal(figure.clip, 'idle')
  assert.ok(inClip(clipNamed('idle')), `row ${row()}`)

  walk(avatars, figure, { frames: 5, dz: MOVEMENT_SPEED * FRAME })
  assert.equal(figure.clip, 'run')
  assert.ok(inClip(clipNamed('run')), `row ${row()}`)

  walk(avatars, figure, { frames: 3, from: [0, 4 * MOVEMENT_SPEED * FRAME] })
  assert.equal(figure.clip, 'idle', 'it stopped')
})

test('the run advances with the distance covered, not with time', () => {
  const { avatars } = setup()
  const stride = MOVEMENT_SPEED * clipNamed('run').duration // metres per cycle of the clip
  for (const speed of [MOVEMENT_SPEED, MOVEMENT_SPEED / 2]) {
    const figure = avatars.createFigure('#ffffff')
    walk(avatars, figure, { frames: 2, dz: speed * FRAME }) // the first frame has no previous position
    const before = figure.phase
    walk(avatars, figure, { frames: 12, dz: speed * FRAME, from: [0, 2 * speed * FRAME] })
    const expected = (12 * speed * FRAME) / stride
    assert.ok(Math.abs(((figure.phase - before + 1) % 1) - expected) < 1e-9, `at ${speed} m/s`)
  }
})

test('a player in the air falls only after a quarter of a second, and lands at once', () => {
  const { avatars } = setup()
  const figure = avatars.createFigure('#ffffff')
  walk(avatars, figure, { frames: 12, falling: true }) // 0.2 s: a step off a kerb
  assert.equal(figure.clip, 'idle')
  walk(avatars, figure, { frames: 6, falling: true })
  assert.equal(figure.clip, 'fall')
  walk(avatars, figure, { frames: 1 })
  assert.equal(figure.clip, 'idle')
})

test('a jump across the map (a respawn) is not a run, and a frame of no time changes nothing', () => {
  const { avatars } = setup()
  const figure = avatars.createFigure('#ffffff')
  walk(avatars, figure, { frames: 2 })
  const phase = figure.phase
  walk(avatars, figure, { frames: 1, from: [30, 30] })
  assert.equal(figure.clip, 'idle')
  assert.ok(Math.abs(figure.phase - phase - FRAME / clipNamed('idle').duration) < 1e-9, 'the legs did not spin')

  const row = figure.row
  avatars.beginFrame(0)
  avatars.draw(figure, 31, 1, 30, 0, false)
  assert.equal(figure.row, row)
  assert.equal(figure.clip, 'idle')
})

test('without a baked avatar there are only capsules, and players are still drawn', () => {
  const { avatars, figures, capsules } = setup(null)
  assert.equal(figures, undefined)
  const figure = avatars.createFigure('#00ff00')
  avatars.showFigures(true)
  avatars.beginFrame(FRAME)
  avatars.draw(figure, 1, 1, 1, 0, true)
  assert.equal(capsules.count, 1)
  assert.equal(capsules.visible, true)
  assert.deepEqual(avatars.stats(), { figures: false, drawn: 1 })
})

test('avatars: the feature switches between figures and capsules, and every frame starts empty', () => {
  const { avatars, figures, capsules } = setup()
  const listeners = []
  const features = createFeatures('')
  registerAvatars({ features, avatars, onFrame: (listener) => { listeners.push(listener) } })
  assert.equal(features.get('avatars'), true)
  assert.deepEqual([figures.visible, capsules.visible], [true, false])
  features.set('avatars', false)
  assert.deepEqual([figures.visible, capsules.visible], [false, true])
  features.set('avatars', true)
  assert.deepEqual([figures.visible, capsules.visible], [true, false])

  avatars.draw(avatars.createFigure('#ffffff'), 0, 1, 0, 0, false)
  assert.equal(figures.count, 1)
  for (const listener of listeners) listener({ frameMs: 16, simMs: 0, sceneMs: 0, renderMs: 0 })
  assert.equal(figures.count, 0)
})
