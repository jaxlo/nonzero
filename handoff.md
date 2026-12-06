# Handoff: after the overnight build (2026-12-06)

Written for the next working session on this repository: a new Claude Code
session with no memory of the previous one, plus the maintainer. It holds
what the other documents do not: where things stand, what the maintainer
wants next, how they like to work, what is waiting for their decision, and
the loose ends left on this machine.

The previous handoff described the netcode rework of 2026-12-04. It is
superseded; `git show 8f42f81:handoff.md` prints it.

## 1. What to read, and in what order

| File | What it is | When to read it |
|---|---|---|
| `CLAUDE.md` | Standing guidance, the architecture, the traps. Loaded automatically. | Always |
| `overnight-report.md` (deleted 2026-12-06; `git show 8f42f81:overnight-report.md`) | The briefing on the first overnight run: 15 known defects, 28 decisions agents made alone, 12 ranked refactors, a manual checklist. | When a defect or refactor number is cited |
| `questions.md` | 195 open questions in eight groups (A look, B level, C movement, D netcode, E performance, F pipeline, G tooling, H product). Ten are marked `[TOP]`. | Before proposing any design change |
| `design.md` | The design record: decisions D1 to D22, amendments A1 to A8, the plaza layout (section 6), open questions (section 10), change log (section 11). | When a change touches a decision |
| `docs/authoring.md`, `docs/bake.md`, `docs/looking.md`, `docs/profiler.md` | Manuals for writing assets, the bake, seeing results, and measuring. | When working in that area |

The report was written by an agent at the end of the run. Its claims marked
"verified" were run by the agent named; treat the rest as leads to check,
not as facts.

## 2. Where things stand

- `main` and `origin/main` are both at `8f42f81`. The maintainer asked for
  the push on 2026-12-05; it was a fast-forward of the 322 commits of the
  overnight run's branch, `overnight/integration`. Nothing else has been
  pushed.
- `main` is the only local branch and the only worktree. The run's 74
  other branches and 44 worktrees were removed on 2026-12-06 at the
  maintainer's request, after checking that every one was contained in
  `main`. `origin/dev` still exists on GitHub from the 2026-12-04 session
  and is also contained in `main`.
- The checkout is on `main`. Ask the maintainer whether new work goes on a
  branch or straight onto `main`.
- (Superseded 2026-12-06: the maintainer's answers are recorded in
  design.md's change log and D23 to D31, and the report was deleted.)
  The maintainer wrote their answers into `overnight-report.md`
  itself (for example "Not enough of a problem to deliberately fix" after
  three of the known blemishes). `git diff overnight-report.md` shows them
  until they are committed. Read them as decisions.
- `npm test`: 674 of 674 pass, in about 35 s on a quiet machine (CLAUDE.md
  still says about 20 s). Run at `8f42f81`.
- What runs: `npm run build`, then `PORT=<port> node src/prod.js`, serves
  the Sump (the plaza, `LEVEL_NAME = 'sump'`) with the day and night cycle,
  halos and animated figures. `docs/screenshots/` has eight pictures.
- This file was rewritten after `8f42f81`. If `git status` shows it
  modified, it has not been committed yet.
- The maintainer is trying the game on a staging server built from GitHub
  `main`. Whatever they report from it (frame rate, mouse look, how movement
  feels, how night looks) is the first human observation of this game and
  is recorded nowhere yet. Ask for it, and write it down: frame times go in
  design.md section 9, which is empty.

## 3. What the maintainer wants next

In their words: address the overnight report, and make additional changes,
"some code removal for functionality no longer needed". They will say which
functionality; do not guess. The report's own removal list (section (h),
items 6 to 8, and defect 11) covers only dead and duplicated code, which is
a different thing.

A reasonable order, to propose and not to assume:

1. Hear the staging results and the answers to the `[TOP]` questions.
2. The removals the maintainer names.
3. Refactors 1 to 5 of the report's section (h). They are small and close
   real risks: bake by-products out of `public/`, the server serving the
   level bytes it loaded, exact reconcile, the two dynamic-resolution
   defects, and a committed walker over the baked level.
4. Re-measure the server tick at 50, 100 and 200 players. The 200-player
   target failed (55 to 64 ms against 33 ms) before the last server
   optimisation, and nobody measured after it.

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

The report's section (f) lists 28 decisions agents made alone, and
`questions.md` has a recommendation for most. The ones that change the most
if reversed:

| Decision | State | Where |
|---|---|---|
| Players pass through each other (D20) | Decided by the assistant, never confirmed. It is what keeps prediction exact in a crowd. | questions C2, design.md Q6 |
| Crowd target: 200 or 50 | The server misses 200 on this level | E2 `[TOP]` |
| How dark night is | Night is a lavender blue hour, about 13% darker than noon. A darker version was tried and held back because it contradicts D11. | A1 `[TOP]` |
| Railings are solid everywhere | No fall is possible, though design.md section 6 allows falls | B1 `[TOP]` |
| Movement speed 10 m/s (D21) | The plaza is crossed in 9 s; the revisit trigger has fired | C1 `[TOP]` |
| Player colours: 16 palette entries from the server | Closed by an agent, `DEFAULT` | A16, design.md Q10 |
| No coarse collision pass; each asset's own mesh collides (D9 changed) | As built | report (f) 4 |
| Spawn facing on the wire | Landed as `feat(netcode)!`, `0f7b202` | report (f) 5 |
| A new server opens at day fraction 0.1 | As built; design.md still lists Q11 as open | D18 |
| Dynamic resolution on displays of 45 Hz or less | Open | E5, design.md Q7 |

## 6. Verified, and not

The report's section (d) has the full lists. In short:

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
  would stop the staging, and is the maintainer's call.
- **Stale references to the old handoff:** `design.md` line 1061 and
  `docs/looking.md` line 166 cite "handoff.md section 7", the manual checks
  of 2026-12-04. The current checklist is the report's section (i).
- **Tools that were not committed:** the critics' and auditors' waypoint
  walkers and flood fills lived in temporary directories and are gone.
  Refactor 5 asks for one to be written properly.

## 8. Running agents here: what the overnight run taught

The run used 84 agents in four workflows over about 17.5 hours, of which
about 9.5 were working time. The report's section (g) has the account.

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
