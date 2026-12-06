// Walk a player over the baked level in Node, with the code the server runs.
//
//   node scripts/walk.mjs --point root-balcony-south --yaw 3.14 --script 'w:2,j:0.1,-:1'
//   node scripts/walk.mjs --at=-27.6,9,38.3 --yaw=-1.57 --script='w:3' --every 1
//
// (Write a value that starts with a minus sign as --name=value: Node's
// argument parser takes "-27.6" on its own for an option.)
//
// A screenshot shows where a player ended up, but not why, and a browser
// takes seconds per try. This script loads the level the server loads
// (server/load-level.js: `public/baked/scenes/`, or `--dir`), puts one
// character on a named point (`--point`, a scene point, whose y is the
// ground) or on any spot (`--at x,y,z`, the feet), and plays a script in the
// format of the `?debug&script=` URL parameter (client/debug.js: w a s d,
// q e to turn, j to jump, r to respawn, - to wait, each `<letters>:<seconds>`)
// tick by tick through shared/rules.js, exactly as the server does. It prints
// where the player is at the end of every step (or every `--every` ticks):
// the feet, the velocity, whether they stand, and which ladder holds them.
//
// It sees only the static level, like a player: not the ball (a server-only
// body) and not the other players (design.md D20). For a whole client and
// server use scripts/shot.mjs. docs/looking.md, "Walking in Node".
//
// walk() is exported so a scratch script can drive many runs (every railing
// from 72 directions, say) without a process each.

import path from 'node:path'
import { parseArgs } from 'node:util'
import { isMain } from './is-main.mjs'
import { parseDebugParams, TURN_RATE } from '../src/client/debug.js'
import { FIXED_DT, PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS, CHARACTER_SKIN } from '../src/shared/constants.js'
import { ladderAt } from '../src/shared/level.js'
import { isGrounded } from '../src/shared/movement.js'
import { initRapier, createPhysicsWorld, createCharacter, getCharacterState, setCharacterState, removeCharacter } from '../src/shared/physics.js'
import { applyPlayerInput, settleAfterStep } from '../src/shared/rules.js'
import { loadLevelFromDisk } from '../src/server/load-level.js'

// A standing capsule's centre above its feet (server/players.js spawns it so).
const STANDING_CENTRE = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN

/**
 * Play `script` for one player standing at `feet`, facing `yaw`.
 *
 * @param {object} world  a physics world of the level (createPhysicsWorld)
 * @param {{x:number, y:number, z:number}} feet  where the player stands; respawns go back here
 * @param {number} yaw  the way they face at the start (0 faces +Z)
 * @param {string} script  as client/debug.js reads it, e.g. 'w:2,j:0.1'
 * @param {(tick: object) => void} [onTick]  called after every tick with
 *   { tick, step, x, y, z (the feet), vx, vy, vz, grounded, ladder (its name or null), respawned }
 * @returns {object} the last tick, in the same shape
 */
export function walk(world, feet, yaw, script, onTick = () => {}) {
  const steps = parseDebugParams(`?debug&script=${encodeURIComponent(script)}`).script
  const spawn = { x: feet.x, y: feet.y + STANDING_CENTRE, z: feet.z }
  const character = createCharacter(world, spawn.x, spawn.y, spawn.z)
  setCharacterState(character, { ...spawn, vx: 0, vy: 0, vz: 0 })
  let tick = 0
  let last = null
  steps.forEach((step, index) => {
    for (let i = 0; i < step.ticks; i++) {
      yaw += step.turn * TURN_RATE * FIXED_DT
      const input = {
        seq: tick, yaw, forward: step.forward, backward: step.backward, left: step.left, right: step.right,
        reset: step.reset && i === 0, jump: step.jump && i === 0,
      }
      applyPlayerInput(character, input, spawn)
      world.step()
      const respawned = settleAfterStep(character, spawn)
      const s = getCharacterState(character)
      const ladder = ladderAt(world.ladders, s)
      last = {
        tick: ++tick, step: index, x: s.x, y: s.y - STANDING_CENTRE, z: s.z, vx: s.vx, vy: s.vy, vz: s.vz,
        grounded: isGrounded(character), ladder: ladder?.name ?? null, respawned,
      }
      onTick(last)
    }
  })
  removeCharacter(character)
  return last
}

/** Load the level as the server does and build its world. */
export async function loadWorld(directory = path.join(process.cwd(), 'public/baked/scenes')) {
  await initRapier()
  const level = await loadLevelFromDisk(directory, { log: () => {} })
  if (!level.spawns) throw new Error(`no baked level in ${directory}: run "npm run bake"`)
  return { level, world: createPhysicsWorld(level) }
}

async function main() {
  const { values } = parseArgs({
    options: {
      point: { type: 'string' }, at: { type: 'string' }, yaw: { type: 'string', default: '0' },
      script: { type: 'string' }, every: { type: 'string' }, dir: { type: 'string' },
    },
  })
  if (!values.script || (!values.point === !values.at)) {
    throw new Error('usage: node scripts/walk.mjs (--point <name> | --at=x,y,z) [--yaw=radians] --script=<steps> [--every ticks] [--dir scenes-directory]')
  }
  const { level, world } = await loadWorld(values.dir)
  const feet = values.point ? level.points[values.point] : Object.fromEntries(values.at.split(',').map(Number).map((n, i) => ['xyz'[i], n]))
  if (!feet || ![feet.x, feet.y, feet.z].every(Number.isFinite)) throw new Error(`no point "${values.point ?? values.at}" (the scene has: ${Object.keys(level.points).join(' ')})`)
  const every = values.every === undefined ? 0 : Number(values.every)
  const n = (v) => v.toFixed(2).padStart(7)
  const print = (t) => console.log(`tick ${String(t.tick).padStart(4)} step ${t.step}  feet ${n(t.x)} ${n(t.y)} ${n(t.z)}  v ${n(t.vx)} ${n(t.vy)} ${n(t.vz)}  ${t.grounded ? 'standing' : 'in the air'}${t.ladder ? `  on ${t.ladder}` : ''}${t.respawned ? '  RESPAWNED' : ''}`)
  let step = 0
  let previous = null
  walk(world, feet, Number(values.yaw), values.script, (t) => {
    if (every > 0 ? t.tick % every === 0 : previous && t.step !== step) print(every > 0 ? t : previous)
    step = t.step
    previous = t
  })
  if (previous && !(every > 0 && previous.tick % every === 0)) print(previous)
}

if (isMain(import.meta.url)) main().catch((error) => { console.error(error.message); process.exit(1) })
