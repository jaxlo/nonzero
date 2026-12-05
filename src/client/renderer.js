// Client-side Three.js renderer setup.
//
// Encapsulates all Three.js boilerplate: scene, camera, renderer,
// resize handling, and the FPS counter.  The render loop itself
// (fixed-timestep accumulation + interpolation) lives in client/loop.js.

import * as THREE from 'three'
import { FLOOR_SIZE } from '../shared/constants.js'

/**
 * Create and configure the Three.js renderer, scene, and camera.
 *
 * @param {HTMLCanvasElement} canvas
 * @returns {{ scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer: THREE.WebGLRenderer }}
 */
export function createRenderer(canvas) {
  const scene = new THREE.Scene()

  const sizes = {
    width: window.innerWidth,
    height: window.innerHeight,
  }

  const camera = new THREE.PerspectiveCamera(75, sizes.width / sizes.height)
  scene.add(camera)

  const renderer = new THREE.WebGLRenderer({ canvas })
  renderer.setSize(sizes.width, sizes.height)

  // Handle resize
  window.addEventListener('resize', () => {
    sizes.width = window.innerWidth
    sizes.height = window.innerHeight

    camera.aspect = sizes.width / sizes.height
    camera.updateProjectionMatrix()

    renderer.setSize(sizes.width, sizes.height)
  })

  return { scene, camera, renderer, sizes }
}

/**
 * Create the floor geometry (visual only — the physics floor is in the
 * shared physics world).
 *
 * @param {THREE.Scene} scene
 */
export function createFloor(scene) {
  // Four panes of FLOOR_SIZE in a 2x2 grid cover the same 2*FLOOR_SIZE square
  // as the physics floor, whose half-extent is FLOOR_SIZE.
  const floorSize = FLOOR_SIZE
  const floorMaterial = new THREE.MeshBasicMaterial({ color: 'grey', wireframe: true })

  // 4 panes in a 2x2 grid for better horizon visibility
  for (let x = -1; x <= 1; x += 2) {
    for (let z = -1; z <= 1; z += 2) {
      const floor = new THREE.Mesh(
        new THREE.PlaneGeometry(floorSize, floorSize),
        floorMaterial
      )
      floor.rotation.x = -Math.PI / 2
      floor.position.set(x * floorSize / 2, 0, z * floorSize / 2)
      scene.add(floor)
    }
  }
}

/**
 * Set up the FPS counter element.
 *
 * @returns {{ element: HTMLElement, frameCount: number, lastTime: number, fps: number }}
 */
export function createFpsCounter() {
  const element = document.getElementById('fps-counter')
  return {
    element,
    frameCount: 0,
    lastTime: performance.now(),
    fps: 0,
  }
}

/**
 * Update the FPS counter display.
 *
 * @param {ReturnType<createFpsCounter>} counter
 * @param {number} playerCount
 */
export function updateFpsCounter(counter, playerCount) {
  counter.frameCount++
  const now = performance.now()
  const delta = now - counter.lastTime
  if (delta >= 1000) {
    counter.fps = Math.round((counter.frameCount * 1000) / delta)
    counter.element.textContent = `${counter.fps} FPS | Players: ${playerCount}`
    counter.frameCount = 0
    counter.lastTime = now
  }
}
