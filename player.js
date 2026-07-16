import * as THREE from 'three'

// Player character (capsule oriented along Y axis)
const player = new THREE.Mesh(
  new THREE.CapsuleGeometry(0.5, 1, 4, 8),
  new THREE.MeshBasicMaterial({ color: 'blue', wireframe: true })
)
player.position.set(0, 1, 0) // Raise off the ground

// Forward indicator (yellow line pointing in facing direction)
const forwardLine = new THREE.Line(
  new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(0, 0, 0.5),
    new THREE.Vector3(0, 0, 10.5)
  ]),
  new THREE.LineBasicMaterial({ color: 'white', linewidth: 1 })
)
player.add(forwardLine)

export default player
