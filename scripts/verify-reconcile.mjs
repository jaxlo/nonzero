// Unit-test the client reconciler with a REAL Rapier body: it should snap the
// local body to the server state when prediction diverges beyond threshold,
// and leave it alone when within tolerance.

import RAPIER from '@dimforge/rapier3d-compat'
import { initRapier, createPhysicsWorld, createPlayerBody } from '../src/shared/physics.js'
import { createReconciler } from '../src/client/reconcile.js'

await initRapier()
const world = createPhysicsWorld()
const body = createPlayerBody(world, 0, 10, 0)

// Fake clock with a fixed offset of 0 (client and server share the same clock).
const clock = { offset: () => 0, serverNow: () => performance.now() / 1000 }
const rec = createReconciler(clock)

let failures = 0
const check = (label, cond) => {
  console.log(`${cond ? '  ok:  ' : '  FAIL:'} ${label}`)
  if (!cond) failures++
}

// Helper: run a tick that steps + records.
function step() {
  world.step()
  rec.record(body)
}

// Give the body some history by stepping a few times.
for (let i = 0; i < 5; i++) step()

const before = { ...body.translation() }

// Case 1: server state WITHIN tolerance -> no snap.
const serverTime = performance.now() / 1000
const closeState = {
  serverTime,
  players: { me: { x: before.x, y: before.y, z: before.z, rotY: 0, color: '#ff0000' } },
}
rec.reconcile(closeState, 'me', body)
const after1 = { ...body.translation() }
check('within tolerance: no position change',
  Math.abs(after1.x - before.x) < 1e-6 && Math.abs(after1.y - before.y) < 1e-6 && Math.abs(after1.z - before.z) < 1e-6)

// Case 2: server state DIVERGED -> snap.
step() // add a fresh history entry near "now"
const divergentState = {
  serverTime: performance.now() / 1000,
  players: { me: { x: 5, y: 2, z: -7, rotY: 1.2, color: '#ff0000' } },
}
rec.reconcile(divergentState, 'me', body)
const after2 = { ...body.translation() }
check('diverged: snapped x to server', Math.abs(after2.x - 5) < 1e-4)
check('diverged: snapped y to server', Math.abs(after2.y - 2) < 1e-4)
check('diverged: snapped z to server', Math.abs(after2.z - -7) < 1e-4)
const rotY = Math.atan2(
  // forward.x, forward.z from quaternion
  2 * (body.rotation().x * body.rotation().z + body.rotation().w * body.rotation().y),
  1 - 2 * (body.rotation().y * body.rotation().y + body.rotation().z * body.rotation().z)
)
// Simpler: just check the rotation is roughly the expected yaw.
check('diverged: snapped rotation ~= 1.2', Math.abs(rotY - 1.2) < 0.01)

// Case 3: unknown local player -> no-op, no throw.
rec.reconcile({ serverTime: performance.now() / 1000, players: {} }, 'me', body)
check('missing local player: no throw', true)

// Case 4: no clock offset yet -> no-op.
const noClock = { offset: () => null, serverNow: () => 0 }
const rec2 = createReconciler(noClock)
const pre = { ...body.translation() }
rec2.reconcile(divergentState, 'me', body)
const post = { ...body.translation() }
check('no clock offset: no snap', post.x === pre.x && post.y === pre.y && post.z === pre.z)

console.log(`\n${failures === 0 ? 'ALL PASS' : failures + ' FAILURES'}`)
process.exit(failures === 0 ? 0 : 1)
