import * as THREE from 'three'

// FPS counter
const fpsElement = document.getElementById('fps-counter')
let frameCount = 0
let lastTime = performance.now()
let fps = 0

// Canvas
const canvas = document.querySelector('canvas.webgl')

// Scene
const scene = new THREE.Scene()

// Object
const geometry = new THREE.BoxGeometry(1, 1, 1)
const material = new THREE.MeshBasicMaterial({ color: 'purple', wireframe: true })
const mesh = new THREE.Mesh(geometry, material)
scene.add(mesh)

// Sizes
const sizes = {
  width: window.innerWidth,
  height: window.innerHeight
}

// Camera
const camera = new THREE.PerspectiveCamera(75, sizes.width / sizes.height)
camera.position.z = 3
scene.add(camera)

// Renderer
const renderer = new THREE.WebGLRenderer({
  canvas: canvas
})
renderer.setSize(sizes.width, sizes.height)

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
  mesh.rotation.x += 0.01
  mesh.rotation.y += 0.01

  // FPS calculation
  frameCount++
  const now = performance.now()
  const delta = now - lastTime
  if (delta >= 1000) {
    fps = Math.round((frameCount * 1000) / delta)
    fpsElement.textContent = `${fps} FPS`
    frameCount = 0
    lastTime = now
  }

  renderer.render(scene, camera)
  window.requestAnimationFrame(tick)
}

tick()
