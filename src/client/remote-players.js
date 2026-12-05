// Client-side remote-player rendering + entity interpolation.
//
// Every player that isn't the local one is rendered as a wireframe capsule
// mesh driven purely by interpolated transforms (no client-side Rapier body
// for remotes — only the local player is predicted). For each remote we keep a
// small buffer of received state snapshots (timestamped by serverTime) and
// render at `serverNow - INTERPOLATION_DELAY`, lerping position and the yaw
// angle between the two bracketing snapshots. This trades a small fixed
// latency for smooth motion despite 10Hz broadcasts and network jitter.

import * as THREE from 'three'
import { INTERPOLATION_DELAY, PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT } from '../shared/constants.js'

// Shared geometry for all remote capsules (dispose only materials, not these).
// Same constants as the physics collider; CapsuleGeometry's second argument
// is the length of the straight section, i.e. twice Rapier's half-height.
const CAPSULE_GEOMETRY = new THREE.CapsuleGeometry(PLAYER_CAPSULE_RADIUS, PLAYER_CAPSULE_HALF_HEIGHT * 2, 4, 8)
const FORWARD_LINE_GEOMETRY = new THREE.BufferGeometry().setFromPoints([
  new THREE.Vector3(0, 0, 0.5),
  new THREE.Vector3(0, 0, 10.5),
])

const SNAPSHOT_MAX = 20 // ~2s of 10Hz snapshots

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

/**
 * Create the remote-player manager, bound to the scene and the shared clock.
 *
 * @param {THREE.Scene} scene
 * @param {{ serverNow: () => number, offset: () => number|null }} clock
 * @returns {{
 *   onState: (state: any, localPlayerId: string) => void,
 *   removePlayer: (playerId: string) => void,
 *   update: () => void,
 *   count: () => number,
 * }}
 */
export function createRemotePlayers(scene, clock) {
  // id -> { group, material, lineMaterial, snapshots: [{t,x,y,z,rotY}] }
  const remotes = new Map()

  function ensureRemote(id, color) {
    let remote = remotes.get(id)
    if (remote) return remote
    const material = new THREE.MeshBasicMaterial({ color, wireframe: true })
    const mesh = new THREE.Mesh(CAPSULE_GEOMETRY, material)
    const lineMaterial = new THREE.LineBasicMaterial({ color: 'white' })
    const line = new THREE.Line(FORWARD_LINE_GEOMETRY, lineMaterial)
    const group = new THREE.Group()
    group.add(mesh)
    group.add(line)
    scene.add(group)
    remote = { group, material, lineMaterial, snapshots: [] }
    remotes.set(id, remote)
    return remote
  }

  function disposeRemote(remote) {
    scene.remove(remote.group)
    remote.material.dispose()
    remote.lineMaterial.dispose()
  }

  return {
    /** Ingest a state message: upsert remotes and append snapshots. */
    onState(state, localPlayerId) {
      if (!state.players) return
      for (const [id, p] of Object.entries(state.players)) {
        if (id === localPlayerId) continue // local player is predicted, not interpolated
        const remote = ensureRemote(id, p.color)
        if (remote.material.color.getHexString() !== p.color.replace('#', '').toLowerCase()) {
          remote.material.color.set(p.color)
        }
        remote.snapshots.push({
          t: state.serverTime,
          x: p.x,
          y: p.y,
          z: p.z,
          rotY: p.rotY,
        })
        if (remote.snapshots.length > SNAPSHOT_MAX) {
          remote.snapshots.shift()
        }
      }
    },

    /** Remove a remote player (on disconnect / playerLeft). */
    removePlayer(playerId) {
      const remote = remotes.get(playerId)
      if (!remote) return
      disposeRemote(remote)
      remotes.delete(playerId)
    },

    /** Interpolate every remote to the delayed render time and update meshes. */
    update() {
      if (clock.offset() === null) return
      const renderTime = clock.serverNow() - INTERPOLATION_DELAY

      for (const remote of remotes.values()) {
        const snaps = remote.snapshots
        if (snaps.length === 0) continue

        // Find the two bracketing snapshots for renderTime.
        let a = snaps[0]
        let b = snaps[snaps.length - 1]

        if (snaps.length < 2 || renderTime <= snaps[0].t) {
          // Not enough history / before the oldest — hold newest.
          const s = snaps[snaps.length - 1]
          remote.group.position.set(s.x, s.y, s.z)
          remote.group.rotation.y = s.rotY
          continue
        }

        if (renderTime >= snaps[snaps.length - 1].t) {
          // Past the newest — clamp to it (no extrapolation).
          const s = snaps[snaps.length - 1]
          remote.group.position.set(s.x, s.y, s.z)
          remote.group.rotation.y = s.rotY
          continue
        }

        let i = snaps.length - 1
        while (i > 0 && snaps[i].t > renderTime) i--
        a = snaps[i]
        b = snaps[i + 1] ?? snaps[i]
        const span = b.t - a.t
        const alpha = span > 0 ? (renderTime - a.t) / span : 0

        remote.group.position.set(
          a.x + (b.x - a.x) * alpha,
          a.y + (b.y - a.y) * alpha,
          a.z + (b.z - a.z) * alpha
        )
        // Lerp the yaw the short way around.
        const rotDelta = wrapAngle(b.rotY - a.rotY)
        remote.group.rotation.y = a.rotY + rotDelta * alpha
      }
    },

    count() {
      return remotes.size
    },
  }
}
