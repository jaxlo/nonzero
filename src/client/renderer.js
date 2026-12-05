// Client-side Three.js renderer setup.
//
// Encapsulates the Three.js boilerplate: scene, camera, renderer, resize
// handling, the floor grid and the wireframe-only view (the `wireframe`
// feature, registered by registerWireframe at the bottom). The render loop
// itself (fixed-timestep accumulation and interpolation) lives in
// client/loop.js.

import * as THREE from 'three'
import { FLOOR_SIZE } from '../shared/constants.js'

/**
 * Create and configure the Three.js renderer, scene and camera.
 *
 * @param {HTMLCanvasElement} canvas
 * @returns {{ scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer }}
 */
export function createRenderer(canvas) {
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight)
  scene.add(camera)

  const renderer = new THREE.WebGLRenderer({ canvas })
  renderer.setSize(window.innerWidth, window.innerHeight)

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
  })

  return { scene, camera, renderer }
}

/**
 * The floor grid: visual only. The physics floor lives in the shared world
 * and has its top surface at y = 0, where these panes are drawn.
 *
 * @param {THREE.Scene} scene
 * @returns {THREE.Group} the floor, so it can be hidden once a baked level is drawn (client/world.js)
 */
export function createFloor(scene) {
  // Four panes of FLOOR_SIZE in a 2x2 grid cover the same 2*FLOOR_SIZE square
  // as the physics floor, whose half-extent is FLOOR_SIZE. Splitting it into
  // panes gives the wireframe a visible horizon line.
  const floorMaterial = new THREE.MeshBasicMaterial({ color: 'grey', wireframe: true })
  const floor = new THREE.Group()
  for (let x = -1; x <= 1; x += 2) {
    for (let z = -1; z <= 1; z += 2) {
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE), floorMaterial)
      pane.rotation.x = -Math.PI / 2 // PlaneGeometry faces +Z; lay it flat
      pane.position.set(x * FLOOR_SIZE / 2, 0, z * FLOOR_SIZE / 2)
      floor.add(pane)
    }
  }
  scene.add(floor)
  return floor
}

// The one material of the wireframe-only view. A single colour, so the view
// is recognisable at a glance even in a scene that is already made of lines.
const WIREFRAME_MATERIAL = new THREE.MeshBasicMaterial({ color: 0x33ff88, wireframe: true })

/**
 * Wireframe-only view: draw every object as the edges of its triangles, to
 * see how dense a mesh is and to take fragment shading out of the frame time.
 *
 * It uses Three.js's scene.overrideMaterial, which swaps the material of
 * everything at draw time. That is why it works for whatever is in the scene,
 * including objects added while it is on, and why turning it off needs no
 * bookkeeping. The price is twofold. The override replaces each object's own
 * shader, so anything a custom vertex shader does (moving vertices, posing an
 * avatar) is not shown; such an object appears as its untransformed geometry.
 * The avatars (client/avatars.js) therefore stand in their bind pose, each
 * where it is and facing its way. And a THREE.Line would disappear (the
 * scene has none at present): Three.js builds a wireframe from an object's
 * triangles, and a line has none.
 *
 * @param {THREE.Scene} scene
 * @param {boolean} on
 */
function setWireframeOnly(scene, on) {
  scene.overrideMaterial = on ? WIREFRAME_MATERIAL : null
}

/**
 * Register the `wireframe` feature: the wireframe-only view, off by default.
 *
 * @param {object} context  see "Registering features" in client/features.js
 * @param {ReturnType<import('./features.js').createFeatures>} context.features
 * @param {THREE.Scene} context.scene
 */
export function registerWireframe({ features, scene }) {
  features.boolean('wireframe', false, (on) => setWireframeOnly(scene, on))
}
