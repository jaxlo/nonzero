import * as THREE from 'three'
import { PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT } from '../shared/constants.js'

// Player character: an upright capsule sized from the same constants as the
// physics collider (shared/physics.js). Three's CapsuleGeometry takes the
// radius and the LENGTH of the straight middle section, which is twice
// Rapier's half-height, so the mesh and the collider are the same shape.
const player = new THREE.Mesh(
  new THREE.CapsuleGeometry(PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT * 2, 4, 8),
  new THREE.MeshBasicMaterial({ color: 'blue', wireframe: true })
)
player.position.set(0, 1, 0) // Raise off the ground

// Forward indicator (line pointing in facing direction)
const forwardLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0.5),
    new THREE.Vector3(0, 0, 10.5)
  ]),
  new THREE.LineBasicMaterial({ color: 'white', linewidth: 1 })
)
player.add(forwardLine)

export default player
