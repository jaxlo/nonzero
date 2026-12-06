// Debug hooks: put the game in a known state without a person at the keyboard.
//
// A headless browser (scripts/shot.mjs) has no pointer lock and no keyboard,
// so on its own it could only ever photograph a capsule standing at its spawn
// point. These hooks let the page URL say where the camera is and what the
// local player does, which makes a screenshot repeatable and lets a script or
// an LLM agent check movement, prediction and respawning in a real browser.
//
// Nothing here is active unless the URL contains `debug`:
//
//   ?debug                          expose window.debugState() (see main.js)
//   &cam=x,y,z,tx,ty,tz             fix the camera at (x,y,z) looking at (tx,ty,tz)
//   &script=w:2,wq:3,-:1,r:0.5      replace keyboard and mouse with scripted input
//
// A script is a comma-separated list of steps `<letters>:<seconds>`, played in
// order starting when the server's welcome arrives; afterwards the player
// stands still. The letters of a step are held together for its duration:
//
//   w a s d   the movement keys
//   q e       turn left / right at TURN_RATE (stands in for the mouse)
//   r         press R (respawn) once, at the start of the step
//   j         press Space (a jump) once, at the start of the step
//   1 2       press an emote key once, at the start of the step: 1 waves,
//             2 does push-ups (EMOTES in shared/protocol.js, design.md D27)
//   -         nothing: stand still
//
// The scripted input has the same interface as the real one (client/input.js)
// and feeds the same per-tick snapshots into prediction and the network, so
// everything downstream of the keyboard is exercised for real. It counts
// ticks, not wall-clock time, so a script always produces the same inputs.
//
// A malformed parameter throws. That is deliberate: the error lands in the
// screenshot report, which beats a picture of something other than what was
// asked for.

import { TICK_RATE_HZ, FIXED_DT } from '../shared/constants.js'
import { EMOTES } from '../shared/protocol.js'

// How fast q and e turn the player: a quarter turn per second, so `e:1` is
// "face right" and `wq:4` walks one full circle.
export const TURN_RATE = Math.PI / 2

const STEP_LETTERS = { w: 'forward', s: 'backward', a: 'left', d: 'right' }

/**
 * Read the debug options from a URL query string.
 *
 * @param {string} search  e.g. location.search
 * @returns {null | { camera: null | { position: number[], target: number[] }, script: null | object[] }}
 *   null when the URL does not ask for debugging
 */
export function parseDebugParams(search) {
  const params = new URLSearchParams(search)
  if (!params.has('debug')) return null
  return {
    camera: params.has('cam') ? parseCamera(params.get('cam')) : null,
    script: params.has('script') ? parseScript(params.get('script')) : null,
  }
}

function parseCamera(text) {
  const n = text.split(',').map((part) => (part.trim() === '' ? NaN : Number(part))) // Number('') is 0
  if (n.length !== 6 || !n.every(Number.isFinite)) {
    throw new Error(`cam must be six numbers "x,y,z,tx,ty,tz", got "${text}"`)
  }
  return { position: n.slice(0, 3), target: n.slice(3) }
}

function parseScript(text) {
  return text.split(',').map((part) => {
    const match = /^([wasdqerj12]+|-):(\d+(?:\.\d+)?)$/.exec(part)
    if (!match) throw new Error(`script step must look like "wq:1.5" (letters w a s d q e r j 1 2, or -), got "${part}"`)
    const [, letters, seconds] = match
    const step = {
      // At least one tick, so `r:0` still presses R.
      ticks: Math.max(1, Math.round(Number(seconds) * TICK_RATE_HZ)),
      forward: false, backward: false, left: false, right: false,
      reset: letters.includes('r'),
      jump: letters.includes('j'),
      // The emote of the last digit in the step, or null.
      emote: [...letters].reverse().map((letter) => EMOTES[Number(letter) - 1]).find(Boolean) ?? null,
      // +1 turns left: yaw grows counter-clockwise seen from above, which is
      // also what moving the mouse to the left does in client/input.js.
      turn: (letters.includes('q') ? 1 : 0) - (letters.includes('e') ? 1 : 0),
    }
    for (const letter of letters) {
      if (STEP_LETTERS[letter]) step[STEP_LETTERS[letter]] = true
    }
    return step
  })
}

/**
 * An input source that plays a parsed script instead of listening to the
 * keyboard and mouse. Same sample/getYaw/getPitch/takeEmote interface as createInput()
 * in client/input.js, plus start() and done().
 *
 * @param {ReturnType<typeof parseScript>} steps
 */
export function createScriptedInput(steps) {
  let started = false
  let index = 0       // which step is playing
  let ticksInto = 0   // ticks of that step already sampled
  let yaw = 0
  let emote = null    // pressed at the start of a step, until takeEmote() collects it

  return {
    /**
     * Begin playing. Called when the welcome message has placed the player at
     * its spawn point, so a script always starts from there; until then the
     * player stands still. `startYaw` is the spawn point's yaw, so a scripted
     * player starts facing the same way a real one does.
     */
    start(startYaw = 0) {
      started = true
      yaw = ((startYaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
    },

    /** True once every step has been played. */
    done() { return index >= steps.length },

    /** One call per fixed tick, like the real input. */
    sample(seq) {
      const snapshot = { seq, forward: false, backward: false, left: false, right: false, yaw, reset: false, jump: false }
      if (!started || index >= steps.length) return snapshot

      const step = steps[index]
      yaw += step.turn * TURN_RATE * FIXED_DT
      yaw = ((yaw % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) // keep in [0, 2*PI), as input.js does
      snapshot.forward = step.forward
      snapshot.backward = step.backward
      snapshot.left = step.left
      snapshot.right = step.right
      snapshot.yaw = yaw
      snapshot.reset = step.reset && ticksInto === 0 // one-shot, like a key press
      snapshot.jump = step.jump && ticksInto === 0
      if (step.emote && ticksInto === 0) emote = step.emote

      ticksInto++
      if (ticksInto >= step.ticks) {
        index++
        ticksInto = 0
      }
      return snapshot
    },

    getYaw() { return yaw },
    getPitch() { return 0 },
    /** The emote a step pressed (once, like a key), or null; as client/input.js. */
    takeEmote() {
      const taken = emote
      emote = null
      return taken
    },
  }
}
