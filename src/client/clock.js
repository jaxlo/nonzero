// Client/server clock synchronisation.
//
// The server stamps every state with serverTime (performance.now()/1000).
// We want the offset C such that serverTime = clientNow - C, so
// estimatedServerNow = clientNow - C.
//
// Naively C = clientNow - serverTime, but that includes one-way download
// latency (L_down): the server stamped the message L_down before we received
// it. Using that for reconciliation matches the state to a prediction made
// L_down later, causing spurious snaps. We also measure RTT via ping/pong
// probes and correct: skew = (clientNow - serverTime) - RTT/2 (assuming
// symmetric latency). Both offset and RTT are EWMA-smoothed.

const SMOOTHING = 0.1

export function createClock() {
  let offset = null // latency-corrected skew: serverTime = clientNow - offset
  let rtt = 0       // smoothed round-trip time (seconds)

  return {
    // Record a state's serverTime; updates the offset.
    update(serverTime) {
      const now = performance.now() / 1000
      const measured = (now - serverTime) - rtt / 2
      offset = offset === null ? measured : offset + (measured - offset) * SMOOTHING
    },

    // Record a pong reply: t is the client timestamp the ping was stamped with.
    recordPong(t) {
      const sample = Math.max(0, performance.now() / 1000 - t)
      rtt = rtt === 0 ? sample : rtt + (sample - rtt) * SMOOTHING
    },

    serverNow() { return offset === null ? 0 : performance.now() / 1000 - offset },
    offset() { return offset },
    rtt() { return rtt },
  }
}
