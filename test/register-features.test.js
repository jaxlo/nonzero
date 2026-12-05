// Tests for the register functions: the one function per module that
// registers the module's features, called from client/main.js with a shared
// context object ("Registering features" in src/client/features.js). Each
// test builds only the part of the context its module asks for, around a real
// feature registry, and checks that changing the feature does the work.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createAvatars } from '../src/client/avatars.js'
import { createFeatures } from '../src/client/features.js'
import { registerFakePlayers } from '../src/client/fake-players.js'
import { createRemotePlayers } from '../src/client/remote-players.js'
import { registerWireframe } from '../src/client/renderer.js'
import { registerResolution } from '../src/client/resolution.js'
import { registerCollisionView } from '../src/client/collision-view.js'
import { FLAT_FLOOR } from '../src/shared/physics.js'
import { meshLevelFromBoxes } from './helpers/mesh-level.js'

/** The two renderer methods dynamic resolution uses, recording every change. */
function fakeRenderer() {
  return {
    ratio: 1,
    changes: [],
    getPixelRatio() { return this.ratio },
    setPixelRatio(scale) { this.ratio = scale; this.changes.push(scale) },
  }
}

/** A context with a real registry and an onFrame that the test fires by hand. */
function contextWith(fields, search = '') {
  const listeners = []
  const context = { features: createFeatures(search), onFrame: (listener) => { listeners.push(listener) }, ...fields }
  const frame = (frameMs) => { for (const listener of listeners) listener({ frameMs, simMs: 0, sceneMs: 0, renderMs: 0 }) }
  return { context, frame }
}

test('resolution: a pinned scale is applied at the next frame, and only when it changes', () => {
  const renderer = fakeRenderer()
  const { context, frame } = contextWith({ renderer })
  registerResolution(context)
  assert.deepEqual(context.features.list().map((f) => [f.name, f.value, f.options]), [['resolution', 'auto', ['auto', '1', '0.85', '0.7', '0.6', '0.5']]])

  frame(16)
  assert.deepEqual(renderer.changes, [], 'auto starts at full resolution, which the renderer already has')

  context.features.set('resolution', '0.5')
  assert.deepEqual(renderer.changes, [], 'nothing is resized outside a frame')
  frame(16)
  frame(16)
  assert.deepEqual(renderer.changes, [0.5], 'resized once, not on every frame')
})

test('resolution: auto steps down when frames are slow, and starts over from full resolution when chosen again', () => {
  const renderer = fakeRenderer()
  const { context, frame } = contextWith({ renderer })
  registerResolution(context)
  for (let i = 0; i < 25; i++) frame(50) // a little over one second at 20 FPS
  assert.deepEqual(renderer.changes, [0.85])

  context.features.set('resolution', '0.6')
  frame(50)
  context.features.set('resolution', 'auto')
  frame(50)
  assert.deepEqual(renderer.changes, [0.85, 0.6, 1])
})

test('resolution: the URL can pin the scale', () => {
  const renderer = fakeRenderer()
  const { context, frame } = contextWith({ renderer }, '?set=resolution:0.7')
  registerResolution(context)
  frame(16)
  assert.deepEqual(renderer.changes, [0.7])
  assert.deepEqual(context.features.unknownOverrides(), [])
})

test('wireframe: the feature switches the scene\'s override material on and off', () => {
  const scene = new THREE.Scene()
  const { context } = contextWith({ scene })
  registerWireframe(context)
  assert.equal(context.features.get('wireframe'), false)
  assert.equal(scene.overrideMaterial, null)

  context.features.set('wireframe', true)
  assert.equal(scene.overrideMaterial.wireframe, true)
  context.features.set('wireframe', false)
  assert.equal(scene.overrideMaterial, null)
})

test('fakePlayers: the feature sets how many fakes the remote players hold', (t) => {
  const clock = { serverNow: () => 100, isSynced: () => true }
  const remotePlayers = createRemotePlayers(createAvatars(new THREE.Scene(), null), clock)
  const { context } = contextWith({ remotePlayers, clock })
  registerFakePlayers(context)
  t.after(() => context.features.set('fakePlayers', 0)) // stops the timer, or the test run would never end
  assert.equal(remotePlayers.count(), 0)

  // Fakes are added by a timer, ten times a second; mock it so the test does not wait.
  t.mock.timers.enable({ apis: ['setInterval'] })
  context.features.set('fakePlayers', 30)
  t.mock.timers.tick(100)
  assert.equal(remotePlayers.count(), 30)
  context.features.set('fakePlayers', 10)
  assert.equal(remotePlayers.count(), 10, 'the surplus is removed at once')
})

test('collisionMesh: the feature draws the triangles the physics world was given, and hides them again', () => {
  const level = meshLevelFromBoxes(FLAT_FLOOR.boxes)
  const scene = new THREE.Scene()
  const { context } = contextWith({ scene, level })
  registerCollisionView(context)
  assert.equal(context.features.get('collisionMesh'), false)
  assert.equal(scene.children.length, 0, 'nothing is built while it is off')

  context.features.set('collisionMesh', true)
  const [mesh] = scene.children
  assert.equal(mesh.visible, true)
  assert.equal(mesh.geometry.getAttribute('position').array, level.vertices, 'the very array, not a copy that could differ')
  assert.equal(mesh.geometry.getIndex().count, level.indices.length)

  context.features.set('collisionMesh', false)
  assert.equal(mesh.visible, false)
  context.features.set('collisionMesh', true)
  assert.equal(scene.children.length, 1, 'switched on again: the same mesh, not a second one')
})

test('collisionMesh: on the flat floor there is no mesh to draw, and switching it on is harmless', () => {
  const scene = new THREE.Scene()
  const { context } = contextWith({ scene, level: FLAT_FLOOR }, '?set=collisionMesh:1')
  registerCollisionView(context)
  assert.equal(context.features.get('collisionMesh'), true)
  assert.equal(scene.children.length, 0)
})
