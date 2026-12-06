// The wire format: every message type, its builder, and validation of what
// the server accepts from clients. Both sides import this file so the format
// is defined in exactly one place.
//
// JSON for now. At 30 input messages/s of ~120 bytes plus 10 state messages/s,
// a player costs a few KB/s each way, which is not worth a binary encoding
// yet. Correctness first; compactness is a later optimisation.
//
// Client -> Server
//   input  { type:'input', seq, forward, backward, left, right, yaw, reset }
//          One per client tick. `seq` is the client's tick index and strictly
//          increases. The server applies each input exactly once and reports
//          the last one it applied in state.ack (see server/input-queue.js).
//          `reset` is true only on the tick R was pressed (shared/rules.js).
//   ping   { type:'ping', t }
//          t is the client's clock; the server echoes it so the client can
//          measure round-trip time.
//   emote  { type:'emote', emote }
//          The player started an emote (design.md D27): `emote` is one of
//          EMOTES below. Sent once, when the key is pressed; it is not part
//          of the per-tick input because it moves nothing, so prediction
//          never sees it. The server relays it (see emote below) and drops
//          an unknown id, or one that comes sooner than EMOTE_MIN_INTERVAL
//          after the player's last.
//
// Server -> Client
//   welcome       { type:'welcome', playerId, color, skin, spawn:{x,y,z,yaw},
//                   players:[{playerId,color,skin,emote}], dayStart, level:{name,hash} }
//                 Sent once, on connect. `players` lists everyone already here,
//                 so the client can create their meshes before any state arrives.
//                 A roster entry's `emote` is { emote, serverTime }, the last
//                 emote that player started, while it may still be playing
//                 (they stood still within EMOTE_START_WINDOW of it and have
//                 not moved since), or null. Without it someone who joined
//                 while another did push-ups, which loop until the player
//                 moves, saw them standing for as long as they kept at it.
//                 `color` and `skin` are '#rrggbb': the colour of the suit and
//                 hat and the skin tone of the figure (design.md D26), one of
//                 PLAYER_COLORS and one of SKIN_TONES (shared/constants.js).
//                 `spawn` is where the character starts (its centre) and
//                 `spawn.yaw` the way it faces: the client starts its input's
//                 yaw from it, so a player arrives looking where the level
//                 meant (the Sump's ring of spawns faces the Root).
//                 `dayStart` is the server time, in seconds on the same clock
//                 as state.serverTime, at which a day began. The time of day
//                 is never broadcast: every client derives it from this one
//                 number and its estimate of the server clock, so all of them
//                 see the same sky (shared/daytime.js).
//                 `level` says which static geometry the server simulates on:
//                 its name and the fingerprint of its collision mesh
//                 (shared/level.js). A client predicts by sweeping its capsule
//                 through its own copy of the level, so the copy has to be the
//                 same one; it compares and reports a difference
//                 (levelMismatch in shared/level.js) instead of being
//                 corrected on every step without anyone knowing why.
//   playerJoined  { type:'playerJoined', playerId, color, skin }
//   playerLeft    { type:'playerLeft', playerId }
//   state         { type:'state', tick, serverTime, ack,
//                   players:{ [playerId]: {x,y,z,vx,vy,vz,yaw} },
//                   ball:{x,y,z,vx,vy,vz,qx,qy,qz,qw,wx,wy,wz,air} }
//                 Sent at BROADCAST_RATE_HZ right after a tick. `ack` is
//                 specific to the recipient: the seq of the recipient's last
//                 input that was applied before this state was produced, or -1
//                 if none yet. Velocity is included because the client restores
//                 it when it rewinds to this state before replaying its inputs.
//                 `ball` is the soccer ball (design.md D30, server/ball.js):
//                 position, velocity, rotation (a quaternion), angular velocity
//                 in radians per second, and `air`, true while nothing is under
//                 it. The client extrapolates it from the newest state to its
//                 estimate of the server's "now" (client/ball.js); the angular
//                 velocity is what lets it turn the ball between states, and
//                 `air` whether to add gravity.
//   pong          { type:'pong', t }   t echoed verbatim
//   emote         { type:'emote', playerId, emote, serverTime }
//                 Someone else started an emote, at `serverTime` (the server's
//                 clock when it arrived, the clock of state.serverTime). A
//                 client starts it on that player's figure when its
//                 interpolated timeline reaches that moment, so the emote
//                 begins where the figure stood still. There is no message to
//                 end one: an emote ends by itself (the wave), or when the
//                 figure's interpolated velocity is not 0 (client/avatars.js).

export const MSG = Object.freeze({
  INPUT: 'input',
  PING: 'ping',
  WELCOME: 'welcome',
  PLAYER_JOINED: 'playerJoined',
  PLAYER_LEFT: 'playerLeft',
  STATE: 'state',
  PONG: 'pong',
  EMOTE: 'emote', // both ways, with different fields
})

/** The emotes a player can start, in the order of the keys 1, 2, ...; each is a clip of the baked avatar (assets/avatar/animations.js). */
export const EMOTES = Object.freeze(['wave', 'pushups'])

/** Seconds the server waits after relaying a player's emote before it relays another from them. */
export const EMOTE_MIN_INTERVAL = 0.25

// Seconds after its stamp that an emote may still start: the player must
// stand still by then (client/remote-players.js), and the server reports
// it to newcomers only if they did (server/network.js). Longer than the
// deepest input queue (INPUT_QUEUE_MAX = 8 ticks, 267 ms), plus the last
// few ticks of braking.
export const EMOTE_START_WINDOW = 0.5

// --- Builders (plain objects; callers JSON.stringify them) -------------------

export const buildInputMessage = ({ seq, forward, backward, left, right, yaw, reset, jump }) =>
  ({ type: MSG.INPUT, seq, forward, backward, left, right, yaw, reset: reset === true, jump: jump === true })

export const buildPingMessage = (t) => ({ type: MSG.PING, t })

export const buildEmoteMessage = (emote) => ({ type: MSG.EMOTE, emote })

export const buildEmoteRelayMessage = ({ playerId, emote, serverTime }) =>
  ({ type: MSG.EMOTE, playerId, emote, serverTime })

export const buildWelcomeMessage = ({ playerId, color, skin, spawn, players, dayStart, level }) =>
  ({ type: MSG.WELCOME, playerId, color, skin, spawn, players, dayStart, level: { name: level.name, hash: level.hash } })

export const buildPlayerJoinedMessage = ({ playerId, color, skin }) =>
  ({ type: MSG.PLAYER_JOINED, playerId, color, skin })

export const buildPlayerLeftMessage = ({ playerId }) =>
  ({ type: MSG.PLAYER_LEFT, playerId })

export const buildStateMessage = ({ tick, serverTime, ack, players, ball }) =>
  ({ type: MSG.STATE, tick, serverTime, ack, players, ball })

/**
 * The state message serialised once for every recipient: returns
 * `(ack) => string`, which gives exactly JSON.stringify(buildStateMessage(...))
 * for that ack. The player table is the bulk of the message and the same for
 * everyone; only `ack` differs, so the table is stringified once and the ack
 * spliced in. Measured with 200 bots on the Sump: stringifying the whole
 * message per recipient made every broadcast tick 41 to 45 ms longer.
 *
 * @param {{ tick: number, serverTime: number, players: object, ball: object }} shared
 * @returns {(ack: number) => string}
 */
export function stateMessageEncoder({ tick, serverTime, players, ball }) {
  const head = `${JSON.stringify({ type: MSG.STATE, tick, serverTime }).slice(0, -1)},"ack":`
  const tail = `,"players":${JSON.stringify(players)},"ball":${JSON.stringify(ball)}}`
  return (ack) => head + JSON.stringify(ack) + tail
}

export const buildPongMessage = (t) => ({ type: MSG.PONG, t })

// --- Validation of client messages -------------------------------------------

/**
 * Parse and validate one raw message from a client.
 *
 * The client is untrusted: it may be an old version, a buggy build, or
 * someone poking at the socket by hand. Rather than crash the server (which
 * would disconnect everyone) or feed garbage into the physics world (one NaN
 * position spreads to everything it touches), anything that does not match
 * the format exactly is dropped by returning null. Booleans are only true
 * when they are literally `true`, so "true" or 1 does not count.
 *
 * @param {string} raw
 * @returns {{type:'input', seq:number, forward:boolean, backward:boolean, left:boolean, right:boolean, yaw:number, reset:boolean, jump:boolean}
 *         | {type:'ping', t:number} | {type:'emote', emote:string} | null}
 */
export function parseClientMessage(raw) {
  let msg
  try {
    msg = JSON.parse(raw)
  } catch {
    return null
  }
  if (msg === null || typeof msg !== 'object') return null

  switch (msg.type) {
    case MSG.INPUT: {
      const { seq, yaw } = msg
      if (!Number.isSafeInteger(seq) || seq < 0) return null
      if (typeof yaw !== 'number' || !Number.isFinite(yaw)) return null
      return {
        type: MSG.INPUT,
        seq,
        forward: msg.forward === true,
        backward: msg.backward === true,
        left: msg.left === true,
        right: msg.right === true,
        yaw,
        reset: msg.reset === true,
        jump: msg.jump === true,
      }
    }
    case MSG.PING:
      if (typeof msg.t !== 'number' || !Number.isFinite(msg.t)) return null
      return { type: MSG.PING, t: msg.t }
    case MSG.EMOTE:
      if (!EMOTES.includes(msg.emote)) return null
      return { type: MSG.EMOTE, emote: msg.emote }
    default:
      // Unknown types are ignored on purpose: a newer client talking to an
      // older server should degrade, not disconnect.
      return null
  }
}
