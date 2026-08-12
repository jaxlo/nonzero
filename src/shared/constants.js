// Shared constants - both client and server read from this file
// Server is the authority for game rules

// --- Simulation timing ---
// Fixed timestep for physics on both client and server.
// Per netcode.md §1: "Never call world.step() with a variable dt".
// 30Hz = 33.33ms per tick — recommended range is 20-30Hz.
export const TICK_RATE_HZ = 30
export const FIXED_DT = 1 / TICK_RATE_HZ // ~0.0333 seconds

// --- Movement configuration ---
export const MOVEMENT_SPEED = 10 // units per second

// Impulse multiplier: how much force is applied per tick for movement.
// Tuned so that applyImpulse(movementVector * MOVEMENT_SPEED * FIXED_DT * IMPULSE_MULTIPLIER)
// produces intuitive third-person movement.
export const IMPULSE_MULTIPLIER = 10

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
