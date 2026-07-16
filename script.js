import * as THREE from 'three'
import player from './player.js'

// FPS counter
const fpsElement = document.getElementById('fps-counter')
let frameCount = 0
let lastTime = performance.now()
let fps = 0

// Keyboard state
const keys = { w: false, a: false, s: false, d: false }

window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() in keys) {
    keys[e.key.toLowerCase()] = true
    e.preventDefault()
  }
})

window.addEventListener('keyup', (e) => {
  if (e.key.toLowerCase() in keys) keys[e.key.toLowerCase()] = false
})

// Movement speed
const speed = 0.2

// Reusable vectors for movement math (avoid per-frame allocation)
const UP = new THREE.Vector3(0, 1, 0)
const forwardVec = new THREE.Vector3()
const rightVec = new THREE.Vector3()
const moveVec = new THREE.Vector3()

// Canvas
const canvas = document.querySelector('canvas.webgl')

// Scene
const scene = new THREE.Scene()

// Floor (grey planes) - 4 panes for better horizon visibility
const floorSize = 20 // Each pane is larger to give more visual area
const floorMaterial = new THREE.MeshBasicMaterial({ color: 'grey', wireframe: true })

// Create 4 ground panes arranged in a 2x2 grid pattern
for (let x = -1; x <= 1; x += 2) {
  for (let z = -1; z <= 1; z += 2) {
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorSize, floorSize),
      floorMaterial
    )
    floor.rotation.x = -Math.PI / 2 // Rotate to be horizontal
    floor.position.set(x * floorSize / 2, 0, z * floorSize / 2)
    scene.add(floor)
  }
}

scene.add(player)

// Sizes
const sizes = {
  width: window.innerWidth,
  height: window.innerHeight
}

// Camera
const camera = new THREE.PerspectiveCamera(75, sizes.width / sizes.height)
scene.add(camera)

// Renderer
const renderer = new THREE.WebGLRenderer({
  canvas: canvas
})
renderer.setSize(sizes.width, sizes.height)

// Mouse look
let yaw = 0
let pitch = 0
let isMouseLocked = false

// Enable pointer lock on click
renderer.domElement.addEventListener('click', () => {
  renderer.domElement.requestPointerLock()
})

document.addEventListener('pointerlockchange', () => {
  isMouseLocked = document.pointerLockElement === renderer.domElement
})

// Pointer lock exit
document.addEventListener('pointerlockerror', () => {
  console.error('Pointer lock failed')
})

// Mouse movement rotation
document.addEventListener('mousemove', (e) => {
  if (!isMouseLocked) return

  const movementX = e.movementX || e.mozMovementX || e.webkitMovementX || 0
  const movementY = e.movementY || e.mozMovementY || e.webkitMovementY || 0

  const sensitivity = 0.005 // Increased sensitivity
  yaw -= movementX * sensitivity
  yaw = ((yaw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
  pitch -= movementY * sensitivity
  pitch = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, pitch))
})

// Handle resize
window.addEventListener('resize', () => {
  // Update sizes
  sizes.width = window.innerWidth
  sizes.height = window.innerHeight

  // Update camera
  camera.aspect = sizes.width / sizes.height
  camera.updateProjectionMatrix()

  // Update renderer
  renderer.setSize(sizes.width, sizes.height)
})

// Animation loop
const tick = () => {
  // Apply rotation to player (only yaw for character turning)
  player.rotation.y = yaw

  // Forward is where the player faces; right is derived from forward so it
  // always matches what the camera (which looks along forward) shows on screen.
  forwardVec.set(Math.sin(yaw), 0, Math.cos(yaw))
  rightVec.crossVectors(forwardVec, UP)

  moveVec.set(0, 0, 0)
  if (keys.w) moveVec.add(forwardVec)
  if (keys.s) moveVec.sub(forwardVec)
  if (keys.a) moveVec.sub(rightVec)
  if (keys.d) moveVec.add(rightVec)

  // Normalize so diagonal movement isn't faster than cardinal movement
  if (moveVec.lengthSq() > 0) {
    moveVec.normalize().multiplyScalar(speed)
    player.position.add(moveVec)
  }

  // Third-person camera: behind and above player, raised/lowered with mouse pitch
  camera.position.copy(player.position).addScaledVector(forwardVec, -8)
  camera.position.y += 3 - Math.sin(pitch) * 4
  camera.lookAt(player.position)

  // FPS calculation
  frameCount++
  const now = performance.now()
  const delta = now - lastTime
  if (delta >= 1000) {
    fps = Math.round((frameCount * 1000) / delta)
    fpsElement.textContent = `${fps} FPS | Players: 1`
    frameCount = 0
    lastTime = now
  }

  renderer.render(scene, camera)
  window.requestAnimationFrame(tick)
}

tick()
