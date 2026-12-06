# Overnight report: the second run (2026-12-06)

A briefing for the maintainer on branch `overnight/2`. design.md D23 to
D31 hold the full "as implemented" notes; this is the summary and the
list of things to check or decide. Delete this file when you are done
with it, as you did with the last one.

## (a) State in five lines

1. All nine requests are built on `overnight/2` (72 commits on top of `main`, four of them merges). **Not pushed**; `main` is untouched.
2. `npm test` passes, 752 of 752 (105 s on a loaded machine); the bit-exact netcode tests still have `largestMismatch === 0`.
3. `npm run bake`: the Sump is 297 080 triangles to draw (budget 300 000) and 15 098 to collide with; `npm run build` works and the built game runs (screenshot at night, no page errors).
4. The wire format changed (jump, skin, emotes, ball): rebuild server and clients together.
5. The biggest open question is a level one, not a code one: props beside railings let a jump chain over them (D23).

## (b) The nine requests

| # | Request | State | What to try, where |
|---|---|---|---|
| 1 | Space jumps, too low to leave the catwalk | **Done** | Space. Feet rise 0.6 m, 0.67 s in the air (`JUMP_SPEED` 3.6 m/s, `src/shared/constants.js`). No jump from the floor clears a 1.1 m railing, but see defect 1. |
| 2 | Remove fake players and the avatars switch; grain is Bayer only | **Done** | Profiler (P): `fakePlayers` and `avatars` are gone; `grain` is on/off for the 4x4 Bayer dither. |
| 3 | New controls: darker night, edge grime, plant glow, layered noise | **Done**, plus a height-grime switch | Profiler: `nightDarkness`, `edgeGrime` + `edgeGrimeWidth`, `heightGrime`, `plantGlow`, `worldNoiseLayers` (design.md D25). Each is a `#define` that compiles out when off. |
| 4 | Suits and fedoras, player colour on the suit, more natural, Superhot-like | **Done** | 1 072-triangle faceted figure, suit and hat in the player colour, a skin tone per player (9 tones). `public/baked/avatar/avatar.png` after a bake. |
| 5 | 1 waves, 2 does push-ups | **Done** | Keys 1 and 2 (digit row or keypad), only while standing still. Others see it. Not in the on-screen help line (index.html). |
| 6 | Put every unused asset in the map | **Done** | `scenes/sump/extras.js`: kiosk at the market's south end, kei truck by the depot, a lock-up shop, a maintenance gallery, the demo lamp, cable and two boulders on the overlook. |
| 7 | Climbable ladders; the Root's ladder leads to a server room | **Done** | From the catwalk balcony, face the Root's ladder and hold W. Also the alley's ladder (to nowhere: you hang at the top) and the roof garden's rain tank. |
| 8 | A soccer ball players collide with | **Done** | It rests on the court floor in front of a spawn. Run into it. Server-only physics; it never blocks you. |
| 9 | A robot driving the square road round the Root | **Done** | The street cleaner on the service lane, about 105 s a lap. Visual only: players and the ball pass through it. |

## (c) Verified, and not

Verified (by running something):

- `npm test`, 752/752, at the final commit (this session).
- `npm run bake` and `npm run build` (this session); the bake's scene checks pass, including the three ladders.
- The built game on port 8861 at night with night darkness 0.6, plant glow 0.5 and layered noise 0.6: no page errors, `glError` 0, no level mismatch, the ball and the robot drawn, the figure in suit and hat (this session, one screenshot).
- Jump height, airtime and the 72-direction wall tests, on boxes and meshes (net stream). No jump from the floor clears any Sump railing: 0 of 8 540 runs on the overlook (critics, `scripts/walk.mjs`).
- Ladders: climbing up and down the Root's ladder into the server room and back, the alley ladder, the tank ladder, on the baked Sump with the server's code (`scripts/walk.mjs`), and in the game with two headless browsers.
- Prediction stays exact with jumping, climbing and the ball: the character, prediction and acceptance tests, plus a test that a 12 s game with the ball kicked about gives the same player states, bit for bit, as a world without the ball.
- Emotes seen from a second client (wave and push-ups); the local path in a headless client via the debug script letters `1`/`2`.
- Each look control by screenshot at night (look stream and critics).

Not verified by anyone:

- **A human pressing the keys.** Space, 1, 2 and W on a ladder were never pressed by a person; headless browsers use scripted input.
- How jumping, climbing and kicking *feel* with real latency.
- Frame cost on the reference laptop; the frame-time numbers come from headless Firefox capped at 60 Hz with no GPU timer.
- The drawing cost of a big crowd with the new figure (the fake players that measured it are gone; use real or headless clients).
- The ball under many players at once (cost measured, behaviour not); a player landing on the ball from a jump.
- Jitter on a real network on a ladder or in a jump (only ideal-link acceptance scenarios have them).

## (d) Known defects, most serious first

1. **Railings can be crossed by chaining jumps from props beside them** (design.md D23, "the railings of the baked Sump, played"). A prop 0.5 to 0.9 m tall near a railing (the overlook's bollards, benches, boulders, planters, ramp fences) is a step; from it the next jump lands on the 0.1 m top of the railing and over. Thousands of runs on the overlook (4 203 over) and the roof garden (1 122 over). Over the overlook is a respawn, over the catwalk or garden a drop. Nobody is trapped. Three options are in D23; "accept it" holds until you choose.
2. **The server misses its tick budget at about 100 players**: 25.8 ms mean, 34 ms p95, 42.7 ms max against 33 ms (design.md section 9). The cost is players pushing against walls. Plan for about 60 a server (`DEFAULT`).
3. **Corrections with zero mismatch.** The client now also corrects when the server's velocity differs at the acknowledged tick. In headless runs a fresh client often shows 1 to 4 corrections with `largestMismatch` 0 (this session: 4), and a climber 2 to 21 (at most 0.2 m). Replays in Node showed identical states, and the server counted as many held (late) inputs: start-up timing of a headless browser, not divergence. Watch the HUD's corrections in a real browser.
4. **A jump under a low ceiling sticks the head to it** for about 0.3 s before falling (deterministic, so prediction is fine).
5. **A ball reset** (it fell off the plaza) shows as the ball falling for up to 0.1 s and then jumping to its spot. A ball that stops somewhere unreachable stays until the server restarts.
6. **Edge grime costs about 0.35 s of load** on the Sump (it is on by default) and draws a few faint false lines across the court floor where planar simplification leaves T-junctions (accepted in D25).
7. Look blemishes: `skin.ivory` and `skin.cream` look nearly the same; a lime suit can show a lime jacket over khaki trousers in some light (the four light bands); on a `player.black` suit the black tie disappears.
8. Small: a falling player who pushes into a wall's top edge can hang there until they let go (Rapier, older than the jump); a jump at a ladder's foot is caught by the ladder and the player hangs; the on-screen help line does not mention 1 and 2.

## (e) Decisions agents made alone (`DEFAULT`s) to confirm or veto

Full reasons are under each decision in design.md.

- **Jump (D23):** `JUMP_SPEED` 3.6 m/s (0.60 m peak). Three movement rules beyond the spec (no ground check while rising, no auto-step in the air, a rising move that rides up a steep edge is redone straight up); the real reach is 0.95 m, not 0.75. Holding Space does not repeat. The railing question above: accept, raise the railings' collision, or move props away.
- **Prediction:** the client corrects on a velocity difference, not only a position difference.
- **Look (D24, D25):** `edgeGrime` and `heightGrime` default **on**; `nightDarkness`, `plantGlow`, `worldNoiseLayers` default 0 (you pick values; they become defaults later). A crease is a fold of 30 degrees or more (not "no coplanar neighbour", which drew every bush as a wireframe). Night darkness also darkens the sky and fog, and leaves neon alone. Plants are 23 palette entries (leaf, moss, lichen, algae, vine, fern, grass families).
- **Figure (D26):** shirt white, tie, hat band and shoes black, brim in the suit colour; 9 skin tones (the Monk scale minus its second step), drawn at random by the server.
- **Emotes (D27):** ignored while moving; any non-zero velocity ends one; the figure keeps its facing during an emote; 0.25 s rate limit; a relayed emote waits up to 0.5 s for the remote to stand still; late joiners see an emote under way.
- **Ladders (D28):** climb speed 3 m/s; the bottom 0.25 m counts as floor and only W while facing the ladder starts a climb; A and D move along it and let go off its side; Space on a ladder does nothing; over the top, W carries you level onto the floor; `nowhere: true` marks the alley's ladder; you get on at the top by backing off the edge.
- **Server room (D29):** the door is chamfered, not rounded (the mesher bakes chamfers exactly); the floor is dark boards; a player on the 0.5 m ledge can walk round the stack.
- **Ball (D30):** 0.4 m contact margin and a cylinder "foot" on each player on the server (without them players walked through or over the ball); speed capped at 18 m/s; `ball-spot` at (0, -1, 7); the wire also carries spin and an `air` flag; "leaves the plaza" is only the fall rule.
- **Robot (D31):** 2 m rounded corners, 1.5 m/s straights, 0.5 m/s in turns; halos fade within 4 m of the camera (all halos, not just the robot's).
- **Crowd:** plan for about 60 players a server.
- **CLAUDE.md was not edited by this close-out** (agents may not change it on their own authority). Out of date there: the per-tick contract does not mention the jump (`jump` is a one-shot flag held inputs clear, like `reset`; no ground check and no auto-step while rising), the reconcile rule now compares velocity, the wire format paragraph lacks `jump`, `skin` and the roster's emote, the test list lacks `ball`, `movers`, `walk`, `avatars`, `remote-players`, `thin` and the acceptance scenarios with jumps, a ladder and the ball, `npm test` takes about 105 s under load (it says about 20 s), and the Sump is 297 080 / 15 098 triangles.

## (f) Measured numbers

| What | Number | Where from |
|---|---|---|
| Server tick, 20 / 50 / 100 players (mean, p95) | 5.4 / 8.8, 13.6 / 20.7, 25.8 / 34.0 ms (budget 33) | design.md section 9 |
| `world.step()` with ball and feet, 20 players | about 0.12 ms of a 5 ms tick | D30 |
| Sump triangles to draw / collide | 297 080 / 15 098 (was 292 000 / 13 000) | `npm run bake`, this session |
| Figure | 1 072 triangles (was 1 364) | D26 |
| Robot + ball | 1 558 + 116 triangles, 3 draw calls | D31 |
| World load in the browser | under 1.2 s after the page's load event on localhost (11 MB level mesh), of which edge grime's creases are about 0.35 s | this session; D25 |
| Frame, headless, every look control off vs on | 16.7 vs 17.1 ms (vsync-capped, weak evidence) | D25 |
| Jump | peak 0.6006 m, 20 ticks in the air, reach 0.95 m | D23 |
| `npm test` | 752 tests, 105 s (load average 3 to 4) | this session |
| Bake | warm 3 s; a cold bake was not timed tonight | this session |

## (g) A 10-minute manual checklist

`npm run build`, then `PORT=8080 node src/prod.js`, and open two browser windows on it.

1. **Jump at a railing** (2 min): walk up to the overlook railing (south) and the catwalk railing; jump at them from the floor. You should never go over. Then hop onto a bench or bollard next to the overlook railing and jump again: you probably will go over. That is defect 1; decide.
2. **The ladder to the server room** (2 min): walk to the catwalk balcony on the Root's north side, face the ladder, hold W. You climb to a white door and step into the room. Look round (the camera is pulled in, as agreed). Walk back to the sill and hold S to climb down.
3. **Emotes with two windows** (1 min): stand still, press 1 in one window; the other window should see the wave. Press 2: push-ups. Move: it stops for both.
4. **The five sliders at night** (2 min): press P; set `timeOfDay` to fixed and `dayFraction` to 0.75. Move `nightDarkness`, `plantGlow`, `worldNoiseLayers`, `edgeGrimeWidth`, and toggle `edgeGrime` and `heightGrime`. Note the values you like; they become defaults.
5. **The ball with two windows** (2 min): find it on the court floor near a spawn, run into it from one window, watch from the other. Note whether the kick feels late (about 0.1 s is expected).
6. **The robot** (1 min): walk out to the service lane round the plaza; the street cleaner drives it with an amber beacon. It should be in the same place in both windows.

Watch the HUD's `corrections` throughout; a few at start-up are defect 3, steady growth is not.

## (h) How the run went

- About 4.5 hours of commits (01:56 to 06:30). Four streams on worktrees, each a builder followed by an agent told to break its work: `net` (jump, ladders, ball physics), `av` (figure, skin, emotes, climb clip), `look` (removals, controls), `world` (server room, ladder data, extras, ball and robot meshes and route). The breakers found and fixed real defects: a jump up a ramp stalled in mid-air; W held up a ladder threw the climber 4 m past the top; players ran over a ball they chased; a relayed emote was cancelled at once; the alley's ladder would have stopped the bake.
- Merges into `overnight/2`: look and world merged with no conflicts recorded; av conflicted with look only over fake-player remnants in comments and docs; net conflicted in `protocol.js`, `input.js`, `players.js`, `main.js`, `greybox.js`, design.md, CLAUDE.md and authoring.md (the jump flag beside the emote message, the skin beside the foot, two copies of `ladders`), all resolved keeping both sides. Then an integration pass drew the ball and the robot and wired the climb clip, and critics played and measured the merged game (the railings, the tick by player count, a climber who let go sideways could jump in mid-air, late joiners missing emotes, night darkness leaving the sky bright).
- No stall was reported by the agents tonight; this close-out cannot see the harness's own timings.
- Clean-up: the four worktrees `.worktrees/net`, `av`, `look`, `world` had HEADs contained in `overnight/2` (1bd83f8, 8a11be0, 760bcbb, 86b1fc6); they were removed and their `ov2/*` branches deleted. There was no `.claude/worktrees/`. Branches left: `main` and `overnight/2`. Agents' scratch files are under `/tmp` (outside the repository).
