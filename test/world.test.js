// The drawn world without a browser (client/world.js): what is loaded and
// put into the scene, that each feature reaches the shader, and that the
// time of day follows the server's clock. The files come from a fake fetch;
// their bytes are real (a baked colormap and encoded meshes). What the GLSL
// does with all this can only be seen in a browser (scripts/shot.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { buildColormap } from '../src/bake/colormap.js'
import { createFeatures } from '../src/client/features.js'
import { registerWireframe } from '../src/client/renderer.js'
import { registerWorld } from '../src/client/world.js'
import { createAvatars } from '../src/client/avatars.js'
import { createLightUniforms, NIGHT_FADE } from '../src/client/world-material.js'
import { encodeColormap } from '../src/shared/colormap-format.js'
import { DAY_LENGTH_SECONDS } from '../src/shared/constants.js'
import { directionalLight } from '../src/shared/daytime.js'
import { encodeMesh } from '../src/shared/mesh-format.js'
import { boxMesh } from './helpers/box-mesh.js'
import { SAMPLE_PALETTE } from './helpers/sample-palette.js'

const colormap = buildColormap(SAMPLE_PALETTE)
const COLORMAP_FILE = encodeColormap(colormap)
const BOX_FILE = encodeMesh(boxMesh([-1, 0, -1], [1, 2, 1])) // 12 triangles

/**
 * Register the world against a real registry and scene, with `files` (URL to
 * bytes) as everything the server has, and wait until loading has ended.
 * `frame()` runs the frame listeners, as the loop does before drawing.
 */
async function setup(t, files, { search = '', synced = true } = {}) {
  t.mock.method(globalThis, 'fetch', async (url) => (
    files[url]
      ? new Response(files[url], { headers: { 'content-type': 'application/octet-stream' } })
      : new Response('Not found', { status: 404 })
  ))
  const errors = t.mock.method(console, 'error', () => {})
  const listeners = []
  const state = { serverNow: 0, dayStart: null }
  const context = {
    features: createFeatures(search),
    scene: new THREE.Scene(),
    camera: new THREE.PerspectiveCamera(),
    clock: { isSynced: () => synced, serverNow: () => state.serverNow },
    onFrame: (listener) => { listeners.push(listener) },
    floor: new THREE.Group(),
    dayStart: () => state.dayStart,
    levelName: 'testyard',
    // What registerWorld uses of the avatars: their light uniforms and the
    // material that takes the world's modes (client/avatars.js).
    avatars: { lighting: createLightUniforms(), litMaterial: new THREE.ShaderMaterial({ defines: { LIGHTING: 0, GRAIN: 1, FOG: 1 } }) },
  }
  const world = registerWorld(context)
  await world.loaded
  const meshes = context.scene.children.filter((child) => child.isMesh)
  return {
    ...context,
    world,
    state,
    errors: () => errors.mock.calls.map((call) => call.arguments[0]),
    frame: () => { for (const listener of listeners) listener({ frameMs: 16, simMs: 0, sceneMs: 0, renderMs: 0 }) },
    drawn: meshes.filter((mesh) => mesh.geometry.attributes.face),
    sky: meshes.find((mesh) => !mesh.geometry.attributes.face),
  }
}

const WITH_LEVEL = { '/baked/colormap.bin': COLORMAP_FILE, '/baked/scenes/testyard.mesh.bin': BOX_FILE }
const near = (a, b) => Math.abs(a - b) < 1e-6

test('the level is drawn as one mesh with a face per vertex, under a sky, and the wireframe floor is hidden', async (t) => {
  const { drawn, sky, floor, world, errors } = await setup(t, WITH_LEVEL)
  assert.deepEqual(errors(), [])
  assert.equal(drawn.length, 1)
  const { position, normal, face } = drawn[0].geometry.attributes
  assert.equal(position.count, 36)
  assert.equal(drawn[0].geometry.index, null, 'not indexed: a vertex belongs to one face')
  assert.equal(normal.count, 36)
  assert.equal(normal.normalized, true)
  assert.equal(face.itemSize, 2)
  assert.equal(face.normalized, false, 'the palette index must arrive as 0..255')
  const { edge } = drawn[0].geometry.attributes // edgeGrime is on by default
  assert.ok(edge.isFloat16BufferAttribute, 'crease distances as half floats')
  assert.equal(edge.count, 36)
  assert.equal(edge.itemSize, 3)
  assert.equal(floor.visible, false)

  assert.ok(sky, 'a sky is in the scene')
  assert.equal(sky.frustumCulled, false)
  assert.ok(sky.renderOrder > drawn[0].renderOrder, 'drawn after the world')
  assert.equal(sky.material.depthWrite, false)

  const texture = drawn[0].material.uniforms.colormap.value
  assert.ok(texture.isData3DTexture)
  assert.deepEqual([texture.image.width, texture.image.height, texture.image.depth], [256, 32, 4])
  assert.deepEqual(texture.image.data, colormap.data)
  assert.equal(texture.magFilter, THREE.NearestFilter)

  assert.deepEqual({ level: world.debugState().level, triangles: world.debugState().triangles }, { level: 'testyard', triangles: 12 })
})

test('without a level the demo assets stand on the wireframe floor', async (t) => {
  const { drawn, floor, world, errors } = await setup(t, {
    '/baked/colormap.bin': COLORMAP_FILE,
    '/baked/kiosk.mesh.bin': BOX_FILE,
    '/baked/boulder.mesh.bin': BOX_FILE,
  })
  assert.deepEqual(errors(), [])
  assert.equal(drawn.length, 2, 'the two assets that exist')
  assert.notDeepEqual(drawn[0].position.toArray(), drawn[1].position.toArray())
  assert.equal(drawn[0].material, drawn[1].material, 'one material for the whole world')
  assert.equal(floor.visible, true)
  assert.deepEqual({ level: world.debugState().level, triangles: world.debugState().triangles }, { level: null, triangles: 24 })
})

test('a page instead of a mesh (the dev server\'s answer for a missing file) counts as no level', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => (
    url === '/baked/colormap.bin'
      ? new Response(COLORMAP_FILE)
      : new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })
  ))
  const errors = t.mock.method(console, 'error', () => {})
  const scene = new THREE.Scene()
  const floor = new THREE.Group()
  const world = registerWorld({
    features: createFeatures(), scene, camera: new THREE.PerspectiveCamera(), clock: { isSynced: () => false },
    onFrame: () => {}, floor, dayStart: () => null, levelName: 'testyard', avatars: createAvatars(new THREE.Scene(), null),
  })
  await world.loaded
  assert.equal(errors.mock.callCount(), 0)
  assert.equal(world.debugState().level, null)
  assert.equal(floor.visible, true)
})

test('without the colormap nothing is drawn and the reason is logged once', async (t) => {
  const { scene, floor, errors, world } = await setup(t, { '/baked/scenes/testyard.mesh.bin': BOX_FILE })
  assert.equal(scene.children.length, 0)
  assert.deepEqual(world.debugState(), {}, 'what a screenshot script sees while nothing is drawn')
  assert.equal(floor.visible, true)
  assert.equal(errors().length, 1)
  assert.match(errors()[0], /npm run bake.*\/baked\/colormap\.bin: HTTP 404/)
})

test('each feature reaches the shader: defines for the modes, uniforms for the rest', async (t) => {
  const { features, drawn, sky, avatars } = await setup(t, WITH_LEVEL)
  const world = drawn[0].material
  assert.deepEqual(features.list().map((f) => f.name), [
    'lighting', 'worldNoise', 'worldNoiseStrength', 'worldNoiseLayers', 'edgeGrime', 'edgeGrimeWidth',
    'heightGrime', 'plantGlow', 'nightDarkness', 'grain', 'fog', 'halos', 'timeOfDay', 'dayFraction',
  ])
  assert.deepEqual(world.defines, { LIGHTING: 0, GRAIN: 1, NOISE: 1, FOG: 1, EDGE_GRIME: 1, HEIGHT_GRIME: 1, NOISE_LAYERS: 0, PLANT_GLOW: 0 })
  assert.deepEqual(sky.material.defines, { GRAIN: 1 })

  features.set('lighting', 'multiply')
  assert.equal(world.defines.LIGHTING, 1)
  features.set('lighting', 'colormap')
  assert.equal(world.defines.LIGHTING, 0)
  // The figures follow the world's lighting, grain and fog modes.
  const figures = avatars.litMaterial
  features.set('lighting', 'multiply')
  features.set('grain', false)
  features.set('fog', false)
  assert.deepEqual(figures.defines, { LIGHTING: 1, GRAIN: 0, FOG: 0 })
  features.set('lighting', 'colormap')
  features.set('fog', true)

  const versionBefore = world.version
  for (const [on, define] of [[false, 0], [true, 1]]) {
    features.set('grain', on)
    assert.deepEqual([world.defines.GRAIN, sky.material.defines.GRAIN], [define, define], `grain ${on}`)
  }
  assert.ok(world.version > versionBefore, 'a changed define asks Three.js for another program')
  assert.equal(world.uniforms.fogColor, sky.material.uniforms.fogColor, 'the horizon is the colour the world fades into')

  // Noise and fog are #defines too, so that switching them off removes
  // their cost instead of multiplying it by 0. The strength is a number.
  const strength = world.uniforms.noiseStrength
  assert.ok(strength.value > 0)
  features.set('worldNoiseStrength', 0.4)
  assert.equal(strength.value, 0.4)
  features.set('worldNoise', false)
  assert.equal(world.defines.NOISE, 0)
  features.set('worldNoise', true)
  assert.equal(world.defines.NOISE, 1)
  features.set('fog', false)
  assert.equal(world.defines.FOG, 0)
  assert.equal(world.uniforms.fogDensity, undefined, 'no fog switch left among the uniforms')
  features.set('fog', true)
  assert.equal(world.defines.FOG, 1)

  // The grime switches are #defines; the width is a number.
  for (const [feature, define] of [['edgeGrime', 'EDGE_GRIME'], ['heightGrime', 'HEIGHT_GRIME']]) {
    features.set(feature, false)
    assert.equal(world.defines[define], 0, feature)
    features.set(feature, true)
    assert.equal(world.defines[define], 1, feature)
  }
  features.set('edgeGrimeWidth', 0.008)
  assert.equal(world.uniforms.edgeGrimeWidth.value, 0.008)
  // A slider whose 0 means "not there" compiles its code out at 0.
  for (const [feature, define, uniform] of [['worldNoiseLayers', 'NOISE_LAYERS', 'worldNoiseLayers'], ['plantGlow', 'PLANT_GLOW', 'plantGlow']]) {
    features.set(feature, 0.6)
    assert.deepEqual([world.defines[define], world.uniforms[uniform].value], [1, 0.6], feature)
    features.set(feature, 0)
    assert.deepEqual([world.defines[define], world.uniforms[uniform].value], [0, 0], feature)
  }
  assert.equal(world.uniforms.plantGlow, avatars.lighting.plantGlow, 'a uniform of the shared light')
})

test('with the edge grime off nothing is spent on creases; turning it on adds them', async (t) => {
  const { features, drawn } = await setup(t, WITH_LEVEL, { search: '?set=edgeGrime:0' })
  assert.equal(drawn[0].geometry.attributes.edge, undefined)
  features.set('edgeGrime', true)
  assert.equal(drawn[0].geometry.attributes.edge.count, 36)
  assert.equal(drawn[0].material.defines.EDGE_GRIME, 1)
})

test('night darkness reaches the shader (and the figures) in proportion to how much of now is night', async (t) => {
  const { features, drawn, frame, avatars } = await setup(t, WITH_LEVEL, { search: '?set=timeOfDay:fixed,nightDarkness:0.8' })
  const { nightDim } = drawn[0].material.uniforms
  assert.equal(nightDim, avatars.lighting.nightDim, 'the figures darken with the world')
  for (const [fraction, expected] of [[0.25, 0], [0.5, 0], [0.625, 0.4], [0.75, 0.8], [0.875, 0.4], [0, 0]]) {
    features.set('dayFraction', fraction)
    frame()
    assert.ok(near(nightDim.value, expected), `at ${fraction}: ${nightDim.value}, expected ${expected}`)
  }
  // The sky and the fog fade with the world's colours (NIGHT_FADE), or the
  // distance would be brighter than the darkened foreground.
  features.set('dayFraction', 0.75)
  frame()
  const dark = drawn[0].material.uniforms.fogColor.value.toArray()
  features.set('nightDarkness', 0)
  frame()
  assert.equal(nightDim.value, 0, 'at 0 the night is today\'s')
  const plain = drawn[0].material.uniforms.fogColor.value.toArray()
  dark.forEach((value, channel) => assert.ok(near(value, plain[channel] * (1 - NIGHT_FADE * 0.8)), `fog ${dark} against ${plain}`))
})

test('a fixed day fraction sets the light, the keyframes and the sky colours of that moment', async (t) => {
  const { features, drawn, sky, frame, world, avatars } = await setup(t, WITH_LEVEL)
  const uniforms = drawn[0].material.uniforms
  /** which: 0 zenith, 1 horizon, 2 fog (bake/colormap.js). */
  const skyColour = (keyframe, which) => [0, 1, 2].map((channel) => colormap.sky[keyframe * 9 + which * 3 + channel] / 255)
  const assertColour = (uniform, expected, label) => {
    uniform.value.toArray().forEach((value, channel) => assert.ok(near(value, expected[channel]), `${label}: ${uniform.value.toArray()} is not ${expected}`))
  }

  features.set('timeOfDay', 'fixed')
  features.set('dayFraction', 0.75) // midnight: exactly the night keyframe (3), blending toward dawn (0)
  frame()
  assert.deepEqual(uniforms.keyframes.value.toArray(), [3, 0])
  assert.equal(uniforms.keyframeBlend.value, 0)
  const moon = directionalLight(0.75)
  assert.deepEqual(uniforms.lightDirection.value.toArray(), [moon.x, moon.y, moon.z])
  assert.equal(uniforms.lightIntensity.value, 1)
  assertColour(sky.material.uniforms.skyZenith, skyColour(3, 0), 'zenith')
  assertColour(sky.material.uniforms.skyHorizon, skyColour(3, 1), 'horizon')
  assertColour(uniforms.fogColor, skyColour(3, 2), 'fog')
  assert.equal(world.debugState().dayFraction, 0.75)
  // The avatars are lit by the very same uniform objects.
  for (const name of Object.keys(avatars.lighting)) assert.equal(uniforms[name], avatars.lighting[name], name)

  features.set('dayFraction', 0.375) // half way from noon (1) to dusk (2)
  frame()
  assert.deepEqual(uniforms.keyframes.value.toArray(), [1, 2])
  assert.equal(uniforms.keyframeBlend.value, 0.5)
  assertColour(uniforms.fogColor, skyColour(1, 2).map((c, i) => (c + skyColour(2, 2)[i]) / 2), 'fog between noon and dusk')

  features.set('dayFraction', 0.5) // sunset: the hand-over, no directional light
  frame()
  assert.ok(uniforms.lightIntensity.value < 1e-9)
})

test('the time of day follows the server clock once the welcome has said when the day began', async (t) => {
  const { drawn, frame, state, world, features } = await setup(t, WITH_LEVEL)
  const uniforms = drawn[0].material.uniforms
  frame()
  assert.equal(world.debugState().dayFraction, 0.25, 'noon until the server\'s day is known')

  state.dayStart = 1000
  state.serverNow = 1000 + DAY_LENGTH_SECONDS * 2.75 // midnight, two days later
  frame()
  assert.ok(near(world.debugState().dayFraction, 0.75))
  assert.deepEqual(uniforms.keyframes.value.toArray(), [3, 0])
  assert.equal(world.debugState().lightIntensity, uniforms.lightIntensity.value)

  // The override holds its own time, and going back to the server picks the clock up again.
  features.set('timeOfDay', 'fixed')
  frame()
  assert.equal(world.debugState().dayFraction, 0.25)
  features.set('timeOfDay', 'server')
  frame()
  assert.ok(near(world.debugState().dayFraction, 0.75))
})

test('the clock is not trusted before it is synchronised', async (t) => {
  const { frame, state, world } = await setup(t, WITH_LEVEL, { synced: false })
  state.dayStart = 0
  state.serverNow = DAY_LENGTH_SECONDS * 0.75
  frame()
  assert.equal(world.debugState().dayFraction, 0.25)
})

test('the URL can fix the time of day and the modes', async (t) => {
  const { features, drawn, frame, world } = await setup(t, WITH_LEVEL, { search: '?set=timeOfDay:fixed,dayFraction:0.5,grain:0,lighting:multiply,fog:0' })
  frame()
  assert.equal(world.debugState().dayFraction, 0.5)
  assert.deepEqual(drawn[0].material.defines, { LIGHTING: 1, GRAIN: 0, NOISE: 1, FOG: 0, EDGE_GRIME: 1, HEIGHT_GRIME: 1, NOISE_LAYERS: 0, PLANT_GLOW: 0 })
  assert.deepEqual(features.unknownOverrides(), [])
})

test('emissive faces of the level get halos, which follow the modes, the hour and the feature', async (t) => {
  // A box whose every face is neon.magenta, inside one cluster: one light, one halo.
  const neon = SAMPLE_PALETTE.findIndex((entry) => entry.name === 'neon.magenta')
  const box = boxMesh([0.2, 0.2, 0.2], [1.8, 1.8, 1.8])
  box.materials.fill(neon)
  const { features, scene, frame, world } = await setup(t, { ...WITH_LEVEL, '/baked/scenes/testyard.mesh.bin': encodeMesh(box) })
  const halos = scene.children.find((child) => child.geometry?.attributes.centre)
  assert.ok(halos, 'a halo mesh in the scene')
  assert.equal(halos.geometry.instanceCount, 1)
  assert.equal(world.debugState().halos, 1)
  // Its colour is the entry's own colour (the colormap's night keyframe).
  const tone = [...halos.geometry.attributes.tone.array].map((value) => Math.round(value * 255))
  assert.deepEqual(tone, SAMPLE_PALETTE[neon].rgb)

  features.set('timeOfDay', 'fixed')
  features.set('dayFraction', 0.25)
  frame()
  const noon = halos.material.uniforms.strength.value
  features.set('dayFraction', 0.75)
  frame()
  assert.ok(halos.material.uniforms.strength.value > noon, 'stronger at night')

  features.set('grain', false)
  features.set('fog', false)
  assert.deepEqual([halos.material.defines.GRAIN, halos.material.defines.FOG], [0, 0])

  assert.equal(halos.visible, true)
  features.set('halos', false)
  frame()
  assert.equal(halos.visible, false)
})

test('a level without emissive faces has no halos', async (t) => {
  const { scene, world } = await setup(t, WITH_LEVEL)
  assert.equal(scene.children.some((child) => child.geometry?.attributes.centre), false)
  assert.equal(world.debugState().halos, 0)
})

test('the wireframe view hides the sky, whose triangle is not a place in the world', async (t) => {
  const { features, scene, sky, frame } = await setup(t, WITH_LEVEL)
  registerWireframe({ features, scene })
  frame()
  assert.equal(sky.visible, true)
  features.set('wireframe', true)
  frame()
  assert.equal(sky.visible, false)
  features.set('wireframe', false)
  frame()
  assert.equal(sky.visible, true)
})
