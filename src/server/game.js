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
//
// Besides the players the world holds one soccer ball (server/ball.js,
// design.md D30): a dynamic body the players push and that cannot push them.
// Every state message carries it; clients only draw it.

import { initRapier, createPhysicsWorld, getCharacterState, FLAT_FLOOR } from '../shared/physics.js'
import { applyPlayerInput, settleAfterStep } from '../shared/rules.js'
import { yawFromQuaternion } from '../shared/orientation.js'
import { stateMessageEncoder } from '../shared/protocol.js'
import { BROADCAST_EVERY_TICKS, DAY_LENGTH_SECONDS } from '../shared/constants.js'
import { createPlayersRegistry } from './players.js'
import { createBall, ballSpot } from './ball.js'

const OPEN = 1 // WebSocket.readyState for an open socket

// How far into its first day a new server starts: 0.1 is early morning, two
// minutes after dawn on a 20 minute day. The sun is at full strength from
// about 0.04 on; before that it fades in from 0 at the dawn hand-over.
export const OPENING_DAY_FRACTION = 0.1

/**
 * @typedef {object} Game
 * @property {import('@dimforge/rapier3d-compat').World} world
 * @property {ReturnType<typeof createPlayersRegistry>} players
 * @property {ReturnType<typeof createBall>} ball
 * @property {() => void} tick       advance the simulation by one FIXED_DT
 * @property {() => void} broadcast  send the current state to every player now
 * @property {() => void} destroy    free the physics world (call once, at shutdown)
 * @property {number} tickCount      ticks simulated so far
 * @property {number} dayStart       server time (seconds, on the `now` clock) at which a day began
 * @property {() => number} now      the server clock, in seconds: what state.serverTime is read from
 * @property {{name:string, hash:string}} level  which level this game runs on; goes into the welcome message
 * @property {(line: string) => void} log
 */

/**
 * Create the authoritative game: a Rapier world plus the player registry.
 *
 * @param {object} [options]
 * @param {() => number} [options.now] Clock used to stamp state broadcasts, in
 *   seconds. Injectable so tests can use a virtual clock. Defaults to
 *   performance.now()/1000, which is monotonic (never jumps when the system
 *   clock is adjusted), unlike Date.now().
 * @param {(line: string) => void} [options.log] defaults to console.log
 * @param {() => number} [options.random] source for colors and spawn points;
 *   defaults to Math.random, tests inject a deterministic one
 * @param {import('../shared/physics.js').Level} [options.level] static geometry
 *   and, if it has any, the spawn points; defaults to the flat floor. Every
 *   client must build its world from the same level.
 * @returns {Promise<Game>}
 */
export async function createGame({ now = () => performance.now() / 1000, log = console.log, random = Math.random, level = FLAT_FLOOR } = {}) {
  await initRapier() // idempotent: safe even if another world was already created
  const world = createPhysicsWorld(level)
  const ball = createBall(world, ballSpot(level))
  const players = createPlayersRegistry(world, { log, random, spawns: level.spawns, onCharacter: ball.addFoot })
  let tickCount = 0
  // The day/night cycle (design.md D14) needs no simulation: the time of day
  // is a pure function of the clock and of when a day began
  // (shared/daytime.js). So the game only remembers that moment, and the
  // welcome message hands it to each client. The first day is dated back by
  // OPENING_DAY_FRACTION of a day, so a freshly started server opens in
  // morning light rather than at the dawn hand-over, where the light is 0
  // (shared/daytime.js). It is the start of the FIRST day and never changes;
  // the day fraction wraps, so clients get the same answer as from the start
  // of the current day.
  const dayStart = now() - OPENING_DAY_FRACTION * DAY_LENGTH_SECONDS

  /** Read every player's character into the plain object the state message carries. */
  function snapshotPlayers() {
    const snapshot = {}
    for (const p of players.all()) {
      snapshot[p.id] = { ...getCharacterState(p.character), yaw: yawFromQuaternion(p.character.body.rotation()) }
    }
    return snapshot
  }

  /**
   * Send the current authoritative state to every connected player.
   *
   * The player table is the same for everyone, but `ack` is per recipient
   * (the seq of THEIR last applied input), so each player gets their own
   * message. The table is serialised once and the ack spliced in
   * (stateMessageEncoder): per recipient, that is N stringifications of an
   * N-player table, which with 200 players added 41 to 45 ms to every
   * broadcast tick.
   */
  function broadcast() {
    const encode = stateMessageEncoder({ tick: tickCount, serverTime: now(), players: snapshotPlayers(), ball: ball.snapshot() })
    for (const p of players.all()) {
      // A socket that is closing still sits in the registry until its 'close'
      // event fires; skip it rather than throw.
      if (p.ws.readyState !== OPEN) continue
      p.ws.send(encode(p.inputs.ack))
    }
  }

  /**
   * Advance the simulation by exactly one fixed timestep (FIXED_DT).
   *
   * The order mirrors the client's prediction step exactly, which is what
   * makes prediction reproducible:
   *   1. take one input per player from their queue and apply it through the
   *      shared rules (a player whose queue is still buffering its first
   *      inputs is not moved at all, and waits at its spawn point),
   *   2. step the physics world once,
   *   3. apply the after-step rules (respawn anyone who fell off the world,
   *      and the ball if it did),
   *   4. every BROADCAST_EVERY_TICKS ticks, publish the result together with
   *      each player's ack.
   *
   * The order in which players are processed does not matter: a character
   * only collides with the static level, never with another character, and
   * the ball is moved only by world.step() (server/ball.js).
   */
  function tick() {
    for (const p of players.all()) {
      const input = p.inputs.next()
      if (input === null) continue // still buffering: nothing moves a kinematic character but us
      applyPlayerInput(p.character, input, p.spawn)
    }
    world.step()
    const time = now()
    for (const p of players.all()) {
      settleAfterStep(p.character, p.spawn)
      const v = p.character.velocity
      if (v.x !== 0 || v.y !== 0 || v.z !== 0) p.movedAt = time // see server/network.js, the roster
    }
    ball.settle()
    tickCount++
    if (tickCount % BROADCAST_EVERY_TICKS === 0) broadcast()
  }

  /** Release the WASM-side memory of the physics world. Call once, at shutdown. */
  function destroy() {
    // A socket's 'close' event can still arrive after this and ask for its
    // player to be removed. Empty the registry first, so that a late removal
    // finds no player and never touches the freed world.
    for (const p of [...players.all()]) players.remove(p.id)
    world.free()
  }

  return {
    world,
    players,
    ball,
    tick,
    broadcast,
    destroy,
    log,
    now,
    dayStart,
    // A level made up in a test may have neither; the words below then stand
    // in, and a client built from the same nameless level agrees with them.
    level: { name: level.name ?? 'unnamed', hash: level.hash ?? 'none' },
    get tickCount() { return tickCount },
  }
}
