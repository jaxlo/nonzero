// Client/server clock synchronisation.
//
// The server stamps every state with `serverTime` = seconds since the server
// started (performance.now()/1000 on the server). The client has its own
// performance.now()/1000 clock. The difference between them is a constant
// offset C = clientNow - serverTime (measured at the instant a state arrives),
// so:
//
//   estimatedServerNow = clientNow - C
//
// This offset is used for two things:
//   1. Remote-player interpolation: render at estimatedServerNow - delay so we
//      always have a bracketing pair of received snapshots.
//   2. Snap-to-server comparison: find the local prediction-history entry
//      recorded at the same instant as the server state (entry recorded at
//      clientNow = serverTime + C).
//
// The offset is smoothed with an EWMA to reduce jitter from network latency
// variation without snapping on every packet.

const SMOOTHING = 0.1 // EWMA factor for the clock offset

/**
 * @returns {{
 *   update: (serverTime: number) => void,
 *   serverNow: () => number,   // estimated current server time (seconds)
 *   offset: () => number|null, // C = clientNow - serverTime
 * }}
 */
export function createClock() {
  let offset = null

  return {
    update(serverTime) {
      const now = performance.now() / 1000
      const measured = now - serverTime
      if (offset === null) {
        offset = measured
      } else {
        offset += (measured - offset) * SMOOTHING
      }
    },

    serverNow() {
      return offset === null ? 0 : performance.now() / 1000 - offset
    },

    offset() {
      return offset
    },
  }
}
