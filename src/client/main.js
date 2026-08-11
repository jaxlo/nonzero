import * as THREE from 'three'
import RAPIER from '@dimforge/rapier3d-compat'
import player from './player.js'
import { MOVEMENT_SPEED as DEFAULT_MOVEMENT_SPEED, PLAYER_COLORS } from '../shared/constants.js'

// Initialize Rapier on client
await RAPIER.init({})

// Create client-side physics world for prediction
const world = new RAPIER.World(new RAPIER.Vector3(0, -9.81, 0))

// Client-side player rigid body for prediction
let predictedBody = null

// Store config from server (server is authority)
let config = null

// Create floor collider for client
world.createCollider(RAPIER.ColliderDesc.cuboid(100, 0.1, 100))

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

// Movement speed (will be overwritten by server config)
let MOVEMENT_SPEED = DEFAULT_MOVEMENT_SPEED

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
  // Wrap to 0-2π (360 degrees)
  yaw = ((yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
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

// Multiplayer: WebSocket connection and other players
const ws = new WebSocket('ws://localhost:8080')
let myPlayerId = null
const otherPlayers = new Map() // other players: id -> { mesh, data }

// Store previous states for interpolation
const previousStates = new Map()

// Create other player mesh
function createOtherPlayer(color) {
  const geometry = new THREE.CapsuleGeometry(0.5, 1, 4, 8)
  const material = new THREE.MeshBasicMaterial({ color, wireframe: true })
  const mesh = new THREE.Mesh(geometry, material)
  scene.add(mesh)
  return mesh
}

ws.addEventListener('open', () => {
  console.log('Connected to server')
})

ws.addEventListener('message', (event) => {
  const msg = JSON.parse(event.data)

  if (msg.type === 'config') {
    // Receive config from server (server is authority)
    config = msg.config
    MOVEMENT_SPEED = config.MOVEMENT_SPEED
  }

  if (msg.type === 'assignId') {
    myPlayerId = msg.playerId
    player.material.color.set(msg.color)

    // Create client-side prediction body with gravity
    predictedBody = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
    )
    // Create capsule collider to match visual capsule
    world.createCollider(
      RAPIER.ColliderDesc.capsule(0.5, 0.5),
      predictedBody
    )
    predictedBody.setTranslation(new RAPIER.Vector3(0, 10, 0)) // Start above ground
  }

  if (msg.type === 'state') {
    // Update all player states including self
    for (const [id, data] of Object.entries(msg.players)) {
      if (id === myPlayerId) {
        // Update predicted body position from server (reconciliation)
        if (predictedBody) {
          predictedBody.setTranslation(
            new RAPIER.Vector3(data.x, data.y, data.z)
          )
          predictedBody.setLinvel(new RAPIER.Vector3(0, 0, 0), true)
        }
        // Apply rotation
        player.rotation.y = data.rotY
      } else {
        const existing = otherPlayers.get(id)
        if (!existing) {
          otherPlayers.set(id, {
            mesh: createOtherPlayer(data.color),
            data: data
          })
        } else {
          // Store previous state for interpolation
          previousStates.set(id, existing.data)
          existing.data = data
        }
      }
    }

    // Remove disconnected players
    for (const [id, pData] of otherPlayers) {
      if (!msg.players[id]) {
        scene.remove(pData.mesh)
        otherPlayers.delete(id)
        previousStates.delete(id)
      }
    }
  }
})

// Animation loop
const tick = () => {
  // Apply rotation to player (only yaw for character turning)
  player.rotation.y = yaw

  // Forward is where the player faces; right is derived from forward
  forwardVec.set(Math.sin(yaw), 0, Math.cos(yaw))
  rightVec.crossVectors(forwardVec, UP)

  // Client-side physics prediction
  if (predictedBody) {
    let moveX = 0, moveZ = 0
    if (keys.w) moveZ += 1
    if (keys.s) moveZ -= 1
    if (keys.a) moveX -= 1
    if (keys.d) moveX += 1

    // Normalize diagonal movement
    const lenSq = moveX * moveX + moveZ * moveZ
    if (lenSq > 0) {
      const len = Math.sqrt(lenSq)
      moveX /= len
      moveZ /= len
    }

    // Apply rotation to movement vector
    const sinYaw = Math.sin(yaw)
    const cosYaw = Math.cos(yaw)
    const rotatedX = moveX * cosYaw - moveZ * sinYaw
    const rotatedZ = moveX * sinYaw + moveZ * cosYaw

    // Apply impulse for dynamic body (gravity handles Y)
    predictedBody.applyImpulse(
      new RAPIER.Vector3(
        rotatedX * MOVEMENT_SPEED * 1 / 60 * 10,
        0,
        rotatedZ * MOVEMENT_SPEED * 1 / 60 * 10
      ),
      true
    )

    world.step()

    // Update player mesh from prediction
    //const predictedPos = predictedBody.translation()
    //player.position.set(predictedPos.x, predictedPos.y, predictedPos.z)
  }

  // Send input to server
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({
      type: 'input',
      forward: keys.w,
      backward: keys.s,
      left: keys.a,
      right: keys.d,
      yaw: yaw
    }))
  }

  // Update other players' positions
  for (const [id, p] of otherPlayers) {
    if (p.data) {
      p.mesh.position.x = p.data.x
      p.mesh.position.y = p.data.y
      p.mesh.position.z = p.data.z
      p.mesh.rotation.y = p.data.rotY
    }
  }

  // Third-person camera
  camera.position.copy(player.position).addScaledVector(forwardVec, -8)
  camera.position.y += 3 - Math.sin(pitch) * 4
  camera.lookAt(player.position)

  // FPS calculation
  frameCount++
  const now = performance.now()
  const delta = now - lastTime
  if (delta >= 1000) {
    fps = Math.round((frameCount * 1000) / delta)
    fpsElement.textContent = `${fps} FPS | Players: ${otherPlayers.size + 1}`
    frameCount = 0
    lastTime = now
  }

  renderer.render(scene, camera)
  window.requestAnimationFrame(tick)
}

tick()
