# Handoff: after the second overnight run (2026-12-06)

Written for the next working session on this repository: a new Claude Code
session with no memory of the previous one, plus the maintainer. It holds
what the other documents do not: where things stand, what the maintainer
wants next, how they like to work, what is waiting for their decision, and
the loose ends left on this machine.

Earlier handoffs: `git show 8f42f81:handoff.md` (after the first overnight
run) and the one it names (the netcode rework of 2026-12-04).

## 1. What to read, and in what order

| File | What it is | When to read it |
|---|---|---|
| `CLAUDE.md` | Standing guidance, the architecture, the traps. Loaded automatically. Parts of its map are out of date after the second run; `overnight-report.md` lists which. | Always |
| `overnight-report.md` | The briefing on the second overnight run (D23 to D31): what was built, what was verified, known defects, decisions agents made alone, numbers, a 10-minute manual checklist. | First, before the morning review |
| `design.md` | The design record: decisions D1 to D31 (D23 to D31 are the second run's, each with "As implemented (2026-12-06)" notes), amendments A1 to A8, the plaza layout (section 6), measured costs (section 9), change log (section 11). | When a change touches a decision |
| `questions.md` | 195 open questions from the first run, in eight groups. Some are answered by D23 to D31. | Before proposing any design change |
| `docs/authoring.md`, `docs/bake.md`, `docs/looking.md`, `docs/profiler.md` | Manuals for writing assets, the bake, seeing results (now with `scripts/walk.mjs`), and measuring. | When working in that area |

The first run's report was deleted on purpose; `git show
8f42f81:overnight-report.md` prints it. Claims in a report marked
"verified" were run by the agent named; treat the rest as leads to check.

## 2. Where things stand

- The checkout is on branch `overnight/2`, which holds the whole second
  run on top of `main`. **It is not pushed**, and `main` was not touched.
  `main` and `origin/main` are still at `8f42f81`.
- The run's worktrees (`.worktrees/net`, `av`, `look`, `world`) and their
  `ov2/*` branches were removed at the end of the run where their HEAD was
  contained in `overnight/2`; `overnight-report.md` section (h) says which.
- `npm test`: 752 of 752 pass at the end of the run, in 105 s with the
  machine's load average about 3 to 4 (CLAUDE.md still says about 20 s).
- `npm run bake`: the Sump is 297 080 triangles to draw (budget 300 000)
  and 15 098 to collide with; 3 ladders. `npm run build` works.
- Wire format changed several times (`feat(netcode)!`): a staging server
  and its clients must be rebuilt together.
- What runs: `npm run build`, then `PORT=<port> node src/prod.js`, serves
  the Sump with jumping, three climbable ladders, the server room, the
  soccer ball, the street-cleaner robot, suited figures with emotes, and
  the new look controls in the profiler (P).

## 3. What the maintainer wants next

Their plan in their own words was to "refine the core before adding
content". The second run did their nine requests; what is left is theirs:

1. Play `overnight/2` (the report's section (g) is a 10-minute checklist),
   then decide whether to merge it into `main` and push.
2. The decisions in the report's section (e), most of all the railings
   (D23: props beside a railing let a jump chain over it) and the values
   for the new sliders (night darkness, plant glow, layered noise), which
   become defaults in a later session (D25).
3. Bring CLAUDE.md's map in line (the report lists the lines).
4. Profile the server's wall-push path: 100 players miss the 33 ms tick
   budget at p95 (design.md section 9), and the plan is about 60 a server.

## 4. How the maintainer works

These are preferences they stated. The first two are also saved in Claude
Code's memory for this project.

- **Involve them in design decisions.** They asked to be "involved
  heavily": ask questions with concrete options and trade-offs, plan before
  writing code, and record each decision in `design.md` with its rejected
  alternatives. Anything decided for them is marked `DEFAULT` there so they
  can veto it. This is about design; routine implementation needs no
  question.
- **Simple and robust beats long and brittle.** "I really like having
  simple, robust code over brittle and long code and refactoring comes with
  time." Prefer the smaller change, delete what is dead, add no abstraction
  ahead of need.
- **Fast beats pretty.** "I would prefer a style that runs extremely fast
  over one that is supposed to look interesting." They want the measured
  cost of each trade-off, which is why the profiler and the compile-time
  feature switches exist.
- **They are a programmer, not a game developer.** Write for the vocabulary
  of a four-year CS degree, and explain game-specific terms once.
- **All assets are code written by language models.** That is the reason
  for the SDF asset modules, the preview sheets and `docs/authoring.md`.
- The target machine is an i5-1155G7 (Iris Xe) at 30 FPS. The crowd target
  is 200 players, and they said dropping to 50 is "perfectly fine" if 200
  proves difficult.

Rules for working here, beyond CLAUDE.md:

- Commit and push only when asked. The one push so far was asked for.
- Do not touch `jaxlo.md` (the maintainer's own notes, gitignored) or the
  contents of `.claude/`.
- Stop servers by PID, never by name: the maintainer's own Firefox and Node
  processes may be running.
- The maintainer's email address and project details stay out of requests
  to outside services.
- The permission mode is "auto"; bypass is not available on this
  installation. Compound shell commands and heredocs are sometimes refused,
  so keep commands simple.

## 5. Waiting for the maintainer's decision

The second run's agent-made decisions are in `overnight-report.md`
section (e) and marked `DEFAULT` under D23 to D31. The first run's 28 are
in `git show 8f42f81:overnight-report.md` section (f), and `questions.md`
has a recommendation for most. The ones that change the most if reversed:

| Decision | State | Where |
|---|---|---|
| Players pass through each other (D20) | Decided by the assistant, never confirmed. It is what keeps prediction exact in a crowd. | questions C2, design.md Q6 |
| Crowd target: 200 or 50 | Measured 2026-12-06: 100 players are 25.8 ms mean, 34 ms p95 against a 33 ms tick; plan about 60 a server (`DEFAULT`) | design.md section 9, E2 `[TOP]` |
| How dark night is | D11's "not a bright-to-dark swing" is reopened (D25): the `nightDarkness` slider, default 0, waits for the maintainer to pick a value. | D25, A1 |
| Railings are solid everywhere | No jump from the floor clears one, but a prop 0.5 to 0.9 m tall beside a railing lets a jump chain over it (thousands of runs on the overlook and roof garden). Three options are written out; "accept it" holds until decided. | D23, B1 `[TOP]` |
| Movement speed 10 m/s (D21) | The plaza is crossed in 9 s; the revisit trigger has fired | C1 `[TOP]` |
| Player colours: 16 palette entries from the server | Closed by an agent, `DEFAULT` | A16, design.md Q10 |
| No coarse collision pass; each asset's own mesh collides (D9 changed) | As built | report (f) 4 |
| Spawn facing on the wire | Landed as `feat(netcode)!`, `0f7b202` | report (f) 5 |
| A new server opens at day fraction 0.1 | As built; design.md still lists Q11 as open | D18 |
| Dynamic resolution on displays of 45 Hz or less | Open | E5, design.md Q7 |

## 6. Verified, and not

The report's section (d) has the full lists. In short:

- The second run's lists are in `overnight-report.md` section (c). The
  first run's, in short:
- Verified by agents: the tests; a deterministic bake; bit-exact prediction
  on the real Sump with 40 other players on the server; every landmark
  reachable on foot; 2 to 6 headless Firefox clients with 0 corrections.
- Never verified by anyone: the reference laptop; pointer lock and mouse
  look; how movement feels; `podman build` of the Containerfile since the
  bake joined it; `npm run dev` on its real ports; Chromium and Safari; 200
  real sockets.
- All GPU numbers so far come from this development machine (Core Ultra 5
  225U), with the frame rate capped at 60 Hz and no GPU timer available in
  headless Firefox. They say nothing about the reference laptop.

Two things to tell anyone who deploys:

- Restart the server after every build. It keeps the level it loaded at
  startup while the page fetches the new file, which shows as a red
  `LEVEL MISMATCH` and constant corrections (defect 5).
- The build output carries about 18 MB of bake by-products, 14 MB of it one
  cache file (defect 3).

## 7. Loose ends on this machine

- **Worktrees can come back.** A workflow that isolates its agents creates
  worktrees under `.claude/worktrees/` and a `worktree-wf_*` branch for
  each, and leaves the ones that changed something. The overnight run left
  44 (914 MB); a "stage all" in the editor then staged them as submodule
  links. Remove them when a run ends (`git worktree remove <path>`, then
  delete the branch), after checking each HEAD is merged. `.claude/` is
  untracked and not in `.gitignore`; adding `.claude/worktrees/` there
  would stop the staging, and is the maintainer's call. The second run
  used `.worktrees/` instead (also untracked); see the report, section
  (h), for what was removed.
- **A stale reference to an old handoff:** the last paragraph of
  `docs/looking.md` cites "handoff.md section 7", the manual checks of
  2026-12-04, which only an older handoff in the git history holds.
  The current checklist is `overnight-report.md` section (g).
- **A walker is now committed:** `scripts/walk.mjs` (docs/looking.md,
  "Walking in Node") walks one player over the baked level with the
  server's code. The first run's refactor 5 asked for it.

## 8. Running agents here: what the overnight runs taught

The first run used 84 agents in four workflows over about 17.5 hours, of
which about 9.5 were working time (`git show 8f42f81:overnight-report.md`,
section (g)). The second ran about 4.5 hours of commits (01:56 to 06:30)
in four streams of builder and breaker pairs on worktrees, then an
integration pass, critics and this close-out; `overnight-report.md`
section (h) has the account. Streams that shared files (the input
message, `greybox.js`, design.md) conflicted at merge, as predicted, and
were resolved by hand.

- A permission prompt in the first, serial step stalled the run for eight
  hours. Keep anything that can prompt off the critical path of an
  unattended run.
- Parallel workers need disjoint files. One asset group and one scene
  fragment per worker merged thirteen branches without a conflict.
- They also need a shared vocabulary first, or they duplicate: the run left
  two golf carts, two kei trucks, three benches and six copies of one
  helper, and the shared kit went unused.
- Give each worker its own scratch directory and its own port. Six workers
  had files overwritten in a shared one.
- Pairing each builder with an agent told to break its work found the real
  defects, including the netcode one (capsule yaw not restored on rewind).
- Run critics one after another or on disjoint files. Two changed the same
  constant three minutes apart.
- The maintainer asked for Opus subagents on 2026-12-05 because the usage
  limit for the session's model was 80% spent. That was for that day. Ask
  before assuming it still holds.
- Agents can see their work: `scripts/shot.mjs` drives headless Firefox,
  and `scripts/look.mjs` draws a box of a scene or one asset
  (`docs/looking.md`). Judge anything visual by opening the picture.

## 9. Environment

- Fedora Linux, bash, Node v22.23.1, Firefox 161, Podman installed. Fourteen
  cores, Core Ultra 5 225U with integrated graphics. The 2026-12-04 session
  ran on Windows; its notes about Git Bash and CRLF no longer apply.
- Node 22's permission model cannot restrict the network, which is why the
  bake sandbox (A8) is partial.
- `npm run dev` binds 8787 and 5173, and `npm run prod` defaults to 8080.
  For anything scripted, build and run `PORT=<port> node src/prod.js`.
- `public/baked/`, `dist/` and `node_modules/` are gitignored. A fresh
  clone needs `npm ci` and `npm run bake` (or `npm run build`, which
  bakes) before the game has a level; without one both sides fall back to
  the flat floor and say so loudly.
- A cold bake takes 45 to 90 s depending on load, a warm one under a
  second. Editing anything under `src/bake/`, even a comment, makes the
  next bake cold.
