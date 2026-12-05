// Shared constants - both client and server read from this file
// Server is the authority for game rules

// --- Simulation timing ---
// Fixed timestep for physics on both client and server.
// Per netcode.md §1: "Never call world.step() with a variable dt".
// 30Hz = 33.33ms per tick. Client prediction MUST step at this same dt as
// the server so a future replay-based reconciliation would reproduce server
// results; both sides read this single shared value so the rate can be
// changed (e.g. to 60Hz) in one place.
export const TICK_RATE_HZ = 30
export const FIXED_DT = 1 / TICK_RATE_HZ // ~0.0333 seconds

// --- Network rates ---
// The server simulates every tick but only BROADCASTS state at a lower rate
// to save bandwidth; the client SENDS input at the same lower rate. Both are
// expressed as "every N physics ticks" so they stay locked to FIXED_DT if it
// ever changes.
export const BROADCAST_RATE_HZ = 10
export const BROADCAST_EVERY_TICKS = Math.round(TICK_RATE_HZ / BROADCAST_RATE_HZ) // 3
export const INPUT_SEND_RATE_HZ = 10
export const INPUT_SEND_EVERY_TICKS = Math.round(TICK_RATE_HZ / INPUT_SEND_RATE_HZ) // 3

// Remote players are rendered this far in the past (seconds) so there is
// always a bracketing pair of received snapshots to interpolate between,
// trading a small fixed latency for smooth motion despite network jitter.
// At 10Hz broadcasts (100ms apart) 150ms keeps ~1.5 snapshots of cushion.
export const INTERPOLATION_DELAY = 0.15

// --- Prediction reconciliation (tick-based replay) ---
// When a server state arrives for tick T, the predicted state at T is
// compared to the server's authoritative state; if position/rotation diverge
// beyond these thresholds the local body is snapped to authority at T and
// the buffered inputs T+1..now are replayed (re-stepped) to reconstruct the
// present. Small drift is ignored to avoid jitter; large errors are corrected
// through the input history so there is no backward teleport.
export const SNAP_POSITION_THRESHOLD = 0.05 // meters
export const SNAP_ROTATION_THRESHOLD = 0.1 // radians

// Max prediction-history entries retained (~3s at 30Hz) for clock-based
// snap comparison.
export const PREDICTION_HISTORY_MAX = 90

// --- WebSocket transport ---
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

// --- Movement configuration (see shared/movement.js) ---
// Top horizontal speed, in units per second. The controller sets velocity
// directly, so this is a hard cap: holding a key can never exceed it.
export const MOVEMENT_SPEED = 10
// How quickly the horizontal velocity may change, in units per second squared.
// 50 means a standing player reaches full speed, or a running player stops,
// in MOVEMENT_SPEED / 50 = 0.2 seconds. Higher feels snappier; lower feels
// heavier. Applies in the air too (there is no separate air control yet).
export const MOVEMENT_ACCELERATION = 50

// --- Physics ---
export const GRAVITY = Object.freeze({ x: 0, y: -9.81, z: 0 })

// --- Player collider geometry (must match on client and server) ---
export const PLAYER_CAPSULE_RADIUS = 0.5
export const PLAYER_CAPSULE_HALF_HEIGHT = 0.5

// --- Level geometry ---
export const FLOOR_SIZE = 20 // half-extent of the static floor collider
export const FLOOR_THICKNESS = 0.1

// --- Player colors (distinct bright colors for visibility) ---
export const PLAYER_COLORS = [
  '#FF0000', '#FFFFFF', '#00FFFF', '#C0C0C0',
  '#0000FF', '#808080', '#00008B', '#ADD8E6',
  '#FFA500', '#800080', '#A52A2A', '#FFFF00',
  '#008000', '#800000', '#00FF00', '#808000',
  '#FF00FF', '#7FFFD4', '#FFC0CB'
]
