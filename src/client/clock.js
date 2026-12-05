// Client estimate of the server's clock, used to place remote players in time.
//
// What it is for
// --------------
// Every state message carries serverTime, the server's monotonic clock in
// seconds. Remote players are drawn at serverNow() - INTERPOLATION_DELAY, so
// the client needs a steady answer to "what server time corresponds to this
// instant?". We keep an offset such that serverNow = clientNow - offset.
//
// How the offset is estimated: a minimum filter
// ---------------------------------------------
// When a state arrives we take the sample  d = arrivalTime - serverTime.
// Every sample is  d = (clock skew between the machines) + (one-way delay of
// that packet). The skew is constant; the delay varies from packet to packet
// (jitter), and only ever upward: a packet can be late, never early. So:
//
//   - an AVERAGE of d is biased by the average delay and wobbles with every
//     late packet, which drags the remote players' render time around;
//   - the MINIMUM of d over a recent window is skew + the best-case delay: a
//     stable value that changes only when the route itself changes.
//
// We use the minimum. The resulting serverNow() is "the server time of a
// packet that would arrive right now at best speed", i.e. the newest state we
// could possibly hold. Rendering INTERPOLATION_DELAY behind that leaves room
// for the broadcast interval plus jitter, which is exactly what interpolation
// needs. (The earlier version subtracted RTT/2 to aim at the server's TRUE
// time. That is ahead of anything we have received by a one-way delay, so
// with 80 ms of latency the interpolation ran out of snapshots most of the
// time and remote players froze and jumped.)
//
// Two refinements:
//   - WINDOW: the minimum is taken over the last couple of seconds, so a route
//     that got slower is followed once the fast samples have aged out. Drift
//     between two machines' clocks over a window this short is negligible.
//   - SLEW: when the target offset changes, serverNow() glides toward it at a
//     bounded rate (a few percent time dilation) instead of jumping, so remote
//     players never visibly skip. The first few samples jump straight to the
//     target so the start is not slow.
//
// Trade-off: a faster route is followed at once (a new minimum), a slower one
// only after WINDOW seconds, then at SLEW_RATE. With 2 s and 5%, a sudden
// +100 ms of latency is fully absorbed in about 4 s; until then remote players
// may briefly run out of snapshots and pause. A shorter window reacts faster
// but makes the minimum noisier.

const WINDOW = 2            // seconds of samples the minimum is taken over
const WARMUP_SAMPLES = 5    // jump straight to the estimate while this many samples are in
const SLEW_RATE = 0.05      // max rate of offset change, seconds per second (5%)
const RTT_SMOOTHING = 0.1   // EWMA factor for the round-trip time shown in the HUD

/**
 * @param {object} [options]
 * @param {() => number} [options.now] client clock in seconds; injectable for tests
 */
export function createClock({ now = () => performance.now() / 1000 } = {}) {
  const samples = []        // { at, d } in arrival order
  let target = null         // current minimum over the window
  let offset = null         // the slewed value actually used
  let sampleCount = 0
  let lastSlewTime = null
  let rtt = 0

  function recomputeTarget(t) {
    while (samples.length > 0 && samples[0].at < t - WINDOW) samples.shift()
    let min = Infinity
    for (const s of samples) if (s.d < min) min = s.d
    target = min
  }

  return {
    /** Record a state's serverTime at the moment it arrived. */
    update(serverTime) {
      const t = now()
      samples.push({ at: t, d: t - serverTime })
      sampleCount++
      recomputeTarget(t)
      if (offset === null || sampleCount <= WARMUP_SAMPLES) {
        offset = target
        lastSlewTime = t
      }
    },

    /**
     * Estimated server time now. Also advances the slew toward the current
     * target, so call it once per frame (remote-players.update does).
     */
    serverNow() {
      if (offset === null) return 0
      const t = now()
      if (lastSlewTime !== null) {
        const maxChange = SLEW_RATE * Math.max(0, t - lastSlewTime)
        const wanted = target - offset
        offset += Math.max(-maxChange, Math.min(maxChange, wanted))
      }
      lastSlewTime = t
      return t - offset
    },

    /** Record a pong: `t` is the client timestamp the matching ping carried. */
    recordPong(t) {
      const sample = Math.max(0, now() - t)
      rtt = rtt === 0 ? sample : rtt + (sample - rtt) * RTT_SMOOTHING
    },

    isSynced() { return offset !== null },
    rtt() { return rtt },

    /** The raw offset estimate (clientNow - serverNow), for tests and diagnostics. */
    offset() { return offset },
  }
}
