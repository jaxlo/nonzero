/**
 * WebSocket server for multiplayer
 * Runs Rapier physics at 60Hz, broadcasts at 10Hz
 * Server is the authority for all game configuration
 */

import { WebSocketServer } from 'ws'
import RAPIER from '@dimforge/rapier3d-compat'
import { MOVEMENT_SPEED, SERVER_BROADCAST_HZ, PLAYER_COLORS } from '../shared/constants.js'

// Initialize Rapier
await RAPIER.init({})

// Create physics world
const world = new RAPIER.World(new RAPIER.Vector3(0, -9.81, 0))

// Store player data
const players = new Map() // playerId -> { rigidBody, input, yaw, color }

// Create floor collider
const floorCollider = world.createCollider(
  RAPIER.ColliderDesc.cuboid(100, 0.1, 100) // large floor
)

// WebSocket server on separate port
const wss = new WebSocketServer({ port: 8080 })
console.log('WebSocket server on ws://localhost:8080')

wss.on('connection', (ws) => {
  // Send config first (server is authority over game rules)
  ws.send(JSON.stringify({
    type: 'config',
    config: { MOVEMENT_SPEED, BROADCAST_HZ: SERVER_BROADCAST_HZ, PLAYER_COLORS }
  }))

  // Assign player ID and random color
  const playerId = Math.random().toString(36).slice(2, 9)
  const color = PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)]

  // Create player rigid body with capsule collider for gravity
  const rigidBody = world.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
  )

  // Create capsule collider (matches visual capsule geometry)
  world.createCollider(
    RAPIER.ColliderDesc.capsule(0.5, 0.5), // halfHeight, radius
    rigidBody
  )

  // Set initial position (player falls from above)
  rigidBody.setTranslation(new RAPIER.Vector3(0, 10, 0))

  players.set(playerId, {
    rigidBody,
    input: { forward: false, backward: false, left: false, right: false },
    yaw: 0,
    color
  })

  // Send player ID to client
  ws.send(JSON.stringify({
    type: 'assignId',
    playerId,
    color
  }))

  ws.on('message', (data) => {
    const msg = JSON.parse(data)
    if (msg.type === 'input' && players.has(playerId)) {
      players.get(playerId).input = {
        forward: msg.forward || false,
        backward: msg.backward || false,
        left: msg.left || false,
        right: msg.right || false
      }
      // Also track yaw for movement direction
      if (msg.yaw !== undefined) {
        players.get(playerId).yaw = msg.yaw
      }
    }
  })

  ws.on('close', () => {
    const player = players.get(playerId)
    if (player) {
      world.removeRigidBody(player.rigidBody)
    }
    players.delete(playerId)
  })
})

// Timing
const PHYSICS_DT = 1 / 60
const BROADCAST_DT = 1 / SERVER_BROADCAST_HZ

function gameLoop() {
  // Run physics at 60Hz
  for (const [playerId, player] of players) {
    // Calculate movement based on yaw and input
    // In Three.js: forward is +Z when yaw=0
    let moveX = 0, moveZ = 0
    if (player.input.forward) moveZ += 1
    if (player.input.backward) moveZ -= 1
    if (player.input.left) moveX -= 1
    if (player.input.right) moveX += 1

    // Normalize diagonal movement
    const lenSq = moveX * moveX + moveZ * moveZ
    if (lenSq > 0) {
      const len = Math.sqrt(lenSq)
      moveX /= len
      moveZ /= len
    }

    // Apply rotation to movement vector
    const sinYaw = Math.sin(player.yaw)
    const cosYaw = Math.cos(player.yaw)
    const rotatedX = moveX * cosYaw - moveZ * sinYaw
    const rotatedZ = moveX * sinYaw + moveZ * cosYaw

    // For dynamic bodies, apply impulse at center of mass
    player.rigidBody.applyImpulse(
      new RAPIER.Vector3(
        rotatedX * MOVEMENT_SPEED * PHYSICS_DT * 10,
        0, // No vertical impulse - gravity handles that
        rotatedZ * MOVEMENT_SPEED * PHYSICS_DT * 10
      ),
      true
    )
  }

  world.step()

  // Broadcast state at 10Hz
  const serverTime = performance.now()
  const stateUpdate = {
    type: 'state',
    serverTime,
    players: {}
  }

  for (const [playerId, player] of players) {
    const pos = player.rigidBody.translation()
    stateUpdate.players[playerId] = {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      rotY: player.yaw,
      color: player.color
    }
  }

  const msg = JSON.stringify(stateUpdate)
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg)
    }
  })

  setTimeout(gameLoop, BROADCAST_DT * 1000)
}

gameLoop()
