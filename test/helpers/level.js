// A small synthetic level for testing the character controller, so `npm test`
// never depends on baked level data.
//
// It is the game's flat floor plus four obstacles, each in its own lane along
// x and each starting at z = OBSTACLE_Z, so a test walks a character from
// z = 0 toward +Z (yaw 0) in the lane it wants:
//
//   RAMP_X   a 30 degree ramp, 8 m long, up to a platform 4 m above the floor
//   STEEP_X  a 60 degree slope (too steep to climb)
//   KERB_X   a kerb 0.3 m high (low enough to step onto)
//   WALL_X   a wall 1 m high (too high to step onto)
//   TOWER_X  a tower 3 m high with a ladder up its south face, facing +Z
//            (design.md D28): the foot is on the floor 0.2 m in front of
//            the face, where a ladder's rungs stand, and the top exit is
//            the tower's 4 m square roof
import { FLAT_FLOOR } from '../../src/shared/physics.js'
import { PLAYER_CAPSULE_HALF_HEIGHT, PLAYER_CAPSULE_RADIUS, CHARACTER_SKIN } from '../../src/shared/constants.js'

export const OBSTACLE_Z = 4
export const RAMP_X = 0
export const STEEP_X = 6
export const KERB_X = -6
export const WALL_X = -12
export const TOWER_X = 12

export const RAMP_LENGTH = 8
export const PLATFORM_HEIGHT = RAMP_LENGTH * Math.sin(Math.PI / 6) // 4
export const PLATFORM_Z = OBSTACLE_Z + RAMP_LENGTH * Math.cos(Math.PI / 6) // where the ramp meets the platform
export const PLATFORM_DEPTH = 6
export const KERB_HEIGHT = 0.3
export const WALL_HEIGHT = 1
export const TOWER_HEIGHT = 3
export const TOWER_DEPTH = 4

/** The tower's ladder, in the shape a scene's JSON gives it (shared/level.js). */
export const TOWER_LADDER = { name: 'tower', at: [TOWER_X, 0, OBSTACLE_Z - 0.2], yaw: 0, width: 0.8, height: TOWER_HEIGHT }

/** Height of a standing character's centre above the surface it stands on. */
export const STANDING = PLAYER_CAPSULE_HALF_HEIGHT + PLAYER_CAPSULE_RADIUS + CHARACTER_SKIN

const LANE_HALF_WIDTH = 2
const SLAB = 0.1 // half-thickness of ramps and platforms

/** An axis-aligned box given by the centre of its TOP face and its half-extents. */
export function box({ x, top, z, halfWidth = LANE_HALF_WIDTH, halfHeight = SLAB, halfDepth }) {
  return { halfExtents: [halfWidth, halfHeight, halfDepth], position: [x, top - halfHeight, z] }
}

/**
 * A slab whose top face starts on the floor at (x, 0, z) and rises toward +Z
 * at `degrees` for `length` metres measured along the slope.
 */
export function ramp({ x, z, degrees, length }) {
  const a = (degrees * Math.PI) / 180
  // Centre of the top face, then down along the face normal by the half-thickness.
  const topY = (Math.sin(a) * length) / 2
  const topZ = z + (Math.cos(a) * length) / 2
  return {
    halfExtents: [LANE_HALF_WIDTH, SLAB, length / 2],
    position: [x, topY - Math.cos(a) * SLAB, topZ + Math.sin(a) * SLAB],
    // A rotation of -a about the x axis lifts the +Z end.
    rotation: { x: Math.sin(-a / 2), y: 0, z: 0, w: Math.cos(-a / 2) },
  }
}

/** @type {import('../../src/shared/physics.js').Level} */
export const TEST_LEVEL = {
  boxes: [
    ...FLAT_FLOOR.boxes,
    ramp({ x: RAMP_X, z: OBSTACLE_Z, degrees: 30, length: RAMP_LENGTH }),
    box({ x: RAMP_X, top: PLATFORM_HEIGHT, z: PLATFORM_Z + PLATFORM_DEPTH / 2, halfDepth: PLATFORM_DEPTH / 2 }),
    ramp({ x: STEEP_X, z: OBSTACLE_Z, degrees: 60, length: RAMP_LENGTH }),
    box({ x: KERB_X, top: KERB_HEIGHT, z: OBSTACLE_Z + 4, halfHeight: KERB_HEIGHT / 2, halfDepth: 4 }),
    box({ x: WALL_X, top: WALL_HEIGHT, z: OBSTACLE_Z + 4, halfHeight: WALL_HEIGHT / 2, halfDepth: 4 }),
    box({ x: TOWER_X, top: TOWER_HEIGHT, z: OBSTACLE_Z + TOWER_DEPTH / 2, halfHeight: TOWER_HEIGHT / 2, halfDepth: TOWER_DEPTH / 2 }),
  ],
  ladders: [TOWER_LADDER],
}
