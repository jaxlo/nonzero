// Shared constants. Both the client and the server import this file, so every
// number that affects simulation or networking lives here exactly once.
//
// The server is the authority for game rules; the client runs the same code
// only to predict what the server will decide.

// --- Simulation timing -------------------------------------------------------
// The physics world is stepped at a FIXED rate on both sides. Rapier, like
// every physics engine, gives different results for different step sizes, so
// the client can only reproduce the server's result if both step with the
// same dt. 30 Hz is a common choice for this kind of game: cheap enough for a
// busy server, fine enough that movement feels immediate.
export const TICK_RATE_HZ = 30
export const FIXED_DT = 1 / TICK_RATE_HZ // ~0.0333 s

// --- Network rates -----------------------------------------------------------
// The server simulates every tick but broadcasts state less often to save
// bandwidth; remote players are interpolated between broadcasts. Expressed as
// "every N ticks" so it stays locked to FIXED_DT if the tick rate changes.
export const BROADCAST_RATE_HZ = 10
export const BROADCAST_EVERY_TICKS = Math.round(TICK_RATE_HZ / BROADCAST_RATE_HZ) // 3

// Clients send one input message per tick (30/s at ~120 bytes each). Sending
// every tick, rather than every few ticks, is what lets the server apply each
// input exactly once and acknowledge it by sequence number; see
// server/input-queue.js and client/prediction.js for why that matters.

// Remote players are rendered this far in the past (seconds) so that there is
// always a pair of received snapshots to interpolate between. The clock
// estimate (client/clock.js) is anchored to the fastest-arriving packets, so
// this delay has to cover one broadcast interval (100 ms at 10 Hz) plus the
// jitter of a slow packet. 200 ms = two snapshots of cushion, the usual choice
// in Quake/Source-style netcode, tolerating about 100 ms of jitter before a
// remote player has to pause and catch up. The price is seeing others 200 ms
// late, which the player cannot perceive without a reference.
export const INTERPOLATION_DELAY = 0.2

// --- Day and night (see shared/daytime.js) -----------------------------------
// Length of one full day/night cycle, in seconds of server time. 20 minutes:
// short enough that someone who stays for one visit sees the light change and
// the neon come up, long enough that the sun's movement is not noticed while
// looking at it (a time-lapse). It is shared because every client derives the
// time of day from the server's clock, so they all see the same sky.
export const DAY_LENGTH_SECONDS = 20 * 60

// --- Client-side prediction and reconciliation -------------------------------
// Position mismatch (units) between the client's prediction and the server's
// result for the SAME input before the client corrects itself. Replay is
// exact on an ideal link, so this only needs to absorb floating-point noise.
// It is deliberately tiny so that real divergences (a late packet made the
// server hold or drop an input) are corrected while still small enough to
// smooth away.
export const RECONCILE_POSITION_EPSILON = 0.001

// Maximum number of unacknowledged predicted ticks kept for replay (3 s at
// 30 Hz). The server acknowledges inputs in every broadcast, so this only
// fills up if the link stalls for seconds; then the oldest entries go.
export const PREDICTION_HISTORY_MAX = 90

// --- Server input handling ---------------------------------------------------
// Inputs that arrived but have not been applied yet wait in a per-player
// queue; the server applies one per tick. If a burst of late packets arrives
// or a client's clock runs fast, the queue grows; beyond this many entries the
// oldest are dropped and the client gets corrected for them. 8 ticks = 267 ms.
export const INPUT_QUEUE_MAX = 8
// A player's inputs only start being applied once this many are waiting
// (a "jitter buffer"). Until then the player's character waits at its spawn
// point, so the client's first predictions and the server's first results
// start from identical states. The buffer also means ordinary jitter of up to
// (INPUT_BUFFER_TARGET - 1) ticks never empties the queue. 2 ticks = 67 ms of
// extra delay before others see a newcomer move; the newcomer feels nothing.
export const INPUT_BUFFER_TARGET = 2
// When no input is waiting at a tick, the server re-applies the previous one
// for up to this many ticks, so one late packet does not make the player
// stutter for everyone watching. After that the player is treated as idle:
// they are probably frozen, backgrounded or gone. 3 ticks = 100 ms.
export const INPUT_HOLD_MAX_TICKS = 3

// --- WebSocket transport -----------------------------------------------------
// Port the standalone development game server listens on. In production the
// game shares the HTTP port instead (see src/prod.js), so this is dev-only.
export const WS_PORT = 8787
// URL path WebSocket upgrades are accepted on, in both dev and prod. The Vite
// dev server proxies this path to WS_PORT (vite.config.js); the production
// server handles it on the same port as the static files.
export const WS_PATH = '/ws'
// Upper bound on a single client->server message. A real input message is
// ~120 bytes of JSON; anything far larger is a bug or an abuse attempt, and
// the ws library closes the connection (code 1009) instead of buffering it.
// The library default is 100 MiB, which is far too generous for a game.
export const MAX_CLIENT_MESSAGE_BYTES = 1024

// --- Movement (see shared/movement.js) ---------------------------------------
// Top horizontal speed, in units per second. The movement code sets the
// horizontal velocity directly, so this is a hard cap: holding a key can
// never exceed it. (Rapier's controller shortens the step on an upward
// slope, so a 30 degree ramp is climbed at about 7.5 units/s over the ground.)
export const MOVEMENT_SPEED = 10
// How quickly the horizontal velocity may change, in units per second squared.
// 50 means a standing player reaches full speed, or a running player stops,
// in MOVEMENT_SPEED / 50 = 0.2 seconds. Higher feels snappier; lower feels
// heavier. Applies in the air too (there is no separate air control yet).
export const MOVEMENT_ACCELERATION = 50

// --- Physics -----------------------------------------------------------------
// Applied to an airborne player by shared/movement.js (the player is a
// kinematic body, which the physics solver does not accelerate). The world is
// given the same vector so that any dynamic body added later falls alike.
export const GRAVITY = Object.freeze({ x: 0, y: -9.81, z: 0 })
// Vertical velocity a jump starts with, in units per second (design.md D23).
// Space on the ground sets vy to this; gravity is applied the same tick, so
// the ticks of a jump move by vy_k * FIXED_DT with vy_k = 3.6 - k * 0.327
// (k = 1, 2, ...; 0.327 = 9.81 / 30). Three numbers follow from that:
//   - The peak. vy_k stays positive for k = 1..11 (vy_11 = +0.003), so the
//     feet rise sum(vy_k) * FIXED_DT = (11 * 3.6 - 66 * 0.327) / 30 = 0.6006 m:
//     about v0^2 / 2g - v0 * FIXED_DT / 2, less than the 0.66 m of a
//     continuous jump. Airtime on flat ground is 20 ticks, 0.67 s (measured:
//     the landing is caught when the ground is within a skin of the capsule).
//   - The railings. Every railing collides as a wall 1.1 m tall. The highest
//     a jump gets a player is the peak plus CHARACTER_STEP_HEIGHT: a falling
//     capsule that catches the top edge of a block may step up from there.
//     So blocks up to 0.6 + 0.35 = 0.95 m can be reached (0.9 m was, from
//     most directions; 0.95 m from none), and a railing is 0.15 m out of
//     reach. That needs the jump rules in shared/movement.js ("Jumping"):
//     without them Rapier's controller carried a rising capsule up to 0.5 m
//     higher, and a 1.1 m wall was exactly at the limit.
//   - "Grounded" is vy === 0 (isGrounded in movement.js), so no tick of a
//     jump may have vy exactly 0, or the player would count as standing in
//     mid-air. 3.6 / 0.327 = 11.009 is not a whole number, and the nearest
//     vy_k to 0 is 0.003 m/s, about 10^12 times the rounding error of eleven
//     additions in doubles. test/movement.test.js runs the sequence in the
//     same arithmetic the game uses and checks every value.
export const JUMP_SPEED = 3.6

// --- Ladders (design.md D28; the volume test is ladderAt in shared/level.js) --
// Climbing speed, up or down, in m/s: a 6 m ladder takes 2 s. A climber
// who leaves a ladder (off its side, or caught by its volume after a jump)
// can be in the air with this vertical speed, and gets no ground check
// until it is spent, so like JUMP_SPEED it must never be a whole number of
// gravity ticks: 3 / 0.327 = 9.17, and the tick nearest 0 is 0.057 m/s
// (test/movement.test.js).
export const CLIMB_SPEED = 3
// The climb volume reaches this far above a ladder's `height`, the floor at
// its top. A climber's feet cross `height` by at most one tick of climbing
// (CLIMB_SPEED * FIXED_DT = 0.1 m), so they always end a tick inside this
// band, and there W carries them forward onto the floor instead of up
// (shared/movement.js, "Ladders"). Leaving the top still rising at
// CLIMB_SPEED instead flew a climber 0.6 s and over 4 m past the rungs.
export const LADDER_OVER_TOP = 0.2
// The climb volume of a ladder reaches this far from the rungs back toward
// the climber, and LADDER_PAST_RUNGS past them toward the wall. A capsule
// pressed against the wall behind a ladder has its centre 0.5 m (its radius)
// plus the controller's gap from the wall, and rungs stand about 0.2 m off
// the wall, so its centre is about 0.3 m behind the rungs: well inside.
export const LADDER_REACH = 0.9
export const LADDER_PAST_RUNGS = 0.1
// Where a climber is held, as the distance of the capsule's centre behind
// the rungs: 0.3 m is a capsule (radius 0.5) on a ladder whose rungs stand
// 0.2 m off the wall, almost touching it. A climber who started at the back
// of the volume is drawn in to it within a few ticks of climbing.
export const LADDER_HOLD = 0.3
// The bottom of a ladder is floor. While the feet are within this of the
// ladder's foot, a player walks as anywhere else, and only W, facing the
// ladder (within LADDER_START_ANGLE), starts a climb. Without it, a player
// who climbed all the way down could not walk away backwards (S would only
// press them into the floor), and anyone walking past the foot of a ladder
// with W held would be lifted up it. 0.25 m is two and a half ticks of
// climbing: a climber coming down crosses it in under 0.1 s.
export const LADDER_FOOT = 0.25
// How far (radians) a player at the foot of a ladder may face away from it
// and still start to climb with W: 60 degrees takes in any honest approach
// and leaves out walking along the wall past it (90 degrees).
export const LADDER_START_ANGLE = Math.PI / 3

// Player collider: an upright capsule. Used by the physics world AND by the
// client meshes, so what you see is exactly what collides.
export const PLAYER_CAPSULE_RADIUS = 0.5
export const PLAYER_CAPSULE_HALF_HEIGHT = 0.5 // half the length of the straight section

// --- Character controller (see shared/movement.js) ----------------------------
// How the capsule is moved against the level. These are starting values from
// the design record (design.md D19), to be tuned once there is a real level.
//
// Height at which the capsule hovers above the ground it stands on, so a
// standing player's centre is at HALF_HEIGHT + RADIUS + 0.02. Rapier's
// controller requires a gap that is not zero to stay numerically stable (its
// sweeps must not start already touching). 2 cm is hard to see and far above
// the rounding error of 32-bit floats on a 40 m floor. The gap the controller
// itself keeps from walls is derived from this in shared/physics.js.
export const CHARACTER_SKIN = 0.02
// A standing player's centre above their feet (the ground): what turns a
// spawn point, a ladder's foot or a figure's feet into a capsule's centre
// and back. 1.02 m.
export const STANDING_CENTRE = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN
// Steepest slope that can be walked up, in radians (45 degrees). The level is
// designed with ramps of at most 30 degrees, so this leaves a wide margin
// while still stopping a player from running up a wall-like surface.
export const CHARACTER_MAX_CLIMB_ANGLE = Math.PI / 4
// A falling player that touches a slope steeper than this (50 degrees) slides
// down it instead of being stopped. Slightly above the climb limit so there
// is no angle at which a player could neither walk nor slide.
export const CHARACTER_MIN_SLIDE_ANGLE = (50 * Math.PI) / 180
// Obstacles up to this high are stepped onto without a jump (there is none):
// kerbs and the lip of a sunken court. 0.35 m is a tall stair; anything
// higher reads as a wall and blocks (Rapier's auto-step alone climbed up to
// 0.45 m at a corner; shared/movement.js checks its result).
export const CHARACTER_STEP_HEIGHT = 0.35
// Free depth required on top of a step before it is climbed: the capsule's
// radius, so that half the capsule is supported after the step. A smaller
// value would also let the round bottom ride over edges a few centimetres
// higher than CHARACTER_STEP_HEIGHT.
export const CHARACTER_STEP_MIN_WIDTH = PLAYER_CAPSULE_RADIUS
// A player who was on the ground stays glued to it while the ground is at
// most this far below after the move: walking down a ramp, off a kerb, or
// over the top of a ramp. One tick at full speed covers 0.33 m, which on a
// 30 degree ramp is a 0.19 m drop; 0.3 m covers that with margin. A larger
// drop is a ledge, and the player falls.
export const CHARACTER_SNAP_DISTANCE = 0.3
// A player who was already standing keeps their height while it is within
// this of the hover height. The sweep that measures the distance to the
// ground is not exact: started from two heights a hair apart, it reports
// distances that differ by up to 0.4 mm (measured on the floor, a ramp and a
// kerb). Correcting the height by that every tick made an idle player's y
// cycle through two or three values forever. 1 mm is above the noise and far
// below anything visible.
export const CHARACTER_SNAP_TOLERANCE = 0.001
// What the downward sweep hits counts as ground only if the surface there
// faces upward: the y part of its normal is above this. Real ground is far
// above it (1 on a floor, 0.87 on a 30 degree ramp, 0.5 on a 60 degree
// slope). The value only has to reject a capsule that overlaps a wall, for
// which the sweep reports a sideways normal (y of 0.000002 measured); 0.1 is
// a face 84 degrees steep.
export const CHARACTER_GROUND_MIN_NORMAL_Y = 0.1

// --- Level -------------------------------------------------------------------
// The scene that is the level. The bake writes it to `baked/scenes/` as
// `<LEVEL_NAME>.col.bin` (the collision mesh both sides walk on),
// `<LEVEL_NAME>.json` (spawn points) and `<LEVEL_NAME>.mesh.bin` (what is
// drawn). The server reads the first two from disk (server/load-level.js) and
// the page fetches them (client/load-level.js).
export const LEVEL_NAME = 'sump'

// The flat floor: what both sides fall back to when the baked level cannot be
// loaded, and what most tests run on. It is a box of half-extent FLOOR_SIZE
// whose top surface is at y = 0 (shared/physics.js lowers it by its
// half-thickness).
export const FLOOR_SIZE = 20
export const FLOOR_THICKNESS = 0.1

// --- Spawning ----------------------------------------------------------------
// Players appear this high above the floor and drop in. A standing capsule's
// centre is at about HALF_HEIGHT + RADIUS = 1, so 2 is a short, visible fall.
export const SPAWN_HEIGHT = 2
// Spawn points are random within +/- this distance of the origin on x and z.
// Players pass through each other, so the spread is only there to make
// newcomers easy to tell apart.
export const SPAWN_SPREAD = 4
// A player whose body falls below this height has left the floor and would
// otherwise fall forever; they are put back at their spawn point. Enforced in
// shared/rules.js by both sides, so the client predicts it without a jolt.
export const FALL_RESET_Y = -20

// --- Player colors ----------------------------------------------------------
// The colours the server hands out, one per player present. They are the
// sixteen player.* entries of the palette (src/bake/palette.js), in its
// order, because a figure is lit through the colormap like the world and the
// colormap only knows palette entries (design.md D12, Q10). The wire still
// carries the colour as '#rrggbb'; the client maps it to the nearest player
// entry (client/avatars.js), so a server with other colours still works.
// test/palette.test.js checks that this list and the palette agree.
export const PLAYER_COLORS = [
  '#e8352e', '#f5891f', '#f6d32b', '#9fdc2e',
  '#2fb456', '#1fb5a0', '#35d4f0', '#6aa8ff',
  '#2f55e0', '#5b3fc8', '#a64ae0', '#e03ec8',
  '#ff8fbf', '#f4f4f0', '#8c9096', '#2a2b30',
]
// The skin tones the server hands out, one per player, at random and
// independently of the colour (two players may share one). They are the
// skin.* entries of the palette, in its order, for the same reason as the
// colours above; the wire carries '#rrggbb' and the client maps it to the
// nearest skin entry. Nine steps of the Monk Skin Tone Scale, from very
// light to very dark (design.md D26). test/palette.test.js checks this list
// against the palette.
export const SKIN_TONES = [
  '#f6ede4', '#f7ead0', '#eadaba', '#d7bd96', '#a07e56',
  '#825c43', '#604134', '#3a312a', '#292420',
]
