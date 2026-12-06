// Server-side player registry: one entry per connected client.
//
// Each player has an authoritative character (shared/physics.js), a
// server-assigned id, color, skin tone and spawn point (the client never
// chooses these),
// the WebSocket to reach them, and an input queue (see input-queue.js)
// feeding the simulation.
//
// Where a player spawns: at one of the level's spawn points, picked at
// random among those with nobody within SPAWN_CLEARANCE (all of them when
// every one is taken), standing on the ground. Players pass through each
// other, so a shared point harms the game in nothing, but two suited
// figures in one place draw as one with the parts of both outfits mixed
// and flickering (seen with 12 players on the Sump's 12 points). A level without spawn
// points (the flat floor, and the box levels of the tests) keeps the old
// rule: a random place near the origin, a little above the floor.
//
// Colours are unique among the players present while there are enough
// (PLAYER_COLORS has sixteen); a skin tone is drawn at random from
// SKIN_TONES, independently, so two players may share one, as people do
// (design.md D26). The tone is drawn after the spawn point, so seeded tests
// that only care about where players spawn keep their order of draws.
//
// A player's `spawn` is the position of its character (the centre of the
// capsule), which is what the reset and fall rules put it back to
// (shared/rules.js) and what the welcome message carries.

import { createCharacter, removeCharacter } from '../shared/physics.js'
import { spawnToCharacterPosition } from '../shared/level.js'
import { PLAYER_COLORS, SKIN_TONES, SPAWN_HEIGHT, SPAWN_SPREAD } from '../shared/constants.js'
import { createInputQueue } from './input-queue.js'

// How near another player's centre a spawn point counts as taken, in metres:
// a capsule's width (2 x PLAYER_CAPSULE_RADIUS), so figures that would
// overlap are kept apart and the Sump's points, 4 m apart, never interfere.
const SPAWN_CLEARANCE = 1

/**
 * @typedef {object} Player
 * @property {string} id
 * @property {string} color  '#rrggbb', one of PLAYER_COLORS
 * @property {string} skin   '#rrggbb', one of SKIN_TONES
 * @property {{x:number,y:number,z:number}} spawn
 * @property {import('../shared/physics.js').Character} character
 * @property {{readyState:number, send:(data:string)=>void}} ws
 * @property {ReturnType<typeof createInputQueue>} inputs
 */

/**
 * @param {import('@dimforge/rapier3d-compat').World} world
 * @param {object} [options]
 * @param {(line: string) => void} [options.log]  defaults to console.log; tests pass a no-op
 * @param {() => number} [options.random]          defaults to Math.random; tests can seed it.
 *   Per player it is drawn for the colour, then the spawn point, then the skin tone.
 * @param {{x:number, y:number, z:number}[]} [options.spawns]  the level's spawn points (y is the ground); none by default
 * @param {(body: import('@dimforge/rapier3d-compat').RigidBody) => void} [options.onCharacter]  called with each
 *   new character's body; game.js gives it the ball's foot (server/ball.js)
 */
export function createPlayersRegistry(world, { log = console.log, random = Math.random, spawns = [], onCharacter = () => {} } = {}) {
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

  function pickSpawn() {
    if (spawns.length > 0) {
      const all = spawns.map(spawnToCharacterPosition)
      const taken = (s) => [...players.values()].some(({ character }) => {
        const p = character.body.translation()
        return Math.hypot(p.x - s.x, p.y - s.y, p.z - s.z) < SPAWN_CLEARANCE
      })
      const free = all.filter((s) => !taken(s))
      const pool = free.length > 0 ? free : all
      return pool[Math.floor(random() * pool.length)]
    }
    return {
      x: (random() - 0.5) * 2 * SPAWN_SPREAD,
      y: SPAWN_HEIGHT,
      z: (random() - 0.5) * 2 * SPAWN_SPREAD,
      yaw: 0,
    }
  }

  return {
    /** Register a new connection. @returns {Player} */
    add(ws) {
      const id = String(nextPlayerId++)
      const color = pickColor()
      const spawn = pickSpawn()
      const skin = SKIN_TONES[Math.floor(random() * SKIN_TONES.length)]
      // Until the player's first inputs arrive (see input-queue.js), game.js
      // does not move the character, so it waits at the spawn point in
      // exactly the state the client will start predicting from.
      const character = createCharacter(world, spawn.x, spawn.y, spawn.z)
      onCharacter(character.body)
      // emote and movedAt are for the welcome roster (server/network.js): the
      // player's last relayed emote, and the server time of the last tick
      // that left them moving.
      const player = { id, color, skin, spawn, character, ws, inputs: createInputQueue(), emote: null, movedAt: -Infinity }
      players.set(id, player)
      log(`[server] Player ${id} connected (color ${color}, skin ${skin}), ${players.size} online`)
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
