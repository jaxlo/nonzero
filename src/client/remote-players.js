// Remote players: entity interpolation.
//
// Every player except the local one is drawn purely from server snapshots,
// as one more figure in client/avatars.js. Remotes have NO physics body on
// the client: the server already simulated them, and a second simulation here
// would only disagree with it. Instead each remote keeps a short buffer of
// received snapshots (stamped with the server's time) and is drawn at
//
//     renderTime = estimated server time now - INTERPOLATION_DELAY
//
// interpolating position and yaw between the two snapshots that bracket that
// moment. Rendering slightly in the past is the price for always having a
// "next" snapshot to move toward, which is what makes 10 Hz updates look like
// continuous motion. When renderTime runs past the newest snapshot (the link
// stalled), the remote holds its last position; it never extrapolates, since a
// guess that turns out wrong would have to be visibly undone.
//
// Who is a remote, and its colour and skin tone, come from the roster messages
// (welcome, playerJoined, playerLeft), not from state, so the state message
// stays small.
//
// Nothing here touches Three.js. A remote owns a `figure` (its colour and
// animation state, see client/avatars.js) and update() draws it once per
// frame at the interpolated place; a remote that has no snapshot yet, or
// that was removed, is simply not drawn. Whether the figure plays the fall
// comes from the snapshot's vertical velocity, which is exactly 0 for a
// player on the ground (shared/movement.js); running or standing the avatars
// work out from how the drawn position moves.

import { INTERPOLATION_DELAY } from '../shared/constants.js'

const SNAPSHOT_MAX = 20 // ~2 s of 10 Hz snapshots; older ones can never be rendered

/** Wrap an angle difference into (-PI, PI] so yaw interpolates the short way round. */
function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

/**
 * @param {ReturnType<import('./avatars.js').createAvatars>} avatars  what draws the players
 * @param {{ serverNow: () => number, isSynced: () => boolean }} clock  see client/clock.js
 */
export function createRemotePlayers(avatars, clock) {
  // id -> { figure, snapshots: [{ t, x, y, z, yaw, falling }], drawn: { x, y, z } | null }
  const remotes = new Map()

  function createRemote(id, color, skin) {
    const remote = { figure: avatars.createFigure(color, skin), snapshots: [], drawn: null }
    remotes.set(id, remote)
    return remote
  }

  function place(remote, x, y, z, yaw, falling) {
    avatars.draw(remote.figure, x, y, z, yaw, falling)
    remote.drawn = { x, y, z }
  }

  return {
    /** A player is present (from the welcome roster or playerJoined), with its colour and skin tone. */
    addPlayer(id, color, skin) {
      if (!remotes.has(id)) createRemote(id, color, skin)
    },

    /** A player left. It is not drawn again; there is nothing else to free. */
    removePlayer(id) {
      remotes.delete(id)
    },

    /** Remove everyone (on reconnect, when a new roster is about to arrive). */
    clear() {
      remotes.clear()
    },

    /** Ingest a state message: append a snapshot for every known remote. */
    onState(state, localPlayerId) {
      for (const [id, p] of Object.entries(state.players)) {
        if (id === localPlayerId) continue // the local player is predicted, not interpolated
        let remote = remotes.get(id)
        if (!remote) {
          // Should not happen (roster messages precede state on the same
          // ordered socket), but a neutral placeholder beats an invisible player.
          console.warn(`[client] state mentions unknown player ${id}; using a placeholder color`)
          remote = createRemote(id, '#888888')
        }
        // In the air means a vertical velocity that is not 0. Fake players
        // (client/fake-players.js) send none and are always on the ground.
        remote.snapshots.push({ t: state.serverTime, x: p.x, y: p.y, z: p.z, yaw: p.yaw, falling: Boolean(p.vy) })
        if (remote.snapshots.length > SNAPSHOT_MAX) remote.snapshots.shift()
      }
    },

    /** Interpolate every remote to the delayed render time and draw it. Call once per frame. */
    update() {
      if (!clock.isSynced()) return
      const renderTime = clock.serverNow() - INTERPOLATION_DELAY

      for (const remote of remotes.values()) {
        const snaps = remote.snapshots
        if (snaps.length === 0) continue
        const newest = snaps[snaps.length - 1]

        // Too few snapshots, or renderTime is beyond the newest one: hold the
        // newest rather than extrapolate.
        if (snaps.length < 2 || renderTime >= newest.t) {
          place(remote, newest.x, newest.y, newest.z, newest.yaw, newest.falling)
          continue
        }
        // Before the oldest (we are too far behind): hold the oldest.
        if (renderTime <= snaps[0].t) {
          const s = snaps[0]
          place(remote, s.x, s.y, s.z, s.yaw, s.falling)
          continue
        }

        // Find the pair a <= renderTime < b and interpolate between them.
        let i = snaps.length - 2
        while (i > 0 && snaps[i].t > renderTime) i--
        const a = snaps[i]
        const b = snaps[i + 1]
        const span = b.t - a.t
        const alpha = span > 0 ? (renderTime - a.t) / span : 0
        place(
          remote,
          a.x + (b.x - a.x) * alpha,
          a.y + (b.y - a.y) * alpha,
          a.z + (b.z - a.z) * alpha,
          a.yaw + wrapAngle(b.yaw - a.yaw) * alpha,
          a.falling
        )

        // Snapshots older than `a` can never be needed again.
        if (i > 0) snaps.splice(0, i)
      }
    },

    count() { return remotes.size },

    /** Where each remote was last drawn; one that has never been drawn is left out (for window.debugState). */
    drawnPositions() {
      const out = {}
      for (const [id, remote] of remotes) {
        if (remote.drawn) out[id] = { ...remote.drawn }
      }
      return out
    },
  }
}
