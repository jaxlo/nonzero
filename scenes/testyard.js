// The test yard: one of everything a level is made of, on a 40 m square.
//
// It is not a place, it is a proving ground. Each thing here is the simplest
// example of something the plaza will be full of, put where it can be walked
// to and looked at alone: a slope, a step, a doorway, an alley, a building
// with windows, organic shapes, thin shapes. The header of src/bake/scene.js
// describes what the fields mean.
//
// Plan, seen from above with north (+Z) up the page. On such a plan +X is to
// the LEFT (scenes/sump.blockout.js explains why). The numbers down the side
// are z; one character is 0.8 m across and one line is 2 m.
//
//       x = 20                    0                    -20
//    20 +---------------------------------------------------+
//       |     +---------+                                   |
//    16 |     |  block  |                                   |
//       |     |         |                    +-------+      |
//    12 |     +---------+   ====door====     |platf. |      |
//       |        alley          wall         | (3 m) |      |
//     8 |     +---------+                    +-+---+-+      |
//       |     |  block  |                      |   |        |
//     4 |     |         |         o      B     |rmp|        |
//       |     +---------+      o     o         +---+        |
//     0 |                                                   |
//       |                      o     o                      |
//    -4 |                  b b    o                         |
//       |                                                   |
//    -8 |          +---------+                              |
//       |          |  kerb   |               <kiosk>        |
//   -12 | +----+   +---------+                              |
//       | |towr|                                            |
//   -16 | +-H--+             L~~~cable~L                    |
//       |                                                   |
//   -20 +---------------------------------------------------+
//
//   o spawn   b, B boulders   L lamp post   H the tower's ladder
//
// Players spawn in a ring around the origin facing north, toward the wall
// with the doorway. From the two spawns on the centre line (x = 0) "walk
// forward" (the scripted input `w`) goes through the doorway; from the other
// four, 2.6 m to either side, it ends at the wall beside it.
//
// The tower is a 3 m block with a ladder up its south face (design.md D28):
// walk to its foot, face north and hold W to climb onto the roof.

const DEG = Math.PI / 180

// The ramp asset's own numbers, needed to stand things on its platform: it
// climbs 3 m at 30 degrees from its foot, and the platform is 6 m square.
const RAMP_FOOT = [-12, 0, 2]
const PLATFORM_HEIGHT = 3
const PLATFORM_START = RAMP_FOOT[2] + PLATFORM_HEIGHT / Math.tan(30 * DEG) // z = 7.196
const PLATFORM_MIDDLE = PLATFORM_START + 3

// The alley: two blocks, each 6 m deep, with 3.5 m between their faces.
const ALLEY_Z = 9.75
const ALLEY_WIDTH = 3.5
const blockZ = (side) => ALLEY_Z + side * (ALLEY_WIDTH / 2 + 3)

// The tower: a block 4 m square and 3 m high, its south face at z = -16. Its
// ladder (alley/ladder, whose rungs stand 0.22 m off the wall) has its foot
// in front of the middle of that face, and is climbed facing north (yaw 0).
const TOWER = { x: 16, z: -14, size: 4, height: 3 }
const TOWER_FACE_Z = TOWER.z - TOWER.size / 2
const RUNGS_OUT = 0.22

// Six spawns on a ring of 3 m around the origin.
const spawns = Array.from({ length: 6 }, (_, i) => ({
  x: 3 * Math.sin(i * 60 * DEG),
  y: 0,
  z: 3 * Math.cos(i * 60 * DEG),
  yaw: 0,
}))

export default {
  name: 'testyard',

  placements: [
    { asset: 'ground', at: [0, 0, 0] },

    // The slope, and a railing round the three open sides of its platform,
    // 0.2 m in from the edge.
    { asset: 'ramp', at: RAMP_FOOT },
    { asset: 'railing', at: [-12, PLATFORM_HEIGHT, PLATFORM_START + 5.8], params: { length: 5.6 } },
    { asset: 'railing', at: [-14.8, PLATFORM_HEIGHT, PLATFORM_MIDDLE], yaw: 90 * DEG, params: { length: 5.6 } },
    { asset: 'railing', at: [-9.2, PLATFORM_HEIGHT, PLATFORM_MIDDLE], yaw: 90 * DEG, params: { length: 5.6 } },

    // The step.
    { asset: 'kerb', at: [8, 0, -10] },

    // The doorway, straight ahead of the spawns.
    { asset: 'wall', at: [0, 0, 12] },

    // The alley, running east to west between two blocks.
    { asset: 'block', at: [12, 0, blockZ(-1)] },
    { asset: 'block', at: [12, 0, blockZ(1)] },

    // A building with openings, its door turned toward the spawns.
    { asset: 'kiosk', at: [-11, 0, -10], yaw: 45 * DEG },

    // Organic shapes: the same asset three times, each with its own seed.
    { asset: 'boulder', at: [4, 0, -3.5] },
    { asset: 'boulder', at: [5.6, 0, -4.8], params: { size: 1 }, seed: 2 },
    { asset: 'boulder', at: [-6, 0, 4], params: { size: 2.2 }, seed: 3 },

    // The tower and its ladder.
    { asset: 'block', at: [TOWER.x, 0, TOWER.z], params: { width: TOWER.size, height: TOWER.height, depth: TOWER.size } },
    { asset: 'alley/ladder', at: [TOWER.x, 0, TOWER_FACE_Z], yaw: Math.PI, params: { bottom: 0.2, top: TOWER.height, doorway: false } },

    // Thin shapes: two lamps with their arms toward each other, and a cable
    // hanging between the tops of their poles.
    { asset: 'lamp-post', at: [-4, 0, -15] },
    { asset: 'lamp-post', at: [4, 0, -15], yaw: 180 * DEG },
    { asset: 'cable', at: [-4, 3.9, -15], params: { length: 8, sag: 0.8 } },
  ],

  spawns,

  ladders: [
    { name: 'tower', at: [TOWER.x, 0, TOWER_FACE_Z - RUNGS_OUT], yaw: 0, width: 0.8, height: TOWER.height },
  ],

  // Places a test or a screenshot can refer to by name. y is the ground there.
  points: {
    'ramp-foot': { x: -12, y: 0, z: 1 },
    platform: { x: -12, y: PLATFORM_HEIGHT, z: PLATFORM_MIDDLE },
    kerb: { x: 8, y: 0.3, z: -10 },
    doorway: { x: 0, y: 0, z: 12 },
    alley: { x: 12, y: 0, z: ALLEY_Z },
    'kiosk-door': { x: -8.5, y: 0, z: -7.5 },
    lamps: { x: 0, y: 0, z: -13 },
    'tower-ladder': { x: TOWER.x, y: 0, z: TOWER_FACE_Z - 1 },
    'tower-roof': { x: TOWER.x, y: TOWER.height, z: TOWER.z },
  },

  cameraViews: [
    { name: 'overview', position: [0, 30, -32], target: [0, 0, 0] },
    { name: 'ramp', position: [-3, 6, -3], target: [-12, 2, 8] },
    { name: 'kerb', position: [15, 3, -3], target: [8, 0.3, -10] },
    { name: 'doorway', position: [0, 2.5, 3], target: [0, 1.5, 12] },
    { name: 'alley', position: [3, 3, ALLEY_Z], target: [16, 2, ALLEY_Z] },
    { name: 'kiosk', position: [-3, 4, -2], target: [-11, 1.5, -10] },
    { name: 'boulders', position: [0, 3, 0], target: [4.8, 0.5, -4] },
    { name: 'lamps', position: [0, 3, -5], target: [0, 3, -15] },
    { name: 'tower', position: [10, 4, -19], target: [TOWER.x, 1.5, TOWER_FACE_Z] },
  ],
}
