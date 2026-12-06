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
import { AVATAR_CAPACITY, createAvatars, loadAvatar, nearestPlayerEntry, registerAvatars } from '../src/client/avatars.js'
import { createFeatures } from '../src/client/features.js'
import { CHARACTER_SKIN, FIXED_DT, MOVEMENT_SPEED } from '../src/shared/constants.js'
import { createEmptyInput } from '../src/shared/input.js'
import { isGrounded } from '../src/shared/movement.js'
import { initRapier, createPhysicsWorld, createCharacter, getCharacterState } from '../src/shared/physics.js'
import { applyPlayerInput, settleAfterStep } from '../src/shared/rules.js'
import { KERB_X, PLATFORM_DEPTH, PLATFORM_HEIGHT, PLATFORM_Z, RAMP_X, STANDING, TEST_LEVEL } from './helpers/level.js'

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

/** Avatars in a scene of their own, with the mesh found for inspection. */
function setup(data = DATA, ladders = []) {
  const scene = new THREE.Scene()
  const avatars = createAvatars(scene, data, ladders)
  const meshes = scene.children.filter((object) => object.isInstancedMesh)
  assert.ok(meshes.length <= 1, 'one instanced mesh draws everybody')
  return { avatars, figures: meshes[0] }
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

test('every vertex carries its bone, its face normal, its palette entry and its slot: own entry, suit or skin', () => {
  const { figures } = setup()
  const { position, normal, bone, slot, entry } = figures.geometry.attributes
  assert.equal(position.count, DATA.info.triangles * 3)
  const seen = new Set()
  for (let triangle = 0; triangle < DATA.info.triangles; triangle += 3) {
    const material = DATA.mesh.materials[triangle]
    const expected = material === DATA.info.playerMaterial ? 1 : material === DATA.info.skinMaterial ? 2 : 0
    seen.add(expected)
    for (let corner = triangle * 3; corner < triangle * 3 + 3; corner++) {
      assert.equal(bone.getX(corner), DATA.bones[triangle])
      assert.equal(slot.getX(corner), expected)
      assert.ok(Math.abs(Math.hypot(normal.getX(corner), normal.getY(corner), normal.getZ(corner)) - 1) < 1e-6)
      assert.equal(entry.getX(corner), DATA.mesh.materials[triangle])
    }
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2], 'all three slots are used')
  // The soles face down: a triangle of a foot at ground level has normal -Y.
  const sole = Array.from({ length: position.count }, (_, i) => i).find((i) => position.getY(i) < 1e-4 && normal.getY(i) < -0.99)
  assert.notEqual(sole, undefined)
})

test('each drawn player is one instance: feet on the ground under the capsule, turned by its yaw, in its colour and skin', () => {
  const { avatars, figures } = setup()
  // player.red and player.blue, and the lightest and darkest skin, as the server sends them
  const red = avatars.createFigure('#e8352e', '#f6ede4')
  const blue = avatars.createFigure('#2f55e0', '#292420')
  avatars.beginFrame(FRAME)
  avatars.draw(red, 3, 1 + CHARACTER_SKIN, -2, 0, false)
  avatars.draw(blue, -5, 4, 7, Math.PI / 2, false)
  assert.equal(figures.count, 2)
  assert.deepEqual(avatars.stats(), { drawn: 2 })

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

  const entries = figures.geometry.attributes.playerEntry
  assert.equal(entries.getX(0), DATA.info.playerEntries.find((entry) => entry.color === '#e8352e').index)
  assert.equal(entries.getX(1), DATA.info.playerEntries.find((entry) => entry.color === '#2f55e0').index)
  const skins = figures.geometry.attributes.skinEntry
  assert.equal(skins.getX(0), DATA.info.skinEntries[0].index)
  assert.equal(skins.getX(1), DATA.info.skinEntries.at(-1).index)
})

test('any colour becomes the nearest player entry of the palette, which the colormap can light', () => {
  const { avatars } = setup()
  const entries = DATA.info.playerEntries
  const named = (hex) => entries.find((entry) => entry.color === hex)
  assert.equal(nearestPlayerEntry('#e8352e', entries), named('#e8352e'), 'an entry is itself')
  assert.equal(nearestPlayerEntry('#ff0000', entries), named('#e8352e'), 'pure red is player.red')
  assert.equal(nearestPlayerEntry('#888888', entries), named('#8c9096'), 'the placeholder grey is player.grey')
  assert.equal(nearestPlayerEntry('hsl(200, 80%, 60%)', entries), named('#35d4f0'), 'any other hue')

  const figure = avatars.createFigure('#888888')
  assert.equal(figure.entry, named('#8c9096').index)
  avatars.setColor(figure, '#ff0000', '#a07e56')
  assert.equal(figure.entry, named('#e8352e').index)
  assert.equal(figure.skinEntry, DATA.info.skinEntries.find((entry) => entry.color === '#a07e56').index)
})

test('a skin tone becomes the nearest skin entry; without one a figure gets the middle of the range', () => {
  const { avatars } = setup()
  const skins = DATA.info.skinEntries
  assert.equal(avatars.createFigure('#ff0000', '#000000').skinEntry, skins.at(-1).index, 'black is the darkest tone')
  assert.equal(avatars.createFigure('#ff0000', '#ffffff').skinEntry, skins[0].index, 'white is the lightest')
  assert.equal(avatars.createFigure('#ff0000').skinEntry, skins[skins.length >> 1].index)
})

test('the figures are lit by the world\'s uniforms and modes', () => {
  const { avatars, figures } = setup()
  assert.equal(avatars.litMaterial, figures.material)
  for (const name of ['colormap', 'lightDirection', 'lightIntensity', 'skyFill', 'keyframes', 'keyframeBlend', 'fogColor']) {
    assert.equal(figures.material.uniforms[name], avatars.lighting[name], name)
  }
  assert.deepEqual(figures.material.defines, { LIGHTING: 0, GRAIN: 1, FOG: 1 })
  assert.match(figures.material.vertexShader, /fogBehind\(world\.xyz\)/, 'and fade into the same sky')
  assert.equal(setup(null).avatars.litMaterial, null)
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

test('an emote plays from its first frame: the wave once, then the idle; push-ups until the player moves', () => {
  const { avatars, figures } = setup()
  const figure = avatars.createFigure('#ffffff')
  const row = () => figures.geometry.attributes.poseRow.getX(0)
  const wave = clipNamed('wave')
  walk(avatars, figure, { frames: 3 })
  avatars.startEmote(figure, 'wave')
  walk(avatars, figure, { frames: 1 })
  assert.equal(figure.clip, 'wave')
  assert.equal(row(), wave.firstFrame + Math.round((FRAME / wave.duration) * (wave.frameCount - 1)))
  // 2 s of wave is 120 frames: near the end it is on its last row, then
  // the idle (two frames, as 120 sums of 1/120 may fall just short of 1).
  walk(avatars, figure, { frames: 118 })
  assert.equal(figure.clip, 'wave')
  assert.equal(row(), wave.firstFrame + wave.frameCount - 1, 'the one-shot ends on its last row')
  walk(avatars, figure, { frames: 2 })
  assert.equal(figure.clip, 'idle')
  assert.equal(figure.emote, null)

  const pushups = clipNamed('pushups')
  avatars.startEmote(figure, 'pushups')
  walk(avatars, figure, { frames: 300 }) // 5 s: it loops
  assert.equal(figure.clip, 'pushups')
  assert.ok(row() >= pushups.firstFrame && row() < pushups.firstFrame + pushups.frameCount)
  avatars.startEmote(figure, 'no-such-emote')
  assert.equal(figure.emote, 'pushups', 'an unknown name changes nothing')
  avatars.startEmote(figure, 'wave')
  walk(avatars, figure, { frames: 1 })
  assert.equal(figure.clip, 'wave', 'another emote replaces it')

  avatars.beginFrame(FRAME)
  avatars.draw(figure, 0, 1.02, 0, 0, false, true) // a velocity, not yet a distance
  assert.equal(figure.clip, 'idle', 'moving ends it at once')
  assert.equal(figure.emote, null)
})

test('an emote joined late starts that far into its clip, and a wave already over does not start', () => {
  const { avatars } = setup()
  const figure = avatars.createFigure('#ffffff')
  walk(avatars, figure, { frames: 2 })
  const pushups = clipNamed('pushups')
  avatars.startEmote(figure, 'pushups', 2.25 * pushups.duration)
  assert.equal(figure.emote, 'pushups')
  assert.ok(Math.abs(figure.phase - 0.25) < 1e-9, `phase ${figure.phase}`)
  const other = avatars.createFigure('#ffffff')
  avatars.startEmote(other, 'wave', clipNamed('wave').duration + 1)
  assert.equal(other.emote, null)
})

test('an emote keeps the way the figure faced when it began; the camera may turn round it', () => {
  const { avatars } = setup()
  const figure = avatars.createFigure('#ffffff')
  walk(avatars, figure, { frames: 2 }) // facing yaw 0
  avatars.startEmote(figure, 'pushups')
  for (let i = 0; i < 30; i++) {
    avatars.beginFrame(FRAME)
    avatars.draw(figure, 0, 1.02, 0, Math.PI / 2, false)
  }
  assert.equal(figure.facing, 0)
  avatars.beginFrame(FRAME)
  avatars.draw(figure, 0, 1.02, 0, Math.PI / 2, false, true)
  assert.ok(figure.facing > 0, 'after the emote it turns again')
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

test('on a kerb and on a ramp the figure keeps running; it falls only off a real ledge', async () => {
  // The real character controller on the synthetic level (test/helpers/
  // level.js), drawn the way client/loop.js draws the local player: two
  // frames per 30 Hz tick, between the previous and the current position,
  // in the air while the vertical velocity is not 0. A player walking off a
  // 0.3 m kerb or down a 30 degree ramp is kept on the ground by the
  // controller (CHARACTER_SNAP_DISTANCE), so the fall clip must not show.
  await initRapier()
  const { avatars } = setup()
  /** The clip of every frame, with the z the figure was drawn at, while `keys` are held for `seconds` from (x, y, z). */
  const drive = (x, y, z, keys, seconds) => {
    const character = createCharacter(createPhysicsWorld(TEST_LEVEL), x, y, z)
    const figure = avatars.createFigure('#ffffff')
    const frames = []
    let previous = getCharacterState(character)
    for (let tick = 0; tick < Math.round(seconds / FIXED_DT); tick++) {
      applyPlayerInput(character, { ...createEmptyInput(tick), ...keys }, { x, y, z })
      character.world.step()
      settleAfterStep(character, { x, y, z })
      const current = getCharacterState(character)
      for (const alpha of [0.5, 1]) {
        const at = (axis) => previous[axis] + (current[axis] - previous[axis]) * alpha
        avatars.beginFrame(FIXED_DT / 2)
        avatars.draw(figure, at('x'), at('y'), at('z'), 0, !isGrounded(character))
        frames.push({ clip: figure.clip, z: at('z') })
      }
      previous = current
    }
    return frames
  }
  const UP_TO_SPEED = 1 // frames: the very first has no earlier position to measure a speed from

  // Onto the kerb at z = 4 and off its far end at z = 12.
  const kerb = drive(KERB_X, STANDING, 0, { forward: true }, 1.5)
  assert.ok(kerb.at(-1).z > 13, 'it crossed the kerb')
  assert.deepEqual([...new Set(kerb.slice(UP_TO_SPEED).map((frame) => frame.clip))], ['run'])

  // Up the ramp, across the platform and off its end, 4 m above the floor.
  const ledge = PLATFORM_Z + PLATFORM_DEPTH
  const ramp = drive(RAMP_X, STANDING, 0, { forward: true }, 2.6)
  for (const frame of ramp.slice(UP_TO_SPEED)) {
    if (frame.z < ledge) assert.equal(frame.clip, 'run', `at z = ${frame.z.toFixed(2)}`)
  }
  assert.equal(ramp.at(-1).clip, 'fall')
  const firstFall = ramp.find((frame) => frame.clip === 'fall')
  assert.ok(firstFall.z > ledge + 2 && firstFall.z < ledge + 4, `the fall started ${(firstFall.z - ledge).toFixed(2)} m past the ledge`)

  // Backwards down the ramp from the platform, and on across the floor.
  const down = drive(RAMP_X, PLATFORM_HEIGHT + STANDING, PLATFORM_Z + 2, { backward: true }, 2)
  assert.ok(down.at(-1).z < 0, 'it came down')
  assert.deepEqual([...new Set(down.slice(UP_TO_SPEED).map((frame) => frame.clip))], ['run'])
})

test('a moving figure faces the way it moves and turns smoothly; a standing one faces the camera', () => {
  const { avatars, figures } = setup()
  const figure = avatars.createFigure('#ffffff')
  /** The way the instance's forward (+Z of the figure) points, as a yaw. */
  const drawnYaw = () => {
    const matrix = new THREE.Matrix4()
    figures.getMatrixAt(0, matrix)
    const forward = new THREE.Vector3(0, 0, 1).transformDirection(matrix)
    return Math.atan2(forward.x, forward.z)
  }
  const step = MOVEMENT_SPEED * FRAME
  // Camera yaw 0 (+Z) throughout, as a player who strafes or backs up sends it.
  const run = (frames, dx, dz) => {
    for (let i = 0; i < frames; i++) {
      avatars.beginFrame(FRAME)
      avatars.draw(figure, (figure.x ?? 0) + dx, 1.02, (figure.z ?? 0) + dz, 0, false)
    }
  }
  run(1, 0, 0)
  assert.ok(Math.abs(drawnYaw()) < 1e-9, 'standing: the camera\'s yaw')

  run(3, step, 0) // strafing toward +X: yaw +90 degrees
  assert.ok(drawnYaw() > 0.2 && drawnYaw() < Math.PI / 2 - 0.2, `turning, not snapped: ${drawnYaw()}`)
  run(30, step, 0)
  assert.ok(Math.abs(drawnYaw() - Math.PI / 2) < 0.01, `facing the way it runs: ${drawnYaw()}`)
  assert.equal(figure.clip, 'run')

  run(60, 0, -step) // backing up: it turns round and runs toward the camera
  assert.ok(Math.abs(Math.abs(drawnYaw()) - Math.PI) < 0.01, `facing -Z: ${drawnYaw()}`)

  run(60, 0, 0) // stopped: back to the camera's yaw
  assert.ok(Math.abs(drawnYaw()) < 0.01, `facing the camera's way again: ${drawnYaw()}`)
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

test('a figure on a ladder climbs: facing the ladder, hands on the rungs, its phase the height climbed; not at the foot or on the floor at the top', () => {
  // A ladder facing +X (yaw PI/2), foot at (10, 2, 0), 3 m to a floor; and one
  // that leads nowhere.
  const ladder = { name: 'l', at: [10, 2, 0], yaw: Math.PI / 2, width: 0.8, height: 3 }
  const nowhere = { name: 'n', at: [-10, 0, 0], yaw: 0, width: 0.8, height: 3, nowhere: true }
  const { avatars, figures } = setup(DATA, [ladder, nowhere])
  const climb = clipNamed('climb')
  const cycle = 3 * climb.duration // CLIMB_SPEED times the clip: 0.6 m
  const centre = (feet, at = ladder.at) => at[1] + feet + 1 + CHARACTER_SKIN // a capsule whose feet are `feet` above the foot
  const figure = avatars.createFigure('#ffffff')
  const drawAt = (x, feet, z = 0, at = ladder.at) => {
    avatars.beginFrame(FRAME)
    avatars.draw(figure, x, centre(feet, at), z, 0, false)
  }

  drawAt(9.7, 0) // standing at the foot, 0.3 m in front of the rungs
  assert.equal(figure.clip, 'idle', 'the foot is floor')
  avatars.startEmote(figure, 'wave')
  drawAt(9.7, 0)
  assert.equal(figure.clip, 'wave')

  drawAt(9.7, 1.25, 0.1)
  assert.equal(figure.clip, 'climb', 'up the ladder')
  assert.equal(figure.emote, null, 'climbing ends an emote')
  assert.equal(figure.facing, Math.PI / 2, 'facing the ladder')
  assert.ok(Math.abs(figure.phase - (1.25 / cycle) % 1) < 1e-12)
  assert.ok(figure.row >= climb.firstFrame && figure.row < climb.firstFrame + climb.frameCount)
  // Drawn 0.42 m in front of the rungs, along the ladder only: x moves, z does not.
  const matrix = new THREE.Matrix4()
  figures.getMatrixAt(0, matrix)
  const origin = new THREE.Vector3().applyMatrix4(matrix)
  assert.ok(origin.distanceTo(new THREE.Vector3(10 - 0.42, 2 + 1.25, 0.1)) < 1e-6, origin.toArray())

  const row = figure.row
  drawAt(9.7, 1.25, 0.1)
  assert.equal(figure.row, row, 'a climber who hangs still is frozen')
  drawAt(9.7, 1.25 - cycle / 4, 0.1)
  assert.ok(Math.abs(figure.phase - ((1.25 - cycle / 4) / cycle) % 1) < 1e-12, 'going down runs it backward')

  drawAt(9.7, 3) // standing on the floor at the top, over the rungs
  assert.notEqual(figure.clip, 'climb', 'the top floor is floor')
  drawAt(8, 1) // beside the ladder, 2 m back
  assert.notEqual(figure.clip, 'climb')

  drawAt(-10, 3.1, -0.3, nowhere.at) // at the top of a ladder to nowhere: hanging, not standing
  assert.equal(figure.clip, 'climb')
})

test('without a baked avatar nobody is drawn, and nothing throws', () => {
  const { avatars, figures } = setup(null)
  assert.equal(figures, undefined)
  const figure = avatars.createFigure('#00ff00', '#604134')
  avatars.beginFrame(FRAME)
  avatars.draw(figure, 1, 1, 1, 0, true)
  assert.deepEqual(avatars.stats(), { drawn: 0 })
})

test('registerAvatars starts every frame with an empty crowd, and registers no feature', () => {
  const { avatars, figures } = setup()
  const listeners = []
  const features = createFeatures('')
  registerAvatars({ features, avatars, onFrame: (listener) => { listeners.push(listener) } })
  assert.deepEqual(features.list(), [])

  avatars.draw(avatars.createFigure('#ffffff'), 0, 1, 0, 0, false)
  assert.equal(figures.count, 1)
  for (const listener of listeners) listener({ frameMs: 16, simMs: 0, sceneMs: 0, renderMs: 0 })
  assert.equal(figures.count, 0)
})
