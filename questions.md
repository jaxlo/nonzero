# Open questions from the overnight run (2026-12-05)

These are every question the run's 84 agents left for you, with duplicates
merged and the ones the run itself answered removed. They come from the
reports of the builders, the break-and-fix agents, the reviewers, the zone
authors, the critics and the auditors, plus design.md section 10 and
handoff.md. Each entry gives the question, one line of context, and a
recommendation where the evidence supports one. "Rec." means
recommendation. overnight-report.md (deleted; `git show 8f42f81:overnight-report.md`) has the
narrative.

**The ten most consequential questions** are marked **[TOP]**. In order:
- E1 (reference machine) and E2 (crowd target);
- A1 (night);
- B1 (railings);
- C1 (speed);
- F1 (bake output in production) and F2 (sandbox);
- G1 (reachability check) and F7 (shared assets);
- H1 (next milestone).

Groups:
- [A. Look and art direction](#a-look-and-art-direction)
- [B. Level design](#b-level-design)
- [C. Movement and camera](#c-movement-and-camera)
- [D. Netcode](#d-netcode)
- [E. Performance](#e-performance)
- [F. Asset pipeline and LLM authoring](#f-asset-pipeline-and-llm-authoring)
- [G. Tooling and process](#g-tooling-and-process)
- [H. Product direction](#h-product-direction)

---

## A. Look and art direction

- **A1 [TOP]. How dark should night be?**
  - Context: night is a lavender "blue hour", only about 13% darker than
    noon (lit 0.68, shade 0.45 in MOODS). D11 ("not a bright-to-dark
    swing") and its colormap test block anything darker. A critic tried
    lit 0.46 and shade 0.27: the market and the Root became a real neon
    night, but the depot and the overlook went black. Both now have
    lights of their own.
  - Rec.: loosen D11 and its test to about lit 0.5 and shade 0.3, then
    look at the depot and the overlook again.
- **A2. Should noon be "dim even at noon", as D11 says?**
  - Context: noon reads bright and pastel (audit-design).
  - Rec.: judge it by eye. If it should be dimmer, lower the day keyframe,
    not the night.
- **A3. Is the faint green-yellow noon cast (smog and plants) the one you
  want?**
  - Context: dawn is peach, dusk pink-magenta, night cyan. It was tuned by
    an agent and never reviewed.
- **A4. Skyline: a dark silhouette with lit windows, or lit towers with
  distant neon?**
  - Context: section 6 says "silhouette skyline, a few hundred triangles".
    It is now 854 triangles of separate lit towers, with a 12 x 4 m
    magenta billboard on the gondola.
  - Rec.: keep the separate towers, drop the far neon, darken them.
- **A5. Keep the overlook additions made by agents?**
  - Context: the gondola, the billboard, the stepped retaining cliff with
    green terraces, and the lit skyline add about 8,000 triangles. None of
    them is in section 6. From the promenade the cliff cannot be seen;
    from R1 and the catwalk it can.
- **A6. Is a fog density of 0.012 right for a 90 m plaza?**
  - Context: almost nothing is visible beyond 140 m, so the skyline has to
    stand 120 to 150 m out. From the 100 m overview the plaza is mostly
    fog.
  - Rec.: keep it until A1 is decided. Fog and night read together.
- **A7. Should fog thin toward the south, or should the skyline get a
  "distant" material that fogs less?**
  - Context: the overlook view needs scenery far away. Rec.: neither yet;
    try a lower, closer skyline first.
- **A8. Below the horizon: should the fog get darker toward the depth when
  seen from above (current), or be lighter haze?**
  - Context: from above, the plaza reads as standing over a pit.
- **A9. Halo cap: raise MAX_HALOS, rank lights by gameplay importance, or
  accept it?**
  - Context: the Sump has 1,093 emissive clusters. The cap keeps exactly
    256, so many lamps under 1.57 m radius get no halo, and which ones do
    depends on ordering.
  - Rec.: rank by distance from the plaza centre and log once when the cap
    truncates. Raise the cap only after measuring.
- **A10. Should the halo range (110 m from the origin) be a per-scene
  setting?**
  - Rec.: yes, a field in the scene file. It changed from 80 m to 110 m
    within three minutes during the critics' pass.
- **A11. Should lamps get fake pools of light (a faint emissive ground
  decal)?**
  - Context: it keeps the one-light model of D1 and D22, but it looks like
    local light. Rec.: defer until A1 is settled.
- **A12. Should the palette gain a material that glows only at night?**
  - Context: lanterns, the roller-door gap, the greenhouse pane and the
    bollards glow at noon too. This needs a time-of-day term in the
    shader. Rec.: not now.
- **A13. May plants glow (bioluminescent fungus or flowers) at night?**
  - Context: foliage is dark silhouettes at night. Using `neon.*` for
    plants muddles the palette. Rec.: if yes, add one entry such as
    `fungus.glow`.
- **A14. Which palette additions do you want?**
  - Requested by authors:
    - a puddle or wet-paving colour that reads at noon (`asphalt.wet` is
      a black hole);
    - a pale paper or poster white;
    - `glass.grow` (pale violet that does not glow);
    - a dim neon back-glow for sign plates;
    - rope;
    - leaf litter;
    - a dark groove or recess colour;
    - a faded red for old warning bands.
  - Rec.: add puddle, paper and the dim neon. The rest can wait.
- **A15. Is the 0.5 m moss checker the look you want for ground growth, or
  should moss be irregular?**
- **A16. Confirm Q10 as built: player colours are 16 palette entries
  handed out by the server.**
  - Context: an agent closed Q10 and design.md lists it beside the
    questions you closed. The wire still carries `#rrggbb`. Rec.: confirm;
    it fixed the clashing saturated colours.
- **A17. Should figures get the world's per-face tone variation?**
  - Context: it was left off by the look worker.
- **A18. When a figure backs up, should it turn and run toward the camera
  (current), or keep facing the camera's way and play the run backwards?**
  - Context: there is no backward clip, and strafing slides.
- **A19. Avatar mesh: soft bevelled boxes (1,364 triangles) or sharp boxes
  (about 180)?**
  - Context: 200 figures at 1,364 add 273,000 triangles. The bevel is
    barely visible from 8 m. Rec.: decide after E1. If vertices cost on
    the reference machine, go sharp.
- **A20. Keep 5 light bands out of the 32-row colormap (D4)?**
  - Rec.: keep the 32-row table. It costs nothing, and the band count is
    one constant.
- **A21. Scale the canvas with `image-rendering: pixelated`?**
  - Context: dynamic resolution blurs the dither. If yes, should the scale
    steps be limited to ones that give whole pixels (1, 0.5)? Rec.: yes to
    pixelated, and check 0.85 and 0.7 by eye before restricting steps.
- **A22. Should the field of view drop from 75 degrees vertical to about
  60?**
  - Context: posts and figures at the frame edges lean about 20 degrees.
- **A23. Should the sky show where the light is (a brighter patch, or a
  sun or moon disc)?**
  - Context: today the sky is a gradient by elevation only.
- **A24. Should neon be exempt from fog?**
  - Context: today it fades with distance like everything else.
- **A25. Should the yard shrine lose its red neon outline, so the lantern
  stays "a single strong light"?**
- **A26. Hab block sign: keep the made-up vertical glyphs, or use a real
  name in neon letters?**
- **A27. Are the magenta back faces of the skyline towers on the scene
  sheet intended (one-sided backdrops)?**
  - Rec.: yes, but give the bake an explicit "backdrop" flag so the sheet
    does not call it a fault.
- **A28. Should every round thing in the Sump be a polygon prism (the
  court has 24 sides, the stack 16) as a house rule?**
  - Rec.: yes. It suits the flat-colour look and is cheaper.
- **A29. Are the oversized roof-garden fruit, flower caps and trench
  leaves acceptable?**
  - Context: critic-look flagged them and the polish pass left them. Rec.:
    shrink them; it is cheap.
- **A30. Should the dark cap on the depot shed stay, or should wall-east
  take the contrast?**
- **A31. Should the moon tilt differently from the sun, so night lights
  different faces from day?**
  - Context: the moon sits opposite a sun that leans south, so the same
    south faces are lit at noon and at midnight.

## B. Level design

- **B1 [TOP]. Should railings stop the player, or may players fall?**
  - Context: every railing collides as a 1.1 m wall: the overlook, the
    catwalks, R1 and R2. No fall is possible anywhere (critic-play and
    audit-design). Section 6 says falls from the catwalk and off the
    overlook are "allowed and harmless".
  - Rec.: keep them solid. It is simpler and safer, the respawn still
    exists, and section 6 should be amended to say so.
- **B2. The great roots now collide only within 7.5 m of the axis and are
  walkable humps beyond. Is that what you want?**
  - Context: before, they walled off the court's south diagonals. Now they
    no longer frame the spawn with a wall.
- **B3. Trench rim: a low kerb (under 0.3 m), or the unguarded drop you
  have now?**
  - Context: players can drop in anywhere. Zone SO also asked for a kerb
    on the north lip.
- **B4. Trench pipes: should players be able to stand on them (now at the
  drawn top, 0.65 m), or should their collision go?**
  - Context: without the box the camera and players clip into the pipes.
    Rec.: keep it.
- **B5. Does "nothing stands under the footbridge" allow pipes along the
  walls beneath it?**
- **B6. Confirm two clearance rules as built.**
  - The footbridge "underpass" is exempt from the 6 m clearance rule.
  - Catwalk clearance is measured to the deck, which gives a true gap of
    5.75 m.
- **B7. Is the blockout still the source of truth?**
  - Context: `scenes/sump.blockout.js`, its 663-line checker and the SVG
    tool check the plan, not the baked level, and fragments have replaced
    most of the plan.
  - Rec.: freeze it as the historical plan, and check reachability on the
    baked collision mesh instead (G1).
- **B8. Accept the blockout's agent-chosen measurements as the layout of
  record?**
  - Context: the alley is 4 m between walls, not 3.5 m; the court has 4
    risers of 0.25 m; the catwalk is 2.5 m wide; 12 m side walls close
    every view but the south.
- **B9. Keep the raised planting beds in the grove and the depot?**
  - Context: an agent added them to fill 90 m of width and to break
    sightlines.
- **B10. R1 is 21.8 degrees and R2 is 26.6 degrees. Is that steep for a
  ramp? Should they be lengthened or drawn as stairs?**
- **B11. Should an east catwalk arm close the +6 m level into a true
  ring?**
  - Context: today the loop closes over the roof garden and R2.
- **B12. Spawns: are 12 fixed points on an 8 m ring enough for a crowd?**
  - Context: with no player collision, several players can stand on one
    point. Should the server use round-robin, or a small spread? Rec.:
    round-robin; a spread risks spawning someone inside a prop.
- **B13. Is the Root "visible from every zone" if, from the pocket yard,
  only the game camera sees the crown over the 8 m wall?**
- **B14. R2's foot ends facing yard-wall-east 2 m away. Is the forced turn
  intended?**
- **B15. Who builds the railings on the podium roof edges, B3 or G?**
  - Context: nobody has, so those edges are open drops.
- **B16. Should the greenhouse be enterable?**
  - Context: it is a closed box now. It would need more room than 5 x 4 m
    for the camera.
- **B17. How should the roof-garden wedge slot be fixed?**
  - Context: a player can hover in a fall state there, with vy growing to
    -107 m/s. Rec.: close it in the level (Q8's rule) and clamp vy (C6).
- **B18. Should the promenade get a viewing bay that sticks out past the
  edge?**
  - Context: the terraces under the overlook railing cannot be seen while
    standing on the promenade.
- **B19. Should the service lane be painted one-way (an arbitrary agent
  choice) or two-way?**
- **B20. Should the depot stay sparse ("low clutter to weave through"), or
  get more clutter?**
- **B21. May thin, non-colliding wall dressing stand up to 0.25 m inside a
  lane whose edge is a wall?**
  - Context: vines and brackets do. The alternative is to pull the lane
    volumes 0.25 m off the walls.
- **B22. Should building collision boxes keep the blockout heights (40, 20
  and 28 m) for camera collision, although the drawn buildings are
  lower?**
- **B23. The ladder sits at x = 1, inside the alley lane, as the brief
  said. Move it to x = 1.75 in the side strip?**
- **B24. Garden terraces are 0.5 to 1 m deep because the props planters
  fill the prop areas. Move the planters so the terraces can be 2 m deep,
  as briefed?**
- **B25. Is a court slab bottom at y = -2 (not -4) acceptable for every
  ground piece whose underside nobody sees?**
- **B26. Catwalk trusses hang down to 4.75 m over the market gap and the
  trench (thin, no collision). Acceptable?**
- **B27. Is a catwalk portal post on the court's -0.5 m tread at x = 12
  acceptable?**
  - Context: the alternative is a truss spanning from x = 19.5.
- **B28. Should the yard stairs be an open steel flight?**
  - Context: today they are solid down to 5.75 m and read as a pale block
    from the yard.
- **B29. Should B1's full balconies start at 14 m (as built, to stay clear
  of the catwalk) or at 8 m (the brief)?**
- **B30. The bench at (-26.5, 33) is turned 140 degrees toward the Root
  and makes a small pocket against the railing. Keep it?**
- **B31. Should the market keep both M's truck canopy and the props kei
  truck stall, or drop one?**
- **B32. Should the pocket yard keep only its vending machines and one
  amber sign as light, with the podium's west windows off?**

## C. Movement and camera

- **C1 [TOP]. Movement speed (D21): keep 10 m/s, try 7 m/s, or split walk
  and sprint?**
  - Context: D21's revisit trigger ("the plaza is walkable") has fired.
    The site is crossed in 9 s and the court in 3 s. The run clip is a
    sprint that is mostly flight.
  - Rec.: play it at 10 and at 7 m/s and decide by feel. A walk/sprint
    split is the larger change.
- **C2. Confirm Q6/D20: players pass through each other.**
  - Context: it is what makes prediction exact in a crowd, and it is now
    built into the tests. Rec.: confirm.
- **C3. Q8: should levels forbid walkable floor under a ceiling lower than
  the capsule, enforced by a check?**
  - Context: the alternative is to keep hardening the controller.
  - Rec.: make it a level rule, checked on the baked mesh alongside G1.
- **C4. Q9: should the capsule be rotated at all?**
  - Context: yaw has no physical meaning for an upright capsule. Keeping
    yaw as a plain number would remove one collider update per player per
    tick. Rec.: yes, drop the rotation, but only together with other
    netcode work.
- **C5. Is jumping on the roadmap?**
  - Context: it needs an explicit grounded flag in the motion state and
    the wire, a BREAKING change that is cheaper to plan now.
- **C6. Should vertical speed be clamped to a terminal velocity?**
  - Context: it is unbounded today, and -107 m/s was seen in the wedge.
    This is shared code, so it needs a netcode test. Rec.: yes.
- **C7. Should there be less control in the air?**
  - Context: horizontal acceleration is the same in the air as on the
    ground.
- **C8. Should uphill and downhill speed be equal along the slope?**
  - Context: on a 30 degree ramp a player covers about 7.5 m/s uphill and
    10 m/s downhill.
- **C9. Should a player who lands on a 45 to 60 degree slope slide off,
  instead of standing there?**
- **C10. Should docs/authoring.md forbid ledge heights between about 0.35
  and 0.7 m?**
  - Context: in that band a ledge "looks climbable, isn't", and players
    sometimes go briefly airborne on it. Rec.: yes; it needs no netcode
    change.
- **C11. How should the camera stop passing into drawn-only geometry
  (foliage, awnings, thin railings, pipe runs)?**
  - Option 1: a client-only second physics world built from a simplified
    drawn mesh, used only for camera queries. The netcode is unchanged.
  - Option 2: per-asset boxes that block both the camera and players.
  - Rec.: option 2 where it matters (it was done for the kei-truck stall).
    Consider option 1 only if many cases remain.
- **C12. D18 leftover: should the avatar fade or hide when the camera sits
  inside it (back against a wall)?**
  - Rec.: yes, fade it below about 1 m.
- **C13. Mouse sensitivity is 0.005 rad per pixel (about 290 degrees per
  1,000 px). Is that too fast?**
  - Context: untested by a human. Rec.: make it a profiler slider.
- **C14. When the camera is pulled in by a wall, should it re-aim at the
  player?**
  - Context: it keeps the unobstructed camera's view direction, so the
    player sits low in the frame.
- **C15. Should `CHARACTER_SNAP_TOLERANCE` rise from 1 mm to 2 mm?**
  - Context: there is a rare idle height cycle of about 1.04 mm on rims,
    and the downward sweep is off by up to 1.4 mm on edges. It is a shared
    tunable change.
- **C16. Should players spawn on the ground instead of 2 m up?**
  - Context: the spawn drop causes a one-tick correction under load and a
    0.15 s flash of the fall pose.
- **C17. The capsule hovers 2 cm above the ground. Lower the drawn figure
  by that much?**
- **C18. Should docs/authoring.md add a rule for thin dressing within about
  2 m of where the camera rides, like the 6 m roof rule?**
- **C19. Should limbs that reach 0.7 to 0.9 m outside the capsule be
  accepted?**
  - Context: running limbs clip through walls. Rec.: accept.
- **C20. Should the run animation advance by distance travelled rather
  than by time?**
  - Context: the feet would stay matched to the ground while accelerating
    and if the speed changes.

## D. Netcode

- **D1. Should reconcile compare the full six-number state exactly?**
  - Context: it compares position within 1 mm and ignores velocity,
    although the simulation is bit-exact. On the Sump, 327 differing
    states were accepted, and 14 velocity-only divergences were corrected
    late.
  - Rec.: yes, a few lines. Confirm with the jitter acceptance tests.
- **D2. Should `prod.js` serve the level's collision mesh and spawns from
  the bytes the server loaded?**
  - Context: a `npm run build` under a running server makes every new page
    a LEVEL MISMATCH (reproduced). Rec.: yes. It is simpler than watching
    the file.
- **D3. When the socket closes, should the page freeze and say "server
  restarted, reload", or reload itself?**
  - Context: today it predicts offline forever. Rec.: show the message and
    reload after a delay. index.html is no-cache, so a reload also cures
    stale bundles.
- **D4. Should the welcome carry a protocol or build version?**
  - Context: an old bundle against a new server passes the level check and
    still mispredicts. Rec.: yes, one field.
- **D5. Should the server rate-limit messages per socket and cap
  connections?**
  - Context: every ping is answered and every input parsed, and each
    connection costs 80 to 100 microseconds per tick on the Sump. Rec.: a
    token bucket and a total cap, a few lines each.
- **D6. Should the client validate server messages minimally?**
  - Context: a frame whose JSON is `null` throws in `onmessage`. Rec.:
    yes, guard against a non-object.
- **D7. The level hash covers only the collision mesh. Should it also
  cover the spawns, the drawn mesh or the physics constants?**
  - Rec.: no; D4 covers the code. Spawns are server-only data.
- **D8. Should `FALL_RESET_Y` (-20) come from the level?**
  - Context: the Sump's non-walkable geometry reaches y -100. Rec.: yes,
    an explicit kill height in the scene file.
- **D9. On a level mismatch, should the page refuse to play rather than
  keep playing with constant corrections?**
  - Rec.: refuse and offer a reload, once D2 makes mismatches rare.
- **D10. Should production refuse to start without a baked level?**
  - Context: today it falls back to the flat floor with a loud log, which
    is right for development and wrong for a container. Rec.: refuse when
    `NODE_ENV` or a flag says production.
- **D11. Should the client loop wait for the welcome before simulating?**
  - Context: it simulates from the origin first. This was measured
    harmless, but in the Sump the origin is inside the Root. Rec.: yes,
    one line.
- **D12. Should the wire carry the velocity the player tries to move at
  (current; a player pushing into a wall reports 10 m/s) or the velocity
  achieved?**
  - Context: remote animations read it.
- **D13. When a held input coincides with a fall-out respawn, client and
  server can disagree, and the correction is a snapped teleport. Should
  respawns be confirmed by the server?**
- **D14. Should changes to simulation results without a wire change still
  carry `!` and a BREAKING CHANGE footer?**
  - Context: baac8e2 did, e3825d9 did not. Rec.: yes. An old client
    mispredicts against a new server.
- **D15. Is exactness required beyond Firefox and Node?**
  - Context: Chromium and Safari were never tested. They run the same
    WASM, so they should agree, but nobody has checked.
- **D16. When should the binary state format and interest management be
  scheduled?**
  - Context: broadcasting state to 200 players took 41 to 45 ms per round
    before the serialise-once change. Rec.: after re-measuring at 200
    (E2).
- **D17. Should the day's start survive a restart (anchored to wall-clock
  time)?**
  - Context: every restart opens at fraction 0.1.
- **D18. Confirm Q11 as built: a new server opens at day fraction 0.1
  (morning), not noon.**
- **D19. Keep `FIX_INTERNAL_EDGES` on the level's triangle mesh?**
  - Context: it measurably does nothing for the character and makes the
    mesh build about 65% slower. Rec.: drop it until a dynamic body
    exists.
- **D20. Is it worth trying a newer Rapier release?**
  - Context: shape casts are off by up to 1 mm near edges. The rule
    against new dependencies covers upgrades too.
- **D21. Should the auto-step parameters live in one helper?**
  - Context: they are duplicated in `physics.js` and in the redo in
    `movement.js`. Rec.: yes.
- **D22. Should the level collider's identity transform be asserted?**
  - Context: the step check uses witness heights as world heights, which
    is only true because of that transform. Rec.: add a comment and an
    assertion.

## E. Performance

- **E1 [TOP]. Who measures on the reference laptop, with which browser,
  OS, display refresh rate and scaling?**
  - Context: nothing has run on the i5-1155G7 / Iris Xe, and section 9 is
    empty. Chromium exposes the GPU timer without a privileged pref;
    Firefox does not.
  - Rec.: you, with the checklist in overnight-report.md (`git show 8f42f81:overnight-report.md`), in Chromium,
    with the four views the auditors named.
- **E2 [TOP]. What is the crowd target, and should the server refuse
  connections past a cap?**
  - Context: 50 players take about 10 ms of the 33 ms tick. 200 took 55 to
    64 ms before the serialise-once change, which nobody has re-measured
    since. D13 says "design for 200, fall back to 50".
  - Rec.: make 50 official now and cap there. Re-measure 200 on the deploy
    host before raising it.
- **E3. Is 300,000 drawn triangles a hard cap (an error) or a guess?**
  - Context: the Sump uses 292,482. Foliage is 22% of that, and vine
    curtains alone about 27,000.
  - Rec.: keep it as a warning until E1. If it must be cut, cut the vine
    curtains first.
- **E4. Should dynamic resolution aim for 30 FPS (the floor) or for the
  display's own rate?**
  - Context: a 60 Hz panel sits at 30 FPS at full resolution whenever a
    frame costs 17 to 33 ms.
- **E5. Q7 and the 144 Hz defect: should the resolution thresholds count
  refresh intervals instead of milliseconds?**
  - Context: at 144 Hz the controller holds 28.8 FPS for good, and a
    30 Hz display can never step up. Rec.: set `SLOW_FRAME_MS` to 34 now.
    Count intervals if E4 says "display rate".
- **E6. Scale 1 means one render pixel per CSS pixel, and
  `devicePixelRatio` is ignored. Intended?**
  - Context: on a laptop at 125 to 150% OS scaling, the game never renders
    at native resolution.
- **E7. Should design section 2 ("vertices are cheap") be revised, and
  should the 4 colormap fetches per vertex move to the fragment stage or
  to indexed geometry?**
  - Context: vertex work was measured at a third to a half of the GPU
    frame on this machine's iGPU. Rec.: decide after E1.
- **E8. Is chunk culling still the plan?**
  - Context: with the current 16 m chunk boxes, culling would still draw
    84% of the triangles at the median view, because large merged
    triangles make huge boxes. Rec.: measure first. If needed, split
    chunks by height and cap triangle size.
- **E9. Should mesh positions be quantised (for example int16 within
  chunk boxes)?**
  - Context: it would roughly halve the 10.8 MB download and the 14.9 MB
    of GPU vertex data (D16).
- **E10. Should Rapier's WASM be a separate `.wasm` file?**
  - Context: it is 2.7 MB of base64 inside the 3.4 MB bundle; a separate
    file allows streaming compile and is about 25% smaller.
- **E11. Can `AVATAR_CAPACITY` drop from 1,024 to about 256, with the
  1,000-figure stress test opt-in?**
  - Context: every frame uploads all 1,024 slots. Rec.: yes, or upload
    only the used range.
- **E12. Should distant figures get a cheaper level of detail?**
  - Context: the capsule fallback is a wireframe.
- **E13. Should the overlap check in `movement.js` run only when a move
  rose?**
  - Context: it runs on every move to catch a 0.01% auto-step mistake,
    costing about 6 to 10% of the move.
- **E14. Should the scene's collision be meshed as one union, removing
  buried surfaces?**
  - Context: critic-cost found collision cost is local to where players
    jam. Rec.: not yet.
- **E15. Should halos below some strength, or beyond some distance, be
  skipped?**
  - Context: they cost the same at noon (strength 0.25) as at night.
- **E16. Should there be a scripted benchmark that writes JSON?**
  - Context: a fixed camera path plus the feature sweep, as D15 planned,
    so that section 9 can be refilled per commit. Rec.: yes, after E1.
- **E17. Should the client handle `webglcontextlost`?**
  - Context: iGPU laptops lose the context on driver resets and sleep, and
    the page goes black.
- **E18. Will production sit behind a compressing reverse proxy?**
  - Context: `prod.js` now gzips in the app, with no size cap, and reads
    the whole file before checking the ETag.
- **E19. Which triangle budget applies to foliage and props, which own no
  zone?**
  - Context: foliage is about 65,000 and props about 32,000, against a
    30,000 per-zone aim.
- **E20. Should the JS copies of the world's vertex arrays be released
  after upload?**
  - Context: about 15 MB of heap.

## F. Asset pipeline and LLM authoring

- **F1 [TOP]. Should the bake's previews, reports and variant cache move
  out of `public/`?**
  - Context: `dist/` and the container ship 18 MB that the game never
    fetches. That includes the 14 MB `sump.variants.json`, which anyone
    can download.
  - Rec.: yes, to a gitignored `.bake/`. Narrow the sandbox's write flag
    to the game files at the same time.
- **F2 [TOP]. How far should the bake sandbox go (A8)?**
  - Context: asset code (written by models) can read `process.env` and
    reach the network (a probe proved it). `npm test` and the Containerfile
    run every asset with no sandbox at all. Node 22 cannot close the
    network.
  - Rec.: bake with an empty environment (`env -i`), use one source for
    the flags everywhere, and freeze the palette. Bake in a networkless
    container if models will author unattended again.
- **F3. Split the cache key into a mesher key and a picture/report key?**
  - Context: a comment in `rig.js` or a palette colour change re-bakes the
    world, which takes 61 to 91 s. Rec.: yes, but keep "hash everything"
    within the mesher key.
- **F4. Should the scene stage reuse the per-asset meshes (one shared
  variant cache)?**
  - Context: a cold bake meshes every asset twice, and sharing would
    roughly halve it.
- **F5. Add `--allow-worker` so the bake can use the 14 cores?**
  - Rec.: no. A single thread is simpler; do F4 first.
- **F6. Fix the two noisy signals?**
  - Preview: a front face should win a depth tie, so double-sided panels
    are not magenta.
  - Report: give `closed` and `signedVolume` for the solid only, and count
    thin geometry separately.
  - Context: 13 sheets show magenta on correct panels, and 55 of 108
    assets show `closed: false`, so agents learned to ignore both. Rec.:
    yes.
- **F7 [TOP]. Should there be a shared asset group (say `common/`) with
  one owner, so parallel authors stop writing duplicates?**
  - Context: there are two golf-cart designs in one depot, two kei trucks,
    three benches, two vine curtains, three plant helpers and six box
    helpers, and the kit went unused.
  - Rec.: yes. Zone authors may use it but not redefine what it offers.
- **F8. Which design of each duplicate should stay?**
  - golf-cart: depot or props?
  - kei-truck: props (placed) or depot (unplaced)?
  - bench, pallet stack and vine curtain likewise.
  - Rec.: keep the placed or richer one, have `props/<kind>.js`
    re-export it, and delete the other.
- **F9. Should `depot/kei-truck.js` and `props/_stub.js` be deleted?**
  - Rec.: yes. Neither is used.
- **F10. Keep or cut the unused kit and demo assets?**
  - Context: `kit/shell`, `kit/catwalk` and `kit/low-wall` are placed
    nowhere, and neither are the ten test-yard and demo assets in the Sump.
  - Rec.: keep what the test yard places, and cut the rest of the kit
    unless you want it as a library.
- **F11. Which thin primitives should `src/bake/thin.js` gain?**
  - Candidates: a box (min, max), a polygon or fan, a single-sided decal,
    and "a quad facing direction d".
  - Rec.: the box and the polygon first. That is six copies and several
    hand-written triangle lists.
- **F12. Should `PALETTE` be frozen, so one asset cannot change another's
  colours during a bake?**
  - Rec.: yes, one line.
- **F13. Should seeded asset code use one random stream per part?**
  - Context: today, editing one draw re-rolls everything drawn after it.
    Rec.: yes, as the convention for new code.
- **F14. Keep `custom()` and `scale()` in `sdf.js`?**
  - Context: no asset uses either. `custom()` alone justifies the
    "cacheable" plumbing through four modules. Rec.: remove both, about 60
    lines.
- **F15. The scene file carries 48 named points, 52 camera views and chunk
  runs that nothing reads at runtime. Use them or stop emitting them?**
  - Rec.: use the camera views from `shot.mjs` (`--view <name>`); keep
    the chunks for culling.
- **F16. Which document is the asset contract?**
  - Rec.: docs/authoring.md. The headers of `bake.mjs` and `asset.js`
    should become pointers.
- **F17. Should docs/authoring.md section 7 be generated from the code or
  trimmed?**
  - Context: it names directories that do not exist (`housing/`,
    `lane/`), and its worked example 2 is stale. Rec.: trim it to a
    pointer.
- **F18. Should one vocabulary be fixed now for positions and cameras?**
  - Context: positions are spelled `at`, `position`, `centre` and
    `{x,y,z}`. Cameras are yaw plus pitch in one place and a target in
    another. Rec.: fix the words in the docs now and migrate later.
- **F19. Should the thin-feature warning skip parts that are unioned into
  a bigger solid?**
  - Context: it fires on flush bands and inlays, and authors thicken parts
    to silence it. The lamp-post warning prints on every bake. Rec.: yes,
    and fix or suppress the lamp post.
- **F20. Should the bake check that no fragment triangle enters a lane
  volume?**
  - Context: authors proved this by hand with throwaway scripts. A
    `look --lanes` overlay was also requested.
- **F21. Should the bake print triangles per fragment?**
  - Rec.: yes; several authors wrote scripts for it.
- **F22. Should `look.mjs` be able to aim its 3/4 view, and should
  `--collision` work with `--asset`?**
- **F23. Should the default scene sheet be cropped to the walkable area?**
  - Context: the skyline and cliff stretch its bounds to about 300 m, so
    the plaza is a small patch.
- **F24. Should a bad report fail the bake?**
  - Context: open, inside-out or floating geometry. Rec.: not until F6
    makes the signals trustworthy.
- **F25. Should a scene declare its intended extent, so a mistyped
  placement at x = 400 fails?**
- **F26. Should zone K publish the catwalk's railing height and its post
  and beam positions in docs/authoring.md?**
  - Context: other zones hang cables and signs from them by guessing.
- **F27. Should an asset be able to declare itself wall-mounted
  (single-sided backs expected)?**
- **F28. Should a subtraction be able to paint the surface it cuts?**
  - Context: today a cut keeps the base's material, which forces an
    awkward "core solid" idiom.
- **F29. Add `"engines": { "node": ">=22.13" }` to `package.json`?**
  - Context: the bake's `--permission` flag needs it. This is metadata,
    not a dependency. Rec.: yes.
- **F30. Should a test guard the `buildAsset` hash contract?**
  - Context: every field `meshAsset` reads must be in the hash, but only a
    comment enforces it. Rec.: yes.
- **F31. Who plants planters and beds: props, foliage, or the zone that
  owns them?**
  - Rec.: one owner, the foliage group.
- **F32. Should wall dressing in shared alleys belong to the building's
  owner?**
  - Context: A1P hung pipes on B12's walls.
- **F33. Should puddles and floor finishes laid over another zone's floor
  belong to the floor owner?**
- **F34. Should `assets/` allow a helper directory that watch mode sees?**
  - Context: helpers live in `_parts.js` files; a flat `.js` file in
    `assets/` is treated as an asset.
- **F35. Is radians-and-metres JavaScript still the right authoring
  language for models, given what the run showed?**
  - Context: the code is readable, but it is "scene graphs written as
    coordinate literals", tuned by looking at pictures.

## G. Tooling and process

- **G1 [TOP]. Should a walk-and-reach check on the built level become part
  of the pipeline?**
  - Context: nothing in `npm test` or `npm run bake` walks on baked
    geometry. The critics' flood fill and the auditors' walkers live in
    /tmp.
  - Rec.: commit a small waypoint walker over the baked collision mesh as
    a post-bake script, covering routes, landmarks and crowd-versus-lone
    exactness. Add a test-yard version inside `npm test`.
- **G2. `npm test` now takes 34 to 88 s. Split it?**
  - Context: CLAUDE.md says about 20 s, and one demo-asset bake test took
    62 s. Rec.: add a `test:fast` without the bake tests, and correct the
    timings.
- **G3. Should `npm test` bake the Sump?**
  - Context: it would add about 40 s, and a broken plaza currently passes
    `npm test`. Rec.: no; use G1's post-bake script.
- **G4. Should CLAUDE.md be cut back to rules and pointers?**
  - Context: it is read in full by every agent on every task.
- **G5. Should handoff.md be rewritten or retired?**
  - Context: it describes the 2026-12-04 session and contradicts
    docs/looking.md. Rec.: retire it; design.md and the commit log carry
    the history.
- **G6. Should design.md be pruned to decision, rationale, one "as built"
  paragraph and a revisit trigger each, with agent choices tagged
  `DEFAULT`?**
  - Context: it grew from 779 to 1,305 lines with 5 deleted. Rec.: yes,
    one docs pass.
- **G7. Keep docs/screenshots (3.5 MB of PNGs) in git?**
  - Rec.: keep a handful and replace rather than add.
- **G8. Should `shot.mjs` exit non-zero when the page logged errors?**
- **G9. What should `shot.mjs` gain?**
  - Candidates: `--pref` (or always enable the GPU timer in its throwaway
    profile), `--view <name>`, `--eval`, and a hold-open multi-shot mode.
  - Rec.: the GPU timer pref and `--view`.
- **G10. Should a debug `spawn=` URL parameter let scripted checks start
  from a chosen spawn?**
  - Context: every zone worker rewrote `sump.json` in a dist copy to do
    this. Rec.: yes, debug-only, on the server.
- **G11. Should `WS_PORT` and the Vite proxy target read an environment
  variable, so dev can run on any port?**
- **G12. Should `npm run dev` bake first, and should the dev server reload
  when the level file changes?**
- **G13. Should the Containerfile gain a `.containerignore`, use `npm ci`,
  and bake with the sandbox flags?**
  - Rec.: yes, then run one `podman build` by hand.
- **G14. Should `.gitignore` list `node_modules` without the slash (so
  worktree symlinks are ignored) and `.claude/`?**
  - Context: five workers asked.
- **G15. Add `perf`, `build` and `chore` to CLAUDE.md's commit types?**
  - Context: they were used.
- **G16. May integrators put wiring into merge commits, or must anything
  beyond conflict resolution be its own commit?**
- **G17. What is the rule for one correction in a screenshot run under
  load?**
  - Rec.: rerun it alone, as CLAUDE.md says, and only then call it a bug.
- **G18. Should the `?debug` hooks be stripped from production builds?**
  - Context: they only drive the user's own player through inputs the
    server already validates.
- **G19. Is an opt-in browser smoke test (`npm run test:browser`)
  wanted?**
- **G20. For the next unattended run: what should change?**
  - Context: the run lost 8 hours to a permission prompt and suffered
    overwritten scratch scripts, 13 merges in 5 minutes, and critics
    cancelling each other.
  - Rec.:
    - private scratch directories;
    - serial merges with a Sump bake between them;
    - critics run in sequence;
    - one owner of shared vocabulary and of design.md section 10;
    - nothing that can prompt on the first serial step.
- **G21. Should the permission guard be loosened for heredocs and compound
  commands inside a worktree?**
  - Context: nearly every zone author lost time to it.
- **G22. Which forms of commands does the guard accept?**
  - Context: authors asked for this to be documented in CLAUDE.md, if the
    guard stays.
- **G23. Should the profiler panel's settings persist across reloads?**
- **G24. Should the profiler panel's controls give up keyboard focus after
  a change?**
  - Context: pressing A with the select focused may change it.
- **G25. Should the HUD count fake players separately ("1 (+200
  fake)")?**

## H. Product direction

- **H1 [TOP]. What is the next milestone?**
  - Option 1: measure and tune on the reference machine.
  - Option 2: scale the netcode to 200.
  - Option 3: more content.
  - Option 4: social features.
  - Context: content grew tenfold overnight. Performance and the crowd are
    unmeasured where it counts.
  - Rec.: option 1, then option 2, before any more content.
- **H2. Is nonzero still first a readable netcode reference, or now a hub
  world?**
  - Context: the runtime grew from about 2.7k to 6.8k lines, the bake and
    content to about 18k, and the tests to 11.8k. The answer decides how
    much bake complexity the project should carry.
- **H3. What should players be able to do besides walk?**
  - Context: jumping (C5), sitting on benches (benches are solid blocks
    today), emotes, chat.
- **H4. Will there be more than one level?**
  - Context: a level picker would bring back the `name` option removed
    from level loading, and more scene files to keep in step.
- **H5. How far should player customisation go beyond 16 palette
  colours?**
- **H6. What is the deployment target: one container, one server, a
  reverse proxy?**
  - Context: this decides E18, D10 and the player cap.
- **H7. Should unattended overnight runs stay the main way content is
  made?**
  - Context: they produced a full plaza in about 3 hours, along with
    duplicates and drifted docs. A human pass is needed after each.
- **H8. Is a 46 to 91 s cold bake and a 1 to 8 s warm bake acceptable for
  iteration?**
  - Context: this decides how urgent F3 and F4 are.
- **H9. Should the Sump stay "overgrown cyberpunk" at its current density,
  or become sparser?**
  - Context: it is at 97.5% of the triangle budget, and critics found A1
    and P visually noisy.
- **H10. Is the 20-minute day right for a social space?**
  - Context: D11 calls the district neon-lit "at all hours". Should night
    last longer than day?
