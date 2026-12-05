// The authoritative game simulation, with no knowledge of timers or sockets.
//
// Why split this out? The previous server entry point created the world, the
// WebSocket server and the timer loop in one go, so the only way to exercise
// a tick was to start a real server and connect real sockets. Keeping the
// simulation behind a plain `tick()` function means:
//
//   - tests can advance the game deterministically (call tick() N times),
//   - the dev entry (src/server/index.js) and the production entry
//     (src/prod.js) share one implementation instead of two drifting copies,
//   - the timing policy (src/server/loop.js) is a separate, swappable concern.
//
// "Authoritative" means this world's result is the truth. Clients run the
// same shared code to *predict* their own movement for responsiveness, but
// whenever the two disagree, the client is corrected toward what this world
// computed. Nothing a client sends can move its body directly; it can only
// send input, which this world interprets.

import { initRapier, createPhysicsWorld } from '../shared/physics.js'
import { applyMovementInput } from '../shared/movement.js'
import { yawFromQuaternion } from '../shared/orientation.js'
import { buildStateMessage } from '../shared/protocol.js'
import { BROADCAST_EVERY_TICKS } from '../shared/constants.js'
import { createPlayersRegistry } from './players.js'

/**
 * @typedef {object} Game
 * @property {import('@dimforge/rapier3d-compat').World} world
 * @property {ReturnType<typeof createPlayersRegistry>} players
 * @property {() => void} tick       advance the simulation by one FIXED_DT
 * @property {() => void} broadcast  send the current state to every player now
 * @property {() => void} destroy    free the physics world (call once, at shutdown)
 * @property {number} tickCount      ticks simulated so far
 */

/**
 * Create the authoritative game: a Rapier world plus the player registry.
 *
 * @param {object} [options]
 * @param {() => number} [options.now] Clock used to stamp state broadcasts, in
 *   seconds. Injectable so tests can use a virtual clock. Defaults to
 *   performance.now()/1000, which is monotonic (never jumps when the system
 *   clock is adjusted), unlike Date.now().
 * @returns {Promise<Game>}
 */
export async function createGame({ now = () => performance.now() / 1000 } = {}) {
  await initRapier() // idempotent: safe even if another world was already created
  const world = createPhysicsWorld()
  const players = createPlayersRegistry(world)
  let tickCount = 0

  /** Read every player's body into the plain object the state message carries. */
  function snapshotPlayers() {
    const snapshot = {}
    for (const p of players.all()) {
      const t = p.body.translation()
      const v = p.body.linvel()
      snapshot[p.id] = {
        x: t.x, y: t.y, z: t.z,
        vx: v.x, vy: v.y, vz: v.z,
        rotY: yawFromQuaternion(p.body.rotation()),
        color: p.color,
      }
    }
    return snapshot
  }

  /** Send the current authoritative state to every connected player. */
  function broadcast() {
    const message = JSON.stringify(buildStateMessage({
      serverTime: now(),
      tick: tickCount,
      players: snapshotPlayers(),
    }))
    for (const p of players.all()) {
      // readyState 1 === OPEN. A socket that is closing still sits in the
      // registry until its 'close' event fires; skip it rather than throw.
      if (p.ws.readyState === 1) p.ws.send(message)
    }
  }

  /**
   * Advance the simulation by exactly one fixed timestep (FIXED_DT).
   *
   * The order mirrors the client's prediction step exactly, which is what
   * makes prediction reproducible:
   *   1. apply every player's current input to their body,
   *   2. step the physics world once,
   *   3. every BROADCAST_EVERY_TICKS ticks, publish the result.
   */
  function tick() {
    for (const p of players.all()) applyMovementInput(p.body, p.input)
    world.step()
    tickCount++
    if (tickCount % BROADCAST_EVERY_TICKS === 0) broadcast()
  }

  /** Release the WASM-side memory of the physics world. Call once, at shutdown. */
  function destroy() {
    world.free()
  }

  return {
    world,
    players,
    tick,
    broadcast,
    destroy,
    get tickCount() { return tickCount },
  }
}
