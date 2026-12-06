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
//
// EMOTES (design.md D27). The server relays another player's emote stamped
// with the server time at which it arrived. startEmote() keeps it until the
// remote's render time reaches that stamp and the remote stands still, and
// then starts it on the figure, so it begins in step with the interpolated
// motion: after the stop, not 200 ms before it. "Stands still" matters
// because the stamp can come before the stop: the client sends the emote
// the frame its prediction stops, while the server still has the last
// inputs of the stop in its queue (server/input-queue.js, 2 to 8 ticks).
// An emote not started within EMOTE_START_WINDOW of its stamp is dropped,
// so it cannot start at some later stop. An emote ends when the remote's
// interpolated velocity is not 0, which is when either snapshot of the
// bracketing pair has a velocity (`moving` below); no message is needed.
// Someone who joins late learns of an emote under way from the welcome
// roster (resumed below): it starts as far into its clip as the render
// time is past its stamp, so a wave long over does not play again.

import { INTERPOLATION_DELAY } from '../shared/constants.js'
import { EMOTE_START_WINDOW } from '../shared/protocol.js'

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
  // id -> { figure, snapshots: [{ t, x, y, z, yaw, falling, moving }], drawn: { x, y, z } | null,
  //        emote: { name, t, resume } | null (relayed, not started yet) }
  const remotes = new Map()

  function createRemote(id, color, skin) {
    const remote = { figure: avatars.createFigure(color, skin), snapshots: [], drawn: null, emote: null }
    remotes.set(id, remote)
    return remote
  }

  function place(remote, renderTime, x, y, z, yaw, falling, moving) {
    const pending = remote.emote
    if (pending && renderTime >= pending.t) {
      if (!moving) avatars.startEmote(remote.figure, pending.name, pending.resume ? renderTime - pending.t : 0)
      if (!moving || renderTime > pending.t + EMOTE_START_WINDOW) remote.emote = null
    }
    avatars.draw(remote.figure, x, y, z, yaw, falling, moving)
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
        // In the air means a vertical velocity that is not 0.
        remote.snapshots.push({
          t: state.serverTime, x: p.x, y: p.y, z: p.z, yaw: p.yaw,
          falling: Boolean(p.vy), moving: Boolean(p.vx || p.vy || p.vz),
        })
        if (remote.snapshots.length > SNAPSHOT_MAX) remote.snapshots.shift()
      }
    },

    /**
     * Another player started an emote at `serverTime` (the relayed emote
     * message); it starts here when the render time gets there and the
     * player stands still. `resume` is for one from the welcome roster,
     * already under way: it starts that far into its clip (see EMOTES).
     */
    startEmote(id, name, serverTime, resume = false) {
      const remote = remotes.get(id)
      if (remote) remote.emote = { name, t: serverTime, resume }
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
          place(remote, renderTime, newest.x, newest.y, newest.z, newest.yaw, newest.falling, newest.moving)
          continue
        }
        // Before the oldest (we are too far behind): hold the oldest.
        if (renderTime <= snaps[0].t) {
          const s = snaps[0]
          place(remote, renderTime, s.x, s.y, s.z, s.yaw, s.falling, s.moving)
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
          renderTime,
          a.x + (b.x - a.x) * alpha,
          a.y + (b.y - a.y) * alpha,
          a.z + (b.z - a.z) * alpha,
          a.yaw + wrapAngle(b.yaw - a.yaw) * alpha,
          a.falling,
          a.moving || b.moving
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
