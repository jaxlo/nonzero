# Netcode Overview: Three.js + Rapier3D-compat Third-Person Game

## 0. The core architecture decision

Before anything else, pick one of two models — this determines everything downstream:

- **A) Client-side prediction + server reconciliation (authoritative server)** — recommended for third-person action games. Server runs Rapier as ground truth, clients predict locally and correct when wrong.
- **B) Deterministic lockstep** — every client runs identical physics from identical inputs, no snapshots needed. Requires bit-exact determinism across machines.

**Important Rapier-specific caveat:** `@dimforge/rapier3d-compat` is deterministic *given the same build, same WASM binary, same floating-point environment*, but is **not guaranteed deterministic across different browsers/CPUs/OS** due to floating-point and SIMD differences. This effectively rules out pure lockstep (B) for a browser game with heterogeneous clients unless you control the runtime tightly (e.g., all clients same WASM, no SIMD divergence — risky). **Use model A.**

---

## 1. Simulation loop & tick rate

Run physics on a **fixed timestep**, decoupled from render framerate (Three.js render loop stays free-running at whatever FPS).

- Server: fixed tick, e.g. **20–30Hz** (33–50ms/tick). Rapier's `world.step()` called once per tick with a fixed `dt`.
- Client: predicts at the **same fixed tick rate** internally, but renders every animation frame via interpolation between physics states.
- Never call `world.step()` with a variable `dt` — Rapier (like all physics engines) becomes non-deterministic and unstable with variable timesteps. Accumulate real time and step in fixed chunks:

```js
let accumulator = 0;
const FIXED_DT = 1 / 30;

function gameLoop(realDeltaTime) {
  accumulator += realDeltaTime;
  while (accumulator >= FIXED_DT) {
    stepSimulation(FIXED_DT); // world.step(), input processing, tick++
    accumulator -= FIXED_DT;
  }
  renderInterpolated(accumulator / FIXED_DT); // for Three.js draw call
}
```

---

## 2. Input handling (client)

- Sample input every fixed tick, not every render frame: `{ tick, moveX, moveY, jump, lookQuat, buttons }`.
- **Never send raw mouse deltas as "state"** — send discrete input commands, since replaying inputs is what makes reconciliation possible.
- Buffer the last N inputs locally (ring buffer, ~1 second of ticks) tagged with tick number. You'll need to replay these after a correction.
- Send inputs to server in small batches (e.g., last 3 unacked inputs per packet) to cover packet loss — this is cheap insurance against UDP-like unreliable transport dropping a frame.

---

## 3. Client-side prediction

On every tick, the client:

1. Grabs current input.
2. Immediately applies it to its **own local Rapier rigid body** (apply forces/velocity to the player capsule, step the local world).
3. Renders the result immediately — this is what makes movement feel instant.
4. Stores `{ tick, inputUsed, resultingState (position, rotation, velocity) }` in a prediction history buffer.

The client is running a **full local physics world**, but typically only needs to simulate:
- The local player's controller (capsule + kinematic/dynamic body)
- Static/kinematic level geometry (colliders, no need to simulate other dynamic bodies with full fidelity — see §6)

---

## 4. Server authority

The server:

1. Receives input packets from all clients, tagged by tick.
2. Applies each player's input to their respective rigid body in the **authoritative Rapier world**, in tick order.
3. Steps the full physics world (all dynamic bodies, collisions, etc.) at fixed `dt`.
4. Produces a **snapshot** of relevant state (positions, rotations, linear/angular velocity, tick number) after the step.
5. Sends snapshots back to clients, ideally at a lower rate than the tick rate to save bandwidth (e.g., simulate at 30Hz, broadcast snapshots at 15–20Hz) with **delta compression** against last-acked snapshot per client.

The server should also do basic **input validation** (clamp movement speed, reject teleport-like deltas) to prevent speed-hacking, since the client is untrusted.

---

## 5. Server reconciliation (client)

When the client receives a snapshot for tick `T` from the server:

1. Compare the server's authoritative state for the local player at tick `T` against what the client's prediction history has stored for that same tick.
2. If they match within an epsilon (position/rotation tolerance) → discard old history up to `T`, nothing else to do.
3. If they diverge:
   - **Snap** the local Rapier body to the server's authoritative state for tick `T`.
   - **Replay** every buffered input from `T+1` up to the current local tick, re-stepping the local physics world each time (`world.step()` per replayed tick, no rendering during replay — just resimulate).
   - The final replayed state becomes the new predicted present, and rendering continues from there.
4. To avoid visible popping when a correction happens, **smooth the error** into the render transform over a few frames (visual-only interpolation layer — never smooth the actual physics body, only the Three.js mesh's rendered transform) rather than snapping the camera/mesh instantly.

```js
function reconcile(serverSnapshot) {
  const historyEntry = predictionHistory.find(h => h.tick === serverSnapshot.tick);
  if (!statesMatch(historyEntry.state, serverSnapshot.state, EPSILON)) {
    applyStateToBody(localPlayerBody, serverSnapshot.state);
    const toReplay = predictionHistory.filter(h => h.tick > serverSnapshot.tick);
    for (const entry of toReplay) {
      applyInputToBody(localPlayerBody, entry.input);
      world.step();
      entry.state = readStateFromBody(localPlayerBody); // update history with corrected result
    }
  }
  predictionHistory = predictionHistory.filter(h => h.tick > serverSnapshot.tick);
}
```

---

## 6. Remote players & other dynamic bodies (entity interpolation)

For everything that **isn't the local player** (other players, physics props), don't predict — **interpolate**.

- Keep a small buffer (~2-3 snapshots) of past authoritative states per remote entity, each timestamped.
- Render remote entities at `renderTime = now - interpolationDelay` (typically 100ms, i.e. ~2-3 ticks behind), interpolating position/rotation between the two bracketing snapshots (lerp position, slerp quaternion).
- This trades a small fixed visual latency for remote entities in exchange for perfectly smooth motion despite network jitter — the standard "interpolation delay" technique from Source/Quake-style netcode.
- These remote-entity Rapier bodies on the client should typically be **kinematic** (driven by interpolated transforms), not simulated — you don't want two divergent physics sims fighting over the same object. Only the server simulates them dynamically.

---

## 7. Physics world structure: what runs where

| Body type | Server | Client (local player) | Client (remote/other) |
|---|---|---|---|
| Local player capsule | Dynamic, authoritative | Dynamic, predicted | N/A |
| Other players | Dynamic, authoritative | Kinematic, interpolated | Kinematic, interpolated |
| Physics props (crates, ragdolls) | Dynamic, authoritative | Either excluded from local sim or kinematic-interpolated | same |
| Static level geometry | Static collider | Static collider (mirrored) | Static collider |

Keep client and server using the **same collider/mesh data** for static geometry (load from the same source asset) so collision response feels consistent even though only the server's outcome is truth.

---

## 8. Networked interactions with dynamic props (the hard part)

If a player can push/carry/collide with server-simulated dynamic objects, pure client prediction breaks down (client doesn't own that object's authority). Common approaches:

- **Ownership handoff**: server temporarily grants a client "prediction authority" over an object it's interacting with (e.g., while carrying it), the rest of the time it's server/interpolated only.
- **Soft prediction**: client predicts the *player's* movement fully, but only *visually nudges* props on contact without treating that as truth — real displacement comes from the next server snapshot.
- Avoid trying to fully predict complex multi-body interactions (ragdolls, stacked crates) client-side; accept a bit of latency there and lean on interpolation + smoothing.

---

## 9. Lag compensation (for hit detection / abilities)

If you have melee/hitscan abilities:
Not used for this project

---

## 10. Transport & serialization

- **WebSocket** is the practical default in-browser (reliable, ordered TCP-based). For lower latency you can look at WebRTC DataChannels in unreliable/unordered mode to mimic UDP, but this adds real complexity (you now need your own ack/sequencing layer). Start with WebSockets; only move to WebRTC if you've profiled and TCP head-of-line blocking is measurably hurting you.
- Serialize snapshots compactly: fixed-size binary format (e.g., `Float32Array`/`DataView` or a lib like `bitecs` + `flatbuffers`/`msgpack`), not JSON — JSON parsing/size overhead adds up fast at 20-30Hz.
- Quantize where you can (e.g., 16-bit quaternion compression, position deltas as int16 relative to a reference point) to cut bandwidth further.

---

## 11. Suggested build order (practical path)

1. Fixed-timestep loop on both client and server, Rapier stepping identically in isolation (no networking yet) — verify stability first.
2. Add input serialization + a "dumb" server that just applies inputs and echoes snapshots, client just snaps to server state (no prediction) — verify the full loop and latency-hiding is *not yet* there (you'll feel the lag).
3. Add client-side prediction for local player only, no reconciliation yet (just predict and never correct) — verify movement feels instant but will drift/desync over time.
4. Add reconciliation (history buffer + replay) — this is the trickiest step; test by artificially adding latency/packet loss (Chrome devtools network throttling, or a fake delay in your local WS relay).
5. Add entity interpolation for remote players.
6. Add lag compensation if you have combat/abilities.
7. Optimize serialization/bandwidth last, once correctness is solid.

---

## Key libraries/tools worth knowing about
- `bitecs` — fast ECS, pairs well with structured netcode state.
- `msgpackr` or hand-rolled `DataView` binary encoding for snapshots.
- Valve's "Source Multiplayer Networking" article and Gabriel Gambetta's "Fast-Paced Multiplayer" series are the canonical (non-library-specific) references this whole model is based on — worth reading alongside implementation.
