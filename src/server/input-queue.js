// Per-player queue of inputs waiting to be applied, and the policy for what
// the server does when the queue is empty or too full.
//
// The core idea
// -------------
// The client sends one input per tick, numbered by `seq`. The server applies
// exactly ONE input per tick and tells the client which seq it applied (the
// "ack", carried in every state message). Because both sides then agree on
// which inputs produced a given state, the client can compare its own
// prediction for that seq with the server's result, and if they differ,
// rewind to the server's result and replay only the inputs after it.
//
// The previous design applied "the latest input" every tick and matched
// states to predictions by timestamp. The client never knew for how many
// ticks the server had applied each input, so almost every comparison failed
// by a little and the player was snapped around constantly (a baseline run
// measured ~65 snaps of several units in 10 s, even with zero latency).
//
// Real networks do not deliver one input per tick like clockwork
// ---------------------------------------------------------------
// EMPTY queue (the next input is late):
//   Re-apply the previous input for up to INPUT_HOLD_MAX_TICKS ticks, so the
//   player keeps moving smoothly for everyone watching. The ack does not
//   advance, so the client will later see a mismatch of about one tick of
//   motion for that seq and correct it (a few centimetres, smoothed away).
//   After the limit, treat the player as idle: they are probably frozen,
//   backgrounded or gone, and running on forever would be worse.
//
// OVERFULL queue (a burst of delayed packets, or a client clock running fast):
//   Keep only the newest INPUT_QUEUE_MAX inputs. Dropped inputs are never
//   applied; the client is corrected for them when the ack jumps past them.
//   Without a cap, a backlog would make the server lag the client by an
//   unbounded amount, and every other player would see them in the past.
//
// STARTING UP (nothing applied yet):
//   Wait until INPUT_BUFFER_TARGET inputs are queued before applying the first
//   one, and report null until then so the game leaves the body frozen. Two
//   things follow. The first applied input starts from exactly the spawn
//   state the client predicted from, so joining causes no correction. And the
//   queue begins with a cushion, so jitter smaller than the cushion never
//   empties it. After one empty tick the queue naturally keeps one more input
//   of cushion (the late input arrives, then its successor arrives before the
//   next tick), so each level of jitter is paid for with one hold, once.

import { createEmptyInput } from '../shared/input.js'
import { INPUT_QUEUE_MAX, INPUT_HOLD_MAX_TICKS, INPUT_BUFFER_TARGET } from '../shared/constants.js'

/**
 * @param {object} [options]
 * @param {number} [options.queueMax]      overrides INPUT_QUEUE_MAX (tests)
 * @param {number} [options.holdMaxTicks]  overrides INPUT_HOLD_MAX_TICKS (tests)
 */
export function createInputQueue({
  queueMax = INPUT_QUEUE_MAX,
  holdMaxTicks = INPUT_HOLD_MAX_TICKS,
  bufferTarget = INPUT_BUFFER_TARGET,
} = {}) {
  const queue = []            // validated inputs in ascending seq order
  let lastReceivedSeq = -1    // highest seq ever accepted into the queue
  let lastProcessedSeq = -1   // the ack: seq of the last input actually applied
  let held = createEmptyInput() // the last applied input, re-used on an empty tick
  let ticksWithoutInput = 0
  let flowing = false         // false until the start-up buffer has filled once
  const stats = { received: 0, rejected: 0, dropped: 0, held: 0, idle: 0, buffering: 0 }

  return {
    /**
     * Accept an input from the network. Returns false if it was rejected as a
     * duplicate or out of order (WebSocket is ordered, so this only happens
     * with a misbehaving client, or after it reconnected and restarted at 0).
     * @param {{seq:number}} input
     */
    push(input) {
      if (input.seq <= lastReceivedSeq) {
        stats.rejected++
        return false
      }
      queue.push(input)
      lastReceivedSeq = input.seq
      stats.received++
      while (queue.length > queueMax) {
        queue.shift()
        stats.dropped++
      }
      return true
    },

    /**
     * The input to apply for the tick that is about to be simulated, or null
     * while the start-up buffer is still filling (leave the body frozen).
     * Call exactly once per tick.
     */
    next() {
      if (!flowing) {
        if (queue.length < Math.min(bufferTarget, queueMax)) {
          stats.buffering++
          return null
        }
        flowing = true
      }
      if (queue.length > 0) {
        const input = queue.shift()
        // One-shot flags must not fire again if this input is later re-applied
        // as a held input: a late packet must never respawn a player twice,
        // nor make them jump again on landing.
        held = { ...input, reset: false, jump: false }
        lastProcessedSeq = input.seq
        ticksWithoutInput = 0
        return input
      }
      ticksWithoutInput++
      if (ticksWithoutInput <= holdMaxTicks) {
        stats.held++
        return held
      }
      stats.idle++
      // Idle: stop moving but keep facing the same way, so the player does not
      // visibly spin back to yaw 0 when their connection hiccups.
      return { ...createEmptyInput(held.seq), yaw: held.yaw }
    },

    /** seq of the last input applied, or -1. Sent to the client in every state. */
    get ack() { return lastProcessedSeq },

    /** How many inputs are waiting. Useful for diagnostics and tests. */
    get pending() { return queue.length },

    /** False until the first inputs have been applied. */
    get flowing() { return flowing },

    stats,
  }
}
