# Multiplayer Physics Architecture Plan (JS Server)

## Overview

Using Node.js for the server allows Rapier to run identically on both client and server (using `@dimforge/rapier3d-compat`). This ensures physics consistency without complex cross-language physics sharing.

## Implementation Approach

### 1. Server Structure (Node.js)
- Uses `@dimforge/rapier3d-compat` for physics simulation
- WebSocket server (`ws` package) for real-time communication
- Runs physics at 60Hz for stable simulation, broadcasts at 10Hz
- Maintains a map of connected players with their input states and IDs

### 2. Client Structure
- Three.js connects to WebSocket server
- Sends WASD input + yaw rotation to server
- Receives state updates and renders all players
- Each player has a unique random color (wireframe capsules)

### 3. Data Structures

**Client → Server (Input):**
```json
{
  "type": "input",
  "playerId": "abc123",
  "forward": true,
  "backward": false,
  "left": false,
  "right": true,
  "timestamp": 12345.67  // client timestamp for interpolation
}
```

**Server → Client (State):**
```json
{
  "type": "state",
  "serverTime": 12345.89,  // for lag compensation
  "players": {
    "abc123": {"x": 0, "y": 1, "z": 5, "rotY": 0.5, "color": "#ff0000"},
    "def456": {"x": 10, "y": 1, "z": -3, "rotY": 1.2, "color": "#00ff00"}
  }
}
```

**Timing Details:**
- Server physics tick: 60Hz (stable physics simulation)
- Server broadcast rate: 10Hz (matches Destiny Tower casual gameplay)
- Client send rate: 10Hz (send input at same rate as server broadcasts)
```

### 4. Input Handling Flow
1. Client captures WASD keys → stores input state
2. Client sends input via WebSocket at 10Hz
3. Server accumulates inputs, runs physics at 60Hz, broadcasts at 10Hz
4. Clients interpolate between received states for smooth rendering

### 5. Client Rendering
- Three.js renders local player with prediction for responsiveness
- Other players rendered with interpolation for smoothness
- Floor and scene rendering shared between client/server for debugging

### 6. File Structure
```
src/
  client/
    main.js        # Three.js rendering + WebSocket connection
    player.js      # Player capsule mesh definition
  server/
    index.js       # WebSocket server + Rapier physics (60Hz physics, 10Hz broadcast)
  shared/
    constants.js   # Shared constants (both read MOVEMENT_SPEED, colors, etc.)
index.html           # Entry point (loads src/client/main.js)
```

## Current Status (✅ Working)
- ✅ Server uses Rapier physics at 60Hz with gravity
- ✅ WebSocket server on port 8080
- ✅ Input handling with player IDs and colors
- ✅ 10Hz state broadcast
- ✅ Dynamic rigid bodies (players fall and land)
- ✅ Client WebSocket connection in `src/client/main.js`
- ✅ Multi-player rendering in Three.js (per-player colored wireframes)
- ✅ Server tested and sending state updates correctly
- ✅ Yaw wrapped to 0-2π (360 degrees) for consistent direction
- ✅ Shared constants in `src/shared/constants.js` (both client and server read)
- ✅ Client-side physics prediction with Rapier dynamic bodies

## Key Architecture
- **Server**: Authoritative physics at 60Hz with 10Hz state broadcasts
- **Client**: Rapier prediction for responsive controls, reconciles with server state
- **Shared Constants**: Both client and server read from `src/shared/constants.js`

## Next Steps
- Test with multiple browser tabs to verify sync
- Add proper interpolation for smoother movement
- Add prediction for local player responsiveness
