// Remote players: rendering and entity interpolation.
//
// Every player except the local one is drawn as a wireframe capsule driven
// purely by server snapshots. Remotes have NO physics body on the client: the
// server already simulated them, and a second simulation here would only
// disagree with it. Instead each remote keeps a short buffer of received
// snapshots (stamped with the server's time) and is drawn at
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
// Who is a remote, and what color they are, comes from the roster messages
// (welcome, playerJoined, playerLeft), not from state, so the state message
// stays small.

import * as THREE from 'three'
import { INTERPOLATION_DELAY, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT } from '../shared/constants.js'
import { orientationFromYawPitch } from '../shared/orientation.js'

// Geometry is shared by all remotes (dispose only materials, never these).
// Same constants as the physics collider; CapsuleGeometry's second argument
// is the length of the straight section, i.e. twice Rapier's half-height.
const CAPSULE_GEOMETRY = new THREE.CapsuleGeometry(PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT * 2, 4, 8)
const FORWARD_LINE_GEOMETRY = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 0, PLAYER_CAPSULE_RADIUS),
  new THREE.Vector3(0, 0, PLAYER_CAPSULE_RADIUS + 10),
])

const SNAPSHOT_MAX = 20 // ~2 s of 10 Hz snapshots; older ones can never be rendered

/** Wrap an angle difference into (-PI, PI] so yaw interpolates the short way round. */
function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

/**
 * @param {THREE.Scene} scene
 * @param {{ serverNow: () => number, isSynced: () => boolean }} clock  see client/clock.js
 */
export function createRemotePlayers(scene, clock) {
  // id -> { group, material, lineMaterial, snapshots: [{ t, x, y, z, yaw }] }
  const remotes = new Map()

  function createRemote(id, color) {
    const material = new THREE.MeshBasicMaterial({ color, wireframe: true })
    const lineMaterial = new THREE.LineBasicMaterial({ color: 'white' })
    const group = new THREE.Group()
    group.add(new THREE.Mesh(CAPSULE_GEOMETRY, material))
    group.add(new THREE.Line(FORWARD_LINE_GEOMETRY, lineMaterial))
    group.visible = false // until the first snapshot places it
    scene.add(group)
    const remote = { group, material, lineMaterial, snapshots: [] }
    remotes.set(id, remote)
    return remote
  }

  function place(remote, x, y, z, yaw) {
    remote.group.position.set(x, y, z)
    remote.group.quaternion.copy(orientationFromYawPitch(yaw, 0))
    remote.group.visible = true
  }

  function removePlayer(id) {
    const remote = remotes.get(id)
    if (!remote) return
    scene.remove(remote.group)
    remote.material.dispose()
    remote.lineMaterial.dispose()
    remotes.delete(id)
  }

  return {
    /** A player is present (from the welcome roster or playerJoined). */
    addPlayer(id, color) {
      if (!remotes.has(id)) createRemote(id, color)
    },

    /** A player left: remove the mesh and free its materials. */
    removePlayer,

    /** Remove everyone (on reconnect, when a new roster is about to arrive). */
    clear() {
      for (const id of [...remotes.keys()]) removePlayer(id)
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
        remote.snapshots.push({ t: state.serverTime, x: p.x, y: p.y, z: p.z, yaw: p.yaw })
        if (remote.snapshots.length > SNAPSHOT_MAX) remote.snapshots.shift()
      }
    },

    /** Interpolate every remote to the delayed render time. Call once per frame. */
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
          place(remote, newest.x, newest.y, newest.z, newest.yaw)
          continue
        }
        // Before the oldest (we are too far behind): hold the oldest.
        if (renderTime <= snaps[0].t) {
          const s = snaps[0]
          place(remote, s.x, s.y, s.z, s.yaw)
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
          a.yaw + wrapAngle(b.yaw - a.yaw) * alpha
        )

        // Snapshots older than `a` can never be needed again.
        if (i > 0) snaps.splice(0, i)
      }
    },

    count() { return remotes.size },

    /** Where each remote that has been placed is drawn right now (for window.debugState). */
    drawnPositions() {
      const out = {}
      for (const [id, remote] of remotes) {
        const { x, y, z } = remote.group.position
        if (remote.group.visible) out[id] = { x, y, z }
      }
      return out
    },
  }
}
