// Shared network message types and builders. Both client and server import
// these so the wire format lives in one place. JSON for now (binary is a
// later optimisation); correctness first.
//
// Wire format:
//
// Client -> Server (input):  { type:'input', playerId, tick,
//   forward, backward, left, right,   // booleans
//   yaw }                              // radians
//
// Server -> Client (state):  { type:'state', serverTime, tick,
//   players: { [id]: { x, y, z, vx, vy, vz, rotY, color } } }
// Velocity is authoritative: movement is impulse-based so linear velocity
// carries between ticks. Reconciliation must restore it at the snap tick or
// the first replayed step re-diverges.
//
// Server -> Client (welcome): { type:'welcome', playerId, color, spawnX, spawnZ }
// Server -> Client (playerLeft): { type:'playerLeft', playerId }
//
// Client -> Server (ping): { type:'ping', t }    t = client clock seconds
// Server -> Client (pong): { type:'pong', t }    echoed verbatim; RTT = now - t
//   RTT corrects the clock offset for one-way latency (see client/clock.js).

export const MSG = Object.freeze({
  INPUT: 'input',
  STATE: 'state',
  WELCOME: 'welcome',
  PLAYER_LEFT: 'playerLeft',
  PING: 'ping',
  PONG: 'pong',
})

export const buildInputMessage = ({ playerId, tick, forward, backward, left, right, yaw }) =>
  ({ type: MSG.INPUT, playerId, tick, forward, backward, left, right, yaw })

export const buildStateMessage = ({ serverTime, tick, players }) =>
  ({ type: MSG.STATE, serverTime, tick, players })

export const buildWelcomeMessage = ({ playerId, color, spawnX, spawnZ }) =>
  ({ type: MSG.WELCOME, playerId, color, spawnX, spawnZ })

export const buildPlayerLeftMessage = ({ playerId }) =>
  ({ type: MSG.PLAYER_LEFT, playerId })

export const buildPingMessage = (t) => ({ type: MSG.PING, t })

export const buildPongMessage = (t) => ({ type: MSG.PONG, t })
