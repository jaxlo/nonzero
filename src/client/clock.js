// Client estimate of the server's clock, used to place remote players in time.
//
// Every state message carries serverTime (the server's monotonic clock in
// seconds). The client needs "what is the server's time right now?" so it can
// render remotes at serverNow - INTERPOLATION_DELAY. We keep an offset such
// that serverNow = clientNow - offset.
//
// A naive offset (clientNow - serverTime at arrival) includes the one-way
// network delay, so it is corrected by half the measured round-trip time
// (ping/pong), assuming symmetric latency. Both are smoothed with an
// exponential moving average so a single late packet does not jolt the
// estimate.

const SMOOTHING = 0.1

export function createClock() {
  let offset = null // serverTime = clientNow - offset
  let rtt = 0       // smoothed round-trip time (seconds)

  return {
    /** Record a state's serverTime at the moment it arrived. */
    update(serverTime) {
      const now = performance.now() / 1000
      const measured = (now - serverTime) - rtt / 2
      offset = offset === null ? measured : offset + (measured - offset) * SMOOTHING
    },

    /** Record a pong: `t` is the client timestamp the matching ping carried. */
    recordPong(t) {
      const sample = Math.max(0, performance.now() / 1000 - t)
      rtt = rtt === 0 ? sample : rtt + (sample - rtt) * SMOOTHING
    },

    isSynced() { return offset !== null },
    serverNow() { return offset === null ? 0 : performance.now() / 1000 - offset },
    rtt() { return rtt },
  }
}
