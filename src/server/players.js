// Server-side player registry.
//
// One entry per connected client: an authoritative Rapier rigid body, the
// player's last received input, the server-assigned id and color, and the
// WebSocket to reach them. The server assigns ids and colors authoritatively
// (the client never chooses its own).

import { createPlayerBody } from '../shared/physics.js'
import { createEmptyInput } from '../shared/input.js'
import { PLAYER_COLORS } from '../shared/constants.js'

// Simple monotonic id generator (per server run).
let nextPlayerId = 1

// Colors currently in use, so two players never share one.
const usedColors = new Set()

function pickColor() {
  const available = PLAYER_COLORS.filter((c) => !usedColors.has(c))
  // If the palette is exhausted, cycle back through it deterministically.
  const pool = available.length > 0 ? available : PLAYER_COLORS
  const color = pool[Math.floor(Math.random() * pool.length)]
  usedColors.add(color)
  return color
}

function releaseColor(color) {
  usedColors.delete(color)
}

// Random spawn within a small radius so new players don't stack on top of
// each other.
function randomSpawn() {
  return {
    x: (Math.random() - 0.5) * 8,
    z: (Math.random() - 0.5) * 8,
  }
}

/**
 * Create the server's player registry, bound to the authoritative world.
 *
 * @param {RAPIER.World} world
 */
export function createPlayersRegistry(world) {
  const players = new Map() // id -> player

  return {
    add(ws) {
      const id = String(nextPlayerId++)
      const color = pickColor()
      const spawn = randomSpawn()
      const body = createPlayerBody(world, spawn.x, 10, spawn.z)

      const player = {
        id,
        body,
        color,
        spawn,
        ws,
        // The last received input; re-applied every tick until a new one
        // arrives (so holding W keeps moving forward between input packets).
        input: createEmptyInput(0),
      }
      players.set(id, player)

      console.log(`[server] Player ${id} connected (color ${color}) — ${players.size} player(s) online`)
      return player
    },

    get(id) {
      return players.get(id)
    },

    all() {
      return players.values()
    },

    count() {
      return players.size
    },

    remove(id) {
      const player = players.get(id)
      if (!player) return
      world.removeRigidBody(player.body)
      releaseColor(player.color)
      players.delete(id)
      console.log(`[server] Player ${id} disconnected — ${players.size} player(s) online`)
    },
  }
}
