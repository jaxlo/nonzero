# Overnight run: report for the maintainer (2026-12-05)

Written at the end of the unattended run for someone who saw none of it.
"Verified" means a command was run and its output read, by the agent named
in brackets. "Auditor" means one of the six read-only audit agents that ran
at the end. "Not verified" means nobody ran it. All open questions,
deduplicated, are in [questions.md](questions.md). The ten that matter most
are marked there.

## (a) The state in five lines

1. All work is on branch `overnight/integration`: 322 commits on top of
   `main` (293 non-merge commits, 29 merges). Nothing was pushed, and `main`
   was not touched.
2. `npm test` passes: 674 of 674 tests in 34 s at load average 2.4 (I ran it
   at the end). CLAUDE.md still says "~20 s".
3. What runs: `npm run build` followed by `node src/prod.js` serves a
   finished plaza level, "the Sump". It is 90 x 70 m, with 292,482 drawn
   and 13,044 collision triangles. It has a day/night cycle, neon halos and
   animated figures. Two headless Firefox clients play it with 0
   prediction corrections (auditors ran this; I did not run the game,
   because I was given no port).
4. Nothing has ever run on the reference laptop (i5-1155G7, Iris Xe), and
   no human has used a mouse in it. design.md section 9 ("Measured costs")
   is still empty.
5. A human must check these first, in this order: frame rate on the
   reference laptop, pointer lock and mouse look, how movement feels, and
   whether night looks right. The checklist is section (i) below.

## (b) What was built

Line counts are from `main` to the tip, over .js/.mjs/.md files. I checked
them with `wc`.

| Area | What exists now | Size |
|---|---|---|
| Netcode (shared/, server/) | Rapier's kinematic character controller instead of a dynamic body (D19). The capsule's yaw is turned with its body every tick, so rewinds are exact. The physics world is built from one baked triangle-mesh level on both sides, and the welcome message names the level and its hash. Players spawn at the level's spawn points, facing the spawn's yaw (a wire change). | shared 870 to 1,874 lines; server 582 to 681 |
| Client rendering | One world shader: a per-face sun or moon, a colormap lookup, surface noise, screen grain and fog, all compile-time switches. A sky, neon halos (at most 256), instanced figures with a baked pose texture, camera collision, dynamic resolution, a profiler panel (key P), a GPU timer, fake players, and `?debug` hooks for scripted cameras and input. | client 1,094 to 3,988 lines |
| Bake pipeline (src/bake/) | An SDF expression tree in JavaScript, dual contouring with planar simplification, thin primitives (panels, tubes, railings, grating), a palette of 174 named materials, the scene compositor (one drawn mesh, one collision mesh, a JSON file), preview sheets and reports, a content-hash cache, a partial sandbox (Node `--permission`), the avatar rig and clips, and the colormap. | 0 to 5,811 lines |
| Content (assets/, scenes/) | 108 asset modules in 13 groups. The Sump is one scene composed from 12 fragments (one per zone, plus props and foliage). The test yard is kept. | assets 10,149 lines; scenes 2,480 |
| Tools (scripts/) | `bake.mjs`, `shot.mjs` (a headless Firefox screenshot plus a state dump), `look.mjs` (a preview sheet of a box of a scene, or of one asset with params), `blockout-svg.mjs`. | 0 to 1,356 lines |
| Tests | 674 tests in 67 files. Every original netcode acceptance assertion is still there word for word (auditor). | 1,602 to 11,783 lines |
| Docs | docs/authoring.md (the contract for asset authors), bake.md, looking.md, profiler.md. design.md grew from 779 to 1,305 lines. | docs 836 lines |

No dependency was added and `package-lock.json` is unchanged (auditor). All
293 non-merge commits have Conventional Commit subjects and a co-author
trailer (auditor). By type: 154 feat, 70 fix, 32 docs, 23 test, 7 refactor,
5 perf, 1 build, 1 chore (I counted these with `git log`).

## (c) How it looks, honestly

The screenshots are in [docs/screenshots/](docs/screenshots/). I opened
four of them myself, and the rest of this section relies on the critics'
and auditors' screenshot sets.

- **Good:** [The Root by day](docs/screenshots/root-landmark-noon.png).
  The strangler fig around a cooling stack, on a sunken round court, works
  as a landmark you can see from nearly every zone.
  [The market lane at night](docs/screenshots/market-lane-night-neon.png)
  delivers "overgrown cyberpunk": lanterns, neon signs, stalls and a
  catwalk overhead. The trench and the alley shrine also have mood.
- **Acceptable:**
  - [The depot at night](docs/screenshots/depot-apron-lit-night.png) now
    has lights, but it is a flat apron of crates.
  - [The overlook](docs/screenshots/overlook-skyline-noon.png) looks onto
    a skyline of tall grey towers with lit windows. That is a wall of
    buildings rather than the "silhouette skyline, a few hundred triangles"
    of design.md section 6.
  - Also in the folder:
    [alley vines at noon](docs/screenshots/alley-leaf-vines-noon.png),
    [the Root at night](docs/screenshots/root-landmark-night.png),
    [the market at noon](docs/screenshots/market-lane-noon.png) and
    [the skyline billboard at night](docs/screenshots/overlook-skyline-billboard-night.png).
- **Weak:**
  - Night is a lavender "blue hour", not a dark neon night. It is only
    about 13% darker than noon by mean brightness (critic-look).
  - Noon is bright and pastel, not the "dim even at noon" of D11
    (audit-design).
  - A darker night was tested and works for the market and the Root. It
    was not committed because it breaks D11's "not a bright-to-dark swing"
    and its colormap test. That is your call (questions.md, look).
- **Known blemishes** (reported by the critics, not fixed):
  - Oversized fruit in the roof garden and oversized trench leaves.
  - The yard stairs read as a pale block.
  - The camera passes into foliage, awnings and pipe runs, because they
    have no collision.
  - The preview sheets show magenta "faults" on correct double-sided
    panels (see (e)).

## (d) What is verified and what is not

**Verified** (run and read, by whom):

- `npm test`: 674 of 674 pass (me, at the end; also every auditor).
  Five sampled historical commits each passed their own suite
  (audit-verification and audit-simplicity, ten commits in total).
- A cold `npm run bake` succeeds. The output is byte-identical across two
  cold bakes (all 348 files). The cache never served a stale result in
  four controlled edits (audit-bake).
- Prediction is exact on the real Sump: a crowded server world (40 others)
  and a lone client world stayed bit-identical over 30 seeded walks of
  60 s, and replays after held inputs landed exactly on the server state in
  30 of 30 runs (audit-netcode). The coverage is ground floors only
  (y -2 to 1). A second walk set covered the catwalk, roof, ramps and
  trench (critic-play).
- Every landmark (48 named points) can be reached by walking from the
  spawns, and no reachable cell is a dead end. This was a physics flood
  fill on the baked collision mesh (critic-play), confirmed after the
  polish pass by a waypoint walker over nine routes (audit-design).
- Browser: 2 to 6 headless Firefox clients see each other at exact
  positions with 0 corrections, glError 0 and no page errors. Production
  serving works, and the missing-level fallback works (several auditors).
- The development proxy path works with the ports moved
  (audit-verification).
- Memory stays flat over 4,500 simulated joins and leaves
  (audit-client, Node only).

**Not verified by anyone:**

- Frame rate or GPU time on the reference i5-1155G7 / Iris Xe. All GPU
  numbers come from a different, shared laptop (Core Ultra 5 225U).
- Pointer lock, mouse look, Esc while moving, and alt-tab. A headless
  browser cannot do these.
- How it feels to move: speed, camera, snagging.
- `podman build` of the Containerfile. No image has been built since the
  bake was added to it.
- `npm run dev` on its real ports 8787 and 5173.
- Chromium and Safari. Only Firefox and Node were checked for exactness.
- The server tick with 200 real sockets, on a quiet machine.
- Any commit between the ten that were sampled: "every commit passes
  `npm test`" is unproven for about 310 of them. In wave 3, thirteen
  branches were merged in 5 minutes.

## (e) Known defects and risks, most serious first

1. **The server cannot hold 200 players on this level.**
   - critic-cost measured a mean tick of 55 to 64 ms against the 33 ms
     budget, with in-process bots and no sockets. At 50 players it was
     about 10 ms.
   - The "serialise once per broadcast" change has landed since then, but
     nobody re-measured.
   - Physics on the Sump costs about 5 times the flat floor per player
     (audit-netcode). Bots that push into walls cost about 4 times as much
     as bots that walk freely.
   - design.md D13 says "design for 200, fall back to 50".
2. **Nothing in `npm test` walks on real baked geometry** (audit-netcode),
   and nothing in `npm test` or `npm run bake` checks reachability on the
   built scene (audit-design, A5). A later fragment could block a route or
   break exactness without any test failing. The walkers and flood fills
   the auditors used live in /tmp and were not committed.
3. **The production build ships 18 MB of bake by-products**
   (audit-bake and audit-simplicity; I confirmed `sump.variants.json` is
   14,151,473 bytes):
   - the 14 MB variant cache;
   - 117 preview PNGs;
   - per-asset reports and meshes.

   The cause is that the bake writes everything under `public/`. The same
   directory is the sandbox's only writable area, so asset code can place
   any file on the production site.
4. **The bake sandbox is partial** (A8). An asset module can read
   `process.env` (115 variables) and reach the network: audit-bake made a
   probe asset fetch from a local listener. `npm test` and the
   Containerfile import every asset with no sandbox at all. The authors
   are language models, so this matters.
5. **A rebuild under a running server breaks new pages.** The server keeps
   the level it loaded at startup, while the page loads the new file from
   disk. audit-netcode reproduced this: 32 corrections in 7 s, with a red
   "LEVEL MISMATCH" shown.
6. **No reconnect.** A restarted server leaves open pages predicting
   offline forever, showing "disconnected". The welcome has no protocol
   or build version (audit-netcode).
7. **Reconcile tolerates 1 mm and ignores velocity**, although the
   simulation is now bit-exact. On the Sump, 327 differing states were
   accepted, and 14 velocity-only divergences were corrected late
   (audit-netcode).
8. **Dynamic resolution has two cheap defects** (audit-client):
   - At 144 Hz it holds 28.8 FPS for good, below the 30 FPS floor,
     because `SLOW_FRAME_MS` is 36.
   - The canvas is upscaled bilinearly, which smears the dither that
     defines the look. The fix is one line of CSS.
9. **Vertex cost is about a third to a half of the GPU frame, and nothing
   culls** (audit-client and critic-cost). Each frame shades about 877,000
   non-indexed vertices, each with 4 colormap fetches. The Sump is at
   97.5% of the 300,000-triangle budget.
10. **The authoring signals agents are told to trust are noisy.**
    - Magenta "faults" appear on 13 correct asset sheets, because a
      double-sided panel ties in depth with its own back face.
    - `closed: false` shows on 55 of 108 assets, purely because of thin
      geometry.
    - Agents learned to ignore both signals (audit-bake, and every zone
      author's friction list).
11. **Duplicated and dead content.**
    - Two golf-cart designs stand in the depot.
    - Two kei trucks exist; `depot/kei-truck` is never placed.
    - There are three benches and two vine curtains.
    - A thin-box helper is written six times.
    - The shared kit (`kit/shell`, `kit/catwalk`, `kit/low-wall`) was
      built for authors and then never used.
    - `assets/props/_stub.js` is dead.
12. **The halo cap is full.** The runtime shows exactly 256 halos, which is
    `MAX_HALOS`, so which lamps glow depends on ordering. Two critic fixes
    changed the halo range from 80 m to 110 m three minutes apart.
13. **The Containerfile has no `.containerignore`.** `COPY . .` sends the
    host's `node_modules`, `.git` and every `.claude/worktrees` copy. It
    uses `npm install` rather than `npm ci`, and it bakes without the
    sandbox flags (I confirmed all three by reading the file).
14. **The documentation has drifted.**
    - handoff.md describes the 2026-12-04 session.
    - design.md Q11 is listed as open, but the code settled it.
    - docs/authoring.md section 7 names directories that do not exist
      (`housing/`, `lane/`).
    - CLAUDE.md quotes about 20 s for tests and about 40 s for a cold
      bake. The measured times are 34 to 88 s and 46 to 91 s, depending
      on load.
15. **One unexplained 1.0 m correction** happened under heavy load, and it
    did not reproduce in 7 reruns (audit-verification). It is probably
    timing near the court's 1 m level change, but that is not proven.

## (f) Decisions agents made without you (confirm or veto)

Each one is a single line. Details and recommendations are in
questions.md.

1. Q10 closed by an agent: player colours are 16 palette entries handed
   out by the server.
2. Q11 settled in code but still listed as open: a new server opens at day
   fraction 0.1 (morning), not noon.
3. Every railing collides: overlook, catwalks, R1 and R2. No fall is
   possible anywhere, although section 6 says falls are allowed.
4. D9 changed: there is no coarse 50 cm collision pass. Collision is each
   asset's own mesh or its explicit `collisionTree`.
5. Spawn facing was added to the wire (`feat(netcode)!`, 0f7b202), so the
   ring of spawns faces the Root.
6. The great roots collide only within 7.5 m of the axis, so the court is
   walkable on the south diagonals.
7. The footbridge is exempt from the 6 m clearance rule (the
   "underpass"), and catwalk clearance is measured to the deck, giving a
   5.75 m true gap.
8. The alley is 4 m between walls, not 3.5 m.
9. Raised planting beds were added to the grove and the depot.
10. The plaza origin is the Root's centre. +X is west and north is +Z.
11. The overlook gained a gondola, a 12 x 4 m billboard, a stepped cliff
    and lit skyline towers (about 8,000 triangles).
12. Halos skip lights farther than 110 m, and the cap stays at 256.
13. `src/prod.js` gzips in the app, with no size cap and no reverse proxy
    assumed.
14. Chunks are drawn nearest the plaza's middle first. Nothing culls yet.
15. D16: positions stay 32-bit floats. D4: 5 of the 32 light bands are
    used.
16. The bake cache key hashes all of `src/bake/`, so one comment there
    re-bakes the world (61 to 91 s).
17. The flat floor is a loud fallback when no level is baked; production
    does not refuse to start.
18. The level identity is a 32-bit FNV-1a hash of the collision mesh only.
19. The `?debug` hooks ship in production builds.
20. Benches collide as a 0.9 m block you cannot sit on. The trench pipes
    are standable at 0.65 m.
21. Tree trunks collide as a 0.5 m post. All other foliage, and all thin
    geometry, never collide.
22. The greybox test for props changed from "same count as the blockout"
    to "every blockout prop placed at its position and yaw".
23. Ramp ownership: R1 goes to zone K and R2 to zone B3.
24. Avatars: clips switch with no cross-fade, the parts are meshed soft
    (1,364 triangles), and a figure that is backing up turns to face its
    direction of travel.
25. Dynamic resolution is a single control, with a 30 s wait after an
    undone step up.
26. Commit types `perf`, `build` and `chore` were used. CLAUDE.md lists
    five types. Integrators put wiring into merge commits.
27. Round things are polygon prisms (24 sides for the court, 16 for the
    stack), and the court slab stops at y = -2.
28. The market lane is painted one-way, and 3 of 12 stalls are shut.

## (g) How the run itself went

**Timeline** (local time, from the workflow journals and `git log`):

| Phase | Start | End | Agents |
|---|---|---|---|
| Harness and wave 1 (profiler, bake, preview, controller), then integrate, 3 reviews, fix | 00:10 | 11:09 | 10 |
| Side modules (dual contouring, simplification, thin, rig, colormap, blockout), each built and then attacked by a break-and-fix agent | 09:06 | 10:09 | 12 |
| Wave 2 (mesher, scene, collision, shader, avatar, blockout), break-and-fix, integrate, 7 reviews, fix | 11:14 | 14:12 | 23 |
| Wave 3: kit, 13 zone and look builds, 13 zone critiques, assembly, 3 critics, polish, 6 audits, this report | 14:16 | 17:35 | 39 |

In total, 84 agents were launched. The run took about 17.5 hours of wall
clock, of which only about 9.5 were working time.

**The stall.**
- The first agent (the harness) issued a shell command at 00:28 that ran
  two screenshot jobs in the background.
- Its result came back at 08:33, after 8 hours and 5 minutes.
- Nothing else ran in the meantime: there are no commits between 00:06 and
  09:04.
- The transcript shows only the wait, and the orchestrator records it as a
  permission prompt.
- Lesson: one blocked prompt in a serial first step stalls everything
  behind it. Commands that may prompt should not sit on the critical path
  of an unattended run, and a step that waits for more than a few minutes
  should be noticed.

**What the parallel structure did well.**
- Thirteen zone branches were written at the same time on one shared
  layout and merged with no conflicts. Each zone owned its own asset group
  and scene fragment, which is what made that possible.
- The build-then-break pairing caught real defects before they were
  merged, for example:
  - The colormap had no night light; that led to D22, the moon.
  - The capsule's yaw was not restored on rewind (fixed in the shared
    step).
  - An idle player on a rim cycled between two heights 1 mm apart.
  - A 0.4 m ledge was climbable at glancing angles.
  - The mesher left a bump at a ramp's toe.
- The netcode guarantees survived 322 commits of unrelated work: the
  acceptance tests were not weakened (audit-netcode).

**What it did badly.**
- **Duplication.** One-group-per-agent produced parallel copies of carts,
  benches, plant helpers and box helpers, and the shared kit went unused.
- **Shared scratch space.** At least six workers report that another
  worker overwrote their helper script in the shared scratchpad. One of
  them started a server on another worker's port because of it.
- **The permission guard** refused compound shell commands and heredocs,
  which cost time in nearly every zone.
- **Merge discipline.** Thirteen merges landed in five minutes, with
  `npm test` after each but no Sump bake between them.
- **Critics' fixes churned.** They ran in parallel on overlapping files,
  and the halo range changed from 80 m to 110 m three minutes apart.
- **Test time** grew from about 3 s to 34 to 88 s, and the documentation
  of it did not keep up.
- **Bake time is hard to judge on a shared machine.** Measured bake times
  swung 3 to 4 times with machine load, so the 10 s per-asset budget could
  not be judged.

**What the review passes caught after assembly.**
- critic-play: the great roots walled off the court's treads; the camera
  ended inside a stall's awning; the trench had invisible pipe ledges.
- critic-look: night was a blue hour; the skyline was a solid wall;
  spawn yaw was ignored, so half the ring faced away from the landmark;
  the building vines were green boxes.
- critic-cost: the plaza was drawn back to front; 87 of the 256 halos
  went to the distant skyline; nothing was compressed; 200 players
  overran the tick.
- The polish pass acted on all of these except the darker night and
  frustum culling.

**Next time:**
1. Before fanning out, give one owner the shared vocabulary: props versus
   zone assets, plant helpers, railings, and a thin box.
2. Give each worker a private scratch directory.
3. Merge one branch at a time, with a Sump bake between merges.
4. Run critics one after another, or on disjoint files.
5. Make one agent responsible for handoff.md and design.md section 10.
6. Commit the walkers and flood fills the critics wrote, as checks.
7. Reserve one task for the reference machine, because nothing else can
   replace that measurement.
8. Keep anything that can prompt for permission off the first, serial
   step.

## (h) Refactoring candidates, best value for the risk first

| # | Change | Value | Risk |
|---|---|---|---|
| 1 | Write the variant cache, previews and reports outside `public/` (for example `.bake/`), and narrow the sandbox's write flag to the game files. | High: removes 18 MB from production, and asset code can no longer write files that ship to the site. | Low |
| 2 | Make `prod.js` serve `/baked/scenes/<LEVEL_NAME>.*` from the bytes the server loaded. | High: a rebuild under a running server can no longer cause a mismatch. | Low |
| 3 | Make reconcile compare all six numbers exactly (`===`). | Medium: no more hidden divergence. | Low, a few lines; confirm with the jitter acceptance tests. |
| 4 | Add `image-rendering: pixelated` on the canvas, and set `SLOW_FRAME_MS` to 34. | Medium | Very low |
| 5 | Commit a small waypoint walker over the baked collision mesh as a post-bake check (routes and landmarks), plus a test-yard walk inside `npm test`. | High: a later fragment cannot silently break a route. | Low |
| 6 | Delete the dead code: `props/_stub.js`, `depot/kei-truck`, `CROWN_FROM`, the duplicate `enclose()`. | Low | Trivial |
| 7 | One `thinBox(min, max)` and one `DEG` in `src/bake/thin.js`, replacing six copies. The scene hash proves the change alters nothing. | Medium | Low |
| 8 | One design per duplicated prop (cart, kei truck, bench, pallet stack), re-exported from `props/`. | Medium | Low; needs your eye. |
| 9 | Preview: a front face wins a depth tie. Report the solid and thin parts separately. | Medium: magenta and `closed` mean something again. | Low |
| 10 | Docs pass: prune design.md to decision, rationale and one "as built" paragraph each; rewrite or retire handoff.md; correct the CLAUDE.md timings; one asset contract (docs/authoring.md). | Medium | None |
| 11 | Add a `.containerignore`, use `npm ci`, and take the sandbox flags from one place. | Medium | Low; needs one `podman build`. |
| 12 | Split the bake cache key into a mesher key and a picture/report key. | Medium: a comment no longer costs a 60 to 90 s re-bake. | Medium: the current rule cannot go wrong. |

**Do not do yet:**
- Restructuring `simplifyPlanar` or `meshTree`. They are well tested and
  documented with measurements, and churn costs more than it gains.
- Anything in `shared/movement.js` or the per-tick order.
- Unifying the position and camera vocabularies across the scene, blockout
  and fragment formats. Fix the words in docs/authoring.md first.
- Porting the blockout checker to the baked mesh before you decide what the
  blockout is for.
- Frustum culling before the reference machine shows the vertex cost.

## (i) Ten-minute manual checklist

On the reference laptop if possible: `npm run build`, then
`PORT=8081 node src/prod.js`, then open `http://localhost:8081/`.

1. **Frame rate (3 min).** Press P. Stand at the court and in the market
   lane for about a minute each. Note FPS, the resolution step, and the
   fans. Repeat at night with `?set=timeOfDay:fixed,dayFraction:0.75`.
2. **Mouse (1 min).** Click to lock the pointer and look around. Is
   0.005 rad per pixel too fast? Check the pitch limits. Hold W and press
   Esc: the player must stop and the cursor must be released.
3. **Movement (2 min).**
   - Walk from the court up the steps, then up R1 to the catwalk, over the
     footbridge, through the alley and up to the garden.
   - Watch for snagging, judder on steps, and the camera clipping into
     foliage.
   - Decide whether 10 m/s feels right (D21).
4. **Two windows (1 min).** Open a second window. The other figure should
   glide, the HUD's corrections should stay at 0, R should respawn, and
   alt-tab while holding W should stop the player.
5. **Look (1 min).** Judge the night (too pastel?) and noon (too bright?),
   whether the skyline reads as a wall, and whether you can find your way
   from the court to each zone.
6. **Throttling (1 min).** In DevTools, choose Fast 3G and watch the size
   of the corrections.
7. **Leftovers (1 min).** Run `podman build -t nonzero-prod .` once, and
   `npm run dev` once on its real ports.

## (j) Suggested next steps

1. Run the checklist above, then fill design.md section 9 on the reference
   machine. The next performance work depends on that measurement.
2. Answer the ten marked questions in questions.md, especially the crowd
   target, night, the railings and D21.
3. Do refactors 1 to 5 from (h). They are small and close the real risks.
4. Measure the server again at 50, 100 and 200 players after the
   serialise-once change. Then decide on a player cap and on the binary
   state format with interest management.
5. Resolve the duplicates and agree a shared-asset rule before any more
   content is written.
6. Prune design.md and retire handoff.md, so the next run starts from
   documents that are true.
