// Small helpers shared by the alley's assets (zones A1 and P of the Sump).
// Not an asset: the leading "_" keeps the bake from treating it as one.
//
// thinBox is the one shape the alley's dressing keeps needing below the
// grid: a small axis-aligned box (a can, a candle stub, a bracket, a strip
// of moss) given by its two opposite corners. It is a panel from
// src/bake/thin.js with thickness, so it is closed, wound outward, drawn
// and never collided with.

import { panel } from '../../src/bake/thin.js'

export function thinBox([x0, y0, z0], [x1, y1, z1], material) {
  const z = (z0 + z1) / 2
  return panel([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], { material, thickness: Math.abs(z1 - z0) })
}

// A flat patch lying on the ground (or any level y), seen from above only:
// puddles, moss, stains. Corners go counter-clockwise seen from +Y.
export function groundPatch(x0, z0, x1, z1, y, material) {
  return panel([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]], { material, doubleSided: false })
}
