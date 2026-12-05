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
// It is deliberately tiny so that real divergences (another player bumped
// you, a late packet) are corrected while still small enough to smooth away.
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
// (a "jitter buffer"). Until then the player's body is frozen at its spawn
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
// Top horizontal speed, in units per second. The controller sets velocity
// directly, so this is a hard cap: holding a key can never exceed it.
export const MOVEMENT_SPEED = 10
// How quickly the horizontal velocity may change, in units per second squared.
// 50 means a standing player reaches full speed, or a running player stops,
// in MOVEMENT_SPEED / 50 = 0.2 seconds. Higher feels snappier; lower feels
// heavier. Applies in the air too (there is no separate air control yet).
export const MOVEMENT_ACCELERATION = 50

// --- Physics -----------------------------------------------------------------
export const GRAVITY = Object.freeze({ x: 0, y: -9.81, z: 0 })

// Player collider: an upright capsule. Used by the physics world AND by the
// client meshes, so what you see is exactly what collides.
export const PLAYER_CAPSULE_RADIUS = 0.5
export const PLAYER_CAPSULE_HALF_HEIGHT = 0.5 // half the length of the straight section

// Level geometry. The floor is a box of half-extent FLOOR_SIZE whose top
// surface is at y = 0 (shared/physics.js lowers it by its half-thickness).
export const FLOOR_SIZE = 20
export const FLOOR_THICKNESS = 0.1

// --- Spawning ----------------------------------------------------------------
// Players appear this high above the floor and drop in. A standing capsule's
// centre is at HALF_HEIGHT + RADIUS = 1, so 2 is a short, visible fall.
export const SPAWN_HEIGHT = 2
// Spawn points are random within +/- this distance of the origin on x and z,
// so newcomers do not land inside each other.
export const SPAWN_SPREAD = 4
// A player whose body falls below this height has left the floor and would
// otherwise fall forever; they are put back at their spawn point. Enforced in
// shared/rules.js by both sides, so the client predicts it without a jolt.
export const FALL_RESET_Y = -20

// --- Player colors (distinct bright colors for visibility) -------------------
export const PLAYER_COLORS = [
  '#FF0000', '#FFFFFF', '#00FFFF', '#C0C0C0',
  '#0000FF', '#808080', '#00008B', '#ADD8E6',
  '#FFA500', '#800080', '#A52A2A', '#FFFF00',
  '#008000', '#800000', '#00FF00', '#808000',
  '#FF00FF', '#7FFFD4', '#FFC0CB',
]
