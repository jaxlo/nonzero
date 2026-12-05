# Handoff: netcode rework session (2026-12-04)

Written for the next working session on this repository (Claude Code plus the
maintainer). It records what was done, what was decided, what is and is not
verified, and what to do next. For the design itself read CLAUDE.md and the
README; for the reasoning behind each change read the commit messages, which
carry the measurements that motivated them (the full table in section 6 is
only partly in them; see the provenance note there).

A first draft of this file was checked after the session by a verification
pass: 24 independent agents compared it against the git history, the source,
the tests and the two other documents (a 25th, meant to re-test commits in an
isolated worktree, was refused by the harness and did not run). Their
confirmed findings are folded in below, and the claims added afterwards were
spot-checked with git. The pass also uncovered one real bug, fixed in
`7df92be`.

## 1. Where things stand

- Branch `dev` was created from `main` (`ed381a6`, "ws fix 2") and now holds
  23 commits: the 20 made during the session plus three made while writing
  this handoff (`7df92be`, `9831fbd` and the commit that adds this file).
- `dev` was pushed from this clone five times during the session (the last
  at 21:11 -0700; the assistant ran no push) and was merged into `main` on
  GitHub as pull request #1 at 21:14 (merge commit `b273cb1`, parents
  `ed381a6` and `96a3b07`). So `origin/main` already contains the first 20 commits, and
  the code on GitHub `main` has never run in a browser (section 7).
- Local `dev` is 3 commits ahead of `origin/dev` and of `origin/main`. Push
  it and open a second pull request, or merge it, to get the port fix, the
  dead-file removal and this handoff onto `main`.
- Local `main` is still at `ed381a6`, 21 commits behind `origin/main`, with
  no commits of its own: `git fetch && git checkout main && git merge
  --ff-only origin/main` brings it up to date. No tags exist.
- Working tree is clean after the handoff commit. `node_modules/` (from
  `npm ci`) and `dist/` (from builds) exist locally and are gitignored. The
  verification pass briefly created `.claude/worktrees/...` and a
  `worktree-*` branch; both were removed.
- `npm test` on the tip of `dev`: 89 tests, 88 pass, 1 skipped (the SIGTERM
  exit-code test, because Node cannot deliver signals on Windows), about
  3 s, and since `7df92be` independent of whether port 8080 is free.
  `npx vite build` succeeds. The 20 session commits were each checked out
  alone and passed their own tests and a build; that sweep ran while 8080
  happened to be free, and at any commit before `7df92be` the three
  `prod.test.js` tests fail when 8080 is occupied (section 9 explains why).
- The commits are authored "Your Name" with a GitHub noreply address. Only
  the name is a placeholder (`user.name` in `~/.gitconfig`); the email is
  fine. They are already published on `origin/main`, so `git config
  --global user.name "..."` fixes future commits only.
- A Codex config exists at `~/.codex/config.toml`; it was not opened. The
  maintainer can import it with `/import`.

## 2. The requests this session served

1. `/init`: analyse the codebase and write CLAUDE.md. Done; first committed
   as a description of the as-found code (`dd1e03d`), then rewritten for the
   reworked code (`e6c6fe5`, touched again in the handoff commit).
2. Create a dev branch, audit and fix bugs and improper behaviour to a
   reference-implementation standard with Conventional Commits and
   teaching-level comments, add "press R to reset", remove the jitter, add no
   dependencies and no frameworks. Done, with the caveats in section 7.
3. Write this handoff and commit it once its verification finished. Done.

## 3. Commit log on `dev` (oldest first)

| Hash | Subject | Notes |
|---|---|---|
| `dd1e03d` | docs: add CLAUDE.md describing the as-found architecture | baseline for tracing; no code change |
| `79a32b2` | test: run orientation and reconciliation checks with node --test | `npm test` becomes real; the only change to package.json on the branch; lockfile untouched |
| `41dc980` | refactor(server): share one game, loop and network layer between dev and prod | createGame()/startGameLoop()/attachGameNetwork(); exit code 0; static path hardening; maxPayload; in-process server tests; prod.js child-process test |
| `5e4cb8b` | fix(client): derive ws:// or wss:// from the page protocol | dev could never connect before |
| `b69eea3` | fix(client): drop leftover simulation time when the step cap is hit | render alpha stays in [0,1) |
| `9808ad7` | fix(physics): rest the floor's top surface at y=0 and size meshes from shared constants | capsules no longer hover |
| `ee20279` | fix(client): count rendered frames, not physics ticks, in the FPS display | |
| `419ec38` | fix(client): track keys by physical code and release them on blur or pointer-lock exit | input.js becomes a factory (testable) |
| `75f0558` | feat(shared)!: drive movement by bounded velocity instead of accumulating impulses | BREAKING: game feel; IMPULSE_MULTIPLIER removed, MOVEMENT_ACCELERATION added |
| `10f1acf` | feat(netcode)!: sequence-numbered inputs, per-recipient acks and exact replay | BREAKING: wire format v2; the core of the jitter fix |
| `db434ba` | fix(server): buffer a player's first inputs and freeze the body until they flow | removes join and first-tick corrections |
| `d3b8812` | feat(client): glide the drawn player through small corrections instead of popping | smoothing.js |
| `232d932` | fix(client): anchor the server clock estimate to the fastest packets | min-filter clock; INTERPOLATION_DELAY 0.15 -> 0.2 |
| `9a89ee4` | feat: press R to respawn, and respawn anyone who falls off the world | shared/rules.js |
| `d34aa9f` | fix(client): snap the drawn player on a respawn instead of gliding for a tick | |
| `5903d80` | test: whole-system acceptance test in virtual time | createGame gains a `random` option |
| `e6c6fe5` | docs: rewrite README and CLAUDE.md for the reworked netcode | |
| `7312832` | fix(client): leave Ctrl, Alt and Meta key combinations to the browser | Ctrl+R reloads again |
| `bdcf879` | fix(client): restart render interpolation at the spawn point on welcome | |
| `96a3b07` | refactor(shared): call the input's tick index seq and drop stale comments | tip of `dev` when PR #1 was merged |
| `7df92be` | fix(prod): honour PORT=0 as "any free port" instead of falling back to 8080 | found by the verification pass; prod test closes its socket in `finally` |
| `9831fbd` | refactor(server): remove the unused server/physics.js left by the game.js extraction | dead since 41dc980; its header described the old model |
| (this commit) | docs: add session handoff notes and correct test-command advice | handoff.md; CLAUDE.md and README wording fixes |

## 4. What the code does now (short version)

Authoritative server, client prediction with exact replay, entity
interpolation for remotes. Both sides run the same per-tick sequence from
`src/shared/rules.js` at 30 Hz: `applyPlayerInput` (reset, then movement),
`world.step()`, `settleAfterStep` (fall below `FALL_RESET_Y` -> respawn).

- Inputs: one per client tick, `{seq, forward, backward, left, right, yaw, reset}`.
- Server (`src/server/input-queue.js`): per-player queue; buffers
  `INPUT_BUFFER_TARGET` (2) inputs before a player starts and the body stays
  disabled until then; applies one per tick; holds the previous input for up
  to `INPUT_HOLD_MAX_TICKS` (3) then idles; drops oldest beyond
  `INPUT_QUEUE_MAX` (8). Every state carries a per-recipient `ack`.
- Client (`src/client/prediction.js`): history by seq, compare at ack within
  `RECONCILE_POSITION_EPSILON` (0.001), else rewind position+velocity and
  replay. Corrections go to the loop, which shifts the interpolation origin
  and hands the delta to `smoothing.js` (time constant 0.08 s, snap above
  2 units; both defined at the top of that file). Teleports (R, fall) are
  reported so the loop snaps.
- Remotes (`src/client/remote-players.js`): no body; roster from
  welcome/playerJoined/playerLeft; drawn at `serverNow - 0.2 s` between
  bracketing snapshots; `clock.js` estimates server time as the minimum of
  `arrival - serverTime` over a 2 s window, slewed at 5% (constants at the
  top of clock.js).
- Movement (`src/shared/movement.js`): horizontal velocity set toward
  `direction * MOVEMENT_SPEED` (10) limited by `MOVEMENT_ACCELERATION` (50).
  Since 2026-12-05 the player is a kinematic character (`createCharacter`
  in `src/shared/physics.js`) moved through Rapier's character controller,
  with gravity integrated by movement.js; it collides with the level only.
  CLAUDE.md, "The per-tick contract", is the current description.
- Transport: dev = Vite :5173 proxies `/ws` to the game server on :8787;
  prod = `src/prod.js` serves `dist/` and `/ws` on `$PORT` (default 8080;
  `PORT=0` means any free port and the real port is logged).
  `NONZERO_DIST_DIR` overrides the static directory. Client messages are
  capped at 1024 bytes.

## 5. Decisions and assumptions to confirm with the maintainer

- "R resets" was read as: return the local player to its own spawn point
  with zero velocity and unchanged facing. It is a one-shot input flag,
  predicted on both sides, so it causes no correction.
- Falling below y = -20 respawns the same way. Previously players fell
  forever.
- Game feel changed: hard top speed 10 units/s, 0.2 s to full speed or to
  a stop. The old behaviour accelerated without bound and left the floor
  within a second.
- Spawn height is 2 (was 10). Remote players are drawn 200 ms in the past
  (was 150 ms). Inputs are sent every tick (was every third tick).
- Colors travel in roster messages, not in every state. Old clients and
  servers cannot talk to new ones.
- Dependencies were left exactly as found, including `vite` sitting in
  `dependencies`; only the `test` script in package.json changed.
- The acceptance test (`test/acceptance.test.js`) re-implements the logic of
  `client/loop.js` and `client/main.js` because those need a browser. If
  either changes, update the simulated client too.
- `dev` is already merged into GitHub `main` (PR #1). Further work needs a
  new pull request; `dev` still exists on the remote.

## 6. Measurements

Scripted 10 s session for one client, real server process, relay injecting
one-way delay plus uniform jitter. Before and after use different input
scripts (the old movement left the floor within a second), so compare
correction counts and sizes, not paths.

| Link | Before: snaps | Before: largest | After: corrections | After: largest | Remote starved frames before -> after |
|---|---|---|---|---|---|
| Ideal loopback | 68 | 13.3 | 1 | 0.12 | 0 -> 0 |
| 40 ms + 30 ms jitter | 50 | 13.3 | 0 | 0 | 36 -> 0 |
| 80 ms + 60 ms jitter | 67 | 14.1 | 4 | 0.33 | 153 -> 0 |

Provenance. "Before" is `baseline.mjs` against the as-found code (`main`,
`ed381a6`). "After" is `measure-v2.mjs` against the working tree at
`e6c6fe5`; the three later session commits changed client input handling
(`client/input.js`, `client/loop.js`, `client/main.js`), comments, and the
name of the input snapshot's index field in `shared/input.js`; neither the
harness nor the simulation reads any of that, so the numbers describe the
code on `main` too. The harness runs in
real time and its numbers vary from run to run: two earlier runs showed 0
corrections on loopback where the final run showed 1 (0.12 units, likely one
held tick during acceleration caused by a Node timer burst). The commit
messages quote intermediate runs (`10f1acf` the before counts, `db434ba`
0 corrections on loopback, `232d932` 109 of 135 remote frames starved before
the clock fix). The reproducible reference is `test/acceptance.test.js`,
which runs in virtual time and asserts zero corrections and a zero mismatch
on an ideal link. The remaining corrections under heavy jitter are each
exactly one tick of motion (0.333 units) and are smoothed.

The harness lived in the session's temporary scratchpad (`baseline.mjs`,
`measure-v2.mjs`, `probe-dev.mjs`), which is not part of the repository and
may be gone. It is
~150 lines: spawn `src/server/index.js`, run a `ws` relay on :8790 that
delays each message by base + rand*jitter with per-direction ordering, drive
two simulated clients built from the real client modules, print corrections
and remote starvation as JSON. If it is needed again, consider adding it to
the repo as `scripts/measure-latency.mjs`.

## 7. Verified vs not verified

Verified: unit, integration and acceptance tests; client build; Node
WebSocket clients against the real dev server through the real Vite proxy
(`ws://localhost:5173/ws` gets a welcome; `wss://` fails as expected on plain
HTTP); `src/prod.js` as a child process (static files, upgrade routing,
traversal attempts), on an OS-assigned port since `7df92be`; the 20 session
commits in isolation (with port 8080 free); a first draft of this document
against the repository by the verification pass, with its corrections folded
in.

Not verified: nothing ran in a real browser (no rendering, no pointer lock,
no real keyboard); the container image was not rebuilt; the SIGTERM exit
code was not observed on Windows; the three post-session commits were not
individually checked out, only tested together at the tip.

Manual checks to do first in the next session:

1. `npm run dev`, open two windows, click to lock the mouse. The HUD's
   "corrections" should stay at 0 while walking and turning; the other
   player should move smoothly.
2. Press R; walk off the edge of the floor.
3. Alt-tab while holding W, and press Esc while moving: the player must stop.
4. DevTools network throttling: movement must stay smooth, corrections rare.
5. Ctrl+R must reload, not respawn.
6. `podman build -t nonzero-prod . && podman run --rm -p 8080:8080
   localhost/nonzero-prod`; if 8080 is taken on this machine (section 9),
   map another host port, e.g. `-p 8081:8080`.

## 8. Suggested next steps

1. Do the manual checks above; fix anything they reveal as further
   Conventional Commits.
2. Push `dev` and open pull request #2 for the three post-session commits
   (or merge them); fast-forward local `main` as in section 1.
3. Follow-ups, roughly in order of value: client reconnect with backoff;
   ~~predicting collisions with other players~~ (moot since 2026-12-05:
   players no longer collide, design.md D20); adaptive interpolation delay; binary wire format; per-client
   rate limiting and authentication; `package.json` `main` still points at a
   nonexistent `index.js` (harmless metadata).
4. Optional: add the latency measurement harness to `scripts/` (section 6).

## 9. Environment notes for working on this machine

- Windows 11, Node v26, npm 11, Podman 6.2; Git Bash is the shell.
- Port 8080 is often taken here: another local container sometimes publishes
  8080 in the same Podman machine, and WSL's port relay (`wslrelay.exe`)
  forwards it to Windows `127.0.0.1:8080`. It comes and goes. Check with `podman ps
  --filter publish=8080` or `Get-NetTCPConnection -LocalPort 8080 -State
  Listen`; use `PORT=8081 npm run prod` or `-p 8081:8080` when it is there.
- On Windows a wildcard bind (`0.0.0.0:8080`) succeeds even while another
  process holds `127.0.0.1:8080`, so a "Listening on http://0.0.0.0:8080"
  line does not prove the port is yours; requests to `127.0.0.1` reach the
  other process. This is how the `PORT=0` bug went unnoticed until the
  verification pass.
- `node --test --test-name-pattern=... "test/**/*.test.js"` never exits:
  a file whose tests are all filtered out still runs its top-level `before`
  hook (an in-process server) but not its `after`. Filter within a single
  file instead. CLAUDE.md was corrected accordingly in the handoff commit.
- Git Bash rewrites a command argument starting with `//` to `/` (MSYS path
  conversion). Set `MSYS_NO_PATHCONV=1` or write text to a file instead of
  passing it as an argument.
- The working copy is CRLF (git autocrlf); git normalizes to LF on commit.
  Exact-text replacements must handle `\r\n`. The "LF will be replaced by
  CRLF" warnings on commit are harmless.
- A single shell command of roughly 900+ lines is refused; split large
  multi-file writes.
- Rapier vectors are class instances: compare fields, not `deepEqual`
  against plain objects.
- A memory note with these quirks was saved for Claude Code at
  `~/.claude/projects/c--Dev-nonzero/memory/windows-shell-quirks.md`.
