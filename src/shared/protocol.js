// Shared network message-type constants and small helpers.
//
// Both the client and the server import these so the wire format stays in
// one place. Messages are JSON for now (optimisation to a binary format is a
// later step per the build order); correctness first.
//
// Wire format:
//
// Client -> Server (input): the player's discrete movement intent + facing.
//   {
//     type: 'input', playerId, tick,
//     forward, backward, left, right,   // booleans
//     yaw,                              // radians
//     timestamp                         // client clock (seconds)
//   }
//
// Server -> Client (state): authoritative snapshot of every player.
//   {
//     type: 'state', serverTime, tick,
//     players: { [playerId]: { x, y, z, rotY, color } }
//   }
//
// Server -> Client (welcome): sent once on connect, tells the client its
//   assigned id and color.
//   { type: 'welcome', playerId, color }
//
// Server -> Client (playerLeft): broadcast when a player disconnects so
//   clients can drop the remote mesh.
//   { type: 'playerLeft', playerId }

export const MSG = Object.freeze({
  INPUT: 'input',
  STATE: 'state',
  WELCOME: 'welcome',
  PLAYER_LEFT: 'playerLeft',
})

/**
 * Build a client->server input message.
 * @param {{playerId:string, tick:number, forward:boolean, backward:boolean, left:boolean, right:boolean, yaw:number, timestamp:number}} p
 */
export function buildInputMessage({ playerId, tick, forward, backward, left, right, yaw, timestamp }) {
  return { type: MSG.INPUT, playerId, tick, forward, backward, left, right, yaw, timestamp }
}

/**
 * Build a server->client state message.
 * @param {{serverTime:number, tick:number, players: Record<string, {x:number,y:number,z:number,rotY:number,color:string}>}} p
 */
export function buildStateMessage({ serverTime, tick, players }) {
  return { type: MSG.STATE, serverTime, tick, players }
}

/** Build a server->client welcome message. */
export function buildWelcomeMessage({ playerId, color }) {
  return { type: MSG.WELCOME, playerId, color }
}

/** Build a server->client playerLeft message. */
export function buildPlayerLeftMessage({ playerId }) {
  return { type: MSG.PLAYER_LEFT, playerId }
}
