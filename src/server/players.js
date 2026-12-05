// Server-side player registry: one entry per connected client.
//
// Each player has an authoritative character (shared/physics.js), a
// server-assigned id, color and spawn point (the client never chooses these),
// the WebSocket to reach them, and an input queue (see input-queue.js)
// feeding the simulation.

import { createCharacter, removeCharacter } from '../shared/physics.js'
import { PLAYER_COLORS, SPAWN_HEIGHT, SPAWN_SPREAD } from '../shared/constants.js'
import { createInputQueue } from './input-queue.js'

/**
 * @typedef {object} Player
 * @property {string} id
 * @property {string} color
 * @property {{x:number,y:number,z:number}} spawn
 * @property {import('../shared/physics.js').Character} character
 * @property {{readyState:number, send:(data:string)=>void}} ws
 * @property {ReturnType<typeof createInputQueue>} inputs
 */

/**
 * @param {import('@dimforge/rapier3d-compat').World} world
 * @param {object} [options]
 * @param {(line: string) => void} [options.log]  defaults to console.log; tests pass a no-op
 * @param {() => number} [options.random]          defaults to Math.random; tests can seed it
 */
export function createPlayersRegistry(world, { log = console.log, random = Math.random } = {}) {
  const players = new Map() // id -> Player
  let nextPlayerId = 1
  const usedColors = new Set() // so two players present at once never share a color

  function pickColor() {
    const available = PLAYER_COLORS.filter((c) => !usedColors.has(c))
    const pool = available.length > 0 ? available : PLAYER_COLORS // palette exhausted: reuse
    const color = pool[Math.floor(random() * pool.length)]
    usedColors.add(color)
    return color
  }

  function randomSpawn() {
    return {
      x: (random() - 0.5) * 2 * SPAWN_SPREAD,
      y: SPAWN_HEIGHT,
      z: (random() - 0.5) * 2 * SPAWN_SPREAD,
    }
  }

  return {
    /** Register a new connection. @returns {Player} */
    add(ws) {
      const id = String(nextPlayerId++)
      const color = pickColor()
      const spawn = randomSpawn()
      // Until the player's first inputs arrive (see input-queue.js), game.js
      // does not move the character, so it waits at the spawn point in
      // exactly the state the client will start predicting from.
      const character = createCharacter(world, spawn.x, spawn.y, spawn.z)
      const player = { id, color, spawn, character, ws, inputs: createInputQueue() }
      players.set(id, player)
      log(`[server] Player ${id} connected (color ${color}), ${players.size} online`)
      return player
    },

    get(id) { return players.get(id) },

    /** Iterate every player. A fresh iterator each call, so it can be nested. */
    all() { return players.values() },

    count() { return players.size },

    remove(id) {
      const player = players.get(id)
      if (!player) return
      removeCharacter(player.character)
      usedColors.delete(player.color)
      players.delete(id)
      log(`[server] Player ${id} disconnected, ${players.size} online`)
    },
  }
}
