// The kit's neon sign: a thin glowing panel in a dark frame, for stall
// fronts, the market, and anywhere the district needs light.
//
//   { asset: 'kit/neon-sign', at: [x, 5, z], yaw, params: { width: 1.5, height: 0.8, glow: 'neon.pink' } }
//
// The sign hangs flat against the plane z = 0 (a wall), its face toward +Z,
// centred on the origin. A `blade` sign instead sticks out of the wall along
// +Z on a bracket, face toward +X and -X, both sides lit, like a hanging
// shop sign: put it on a wall and it reads from along the street.
//
// It is all thin geometry (src/bake/thin.js): a back plate and a frame in
// `frame` (default 'metal.black'), the glowing face in `glow` (any emissive
// entry: neon.*, screen.*), and `lines` bars of `accent` across the face,
// seeded in length, standing in for lettering. Nothing collides: keep signs
// above 2.5 m where people walk, or out of the way.

import { mergeMeshes, panel, transformMesh } from '../../src/bake/thin.js'

const DEPTH = 0.08 // the plate's thickness
const FRAME = 0.06 // the frame's width

export default {
  collision: false,

  build({ width = 1.5, height = 0.8, glow = 'neon.pink', accent = 'neon.white', frame = 'metal.black', lines = 2, blade = false } = {}, rng) {
    if (!(width > 4 * FRAME && height > 4 * FRAME)) throw new Error('kit/neon-sign: the sign is too small for its frame')
    const w = width / 2
    const h = height / 2
    // The face of a wall sign, built in its own frame: x across, y up, the
    // plate from z = 0 to DEPTH, the face just in front of it.
    const quad = (x0, y0, x1, y1, z) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]]
    const parts = [panel(quad(-w, -h, w, h, DEPTH / 2), { material: frame, thickness: DEPTH })]
    // The frame: four bars standing proud of the plate.
    for (const [x0, y0, x1, y1] of [[-w, h - FRAME, w, h], [-w, -h, w, -h + FRAME], [-w, -h + FRAME, -w + FRAME, h - FRAME], [w - FRAME, -h + FRAME, w, h - FRAME]]) {
      parts.push(panel(quad(x0, y0, x1, y1, DEPTH + 0.02), { material: frame, thickness: 0.04 }))
    }
    // The glowing face, inside the frame, and the "lettering" on it.
    const inner = { x: w - FRAME * 1.5, y: h - FRAME * 1.5 }
    parts.push(panel(quad(-inner.x, -inner.y, inner.x, inner.y, DEPTH + 0.005), { material: glow, doubleSided: false }))
    for (let i = 0; i < lines; i++) {
      const y = -inner.y + ((i + 1) * 2 * inner.y) / (lines + 1)
      const reach = inner.x * rng.range(0.4, 0.85)
      const bar = Math.min(0.05, inner.y / (lines + 1) / 2)
      parts.push(panel(quad(-reach, y - bar, reach, y + bar, DEPTH + 0.015), { material: accent, doubleSided: false }))
    }
    let sign = mergeMeshes(parts)
    if (!blade) return { thin: sign }

    // A blade: the same face on both sides of a plate turned edge-on to the
    // wall, held 0.15 m out by a bracket.
    const front = transformMesh(sign, { yaw: Math.PI / 2, translate: [-DEPTH / 2, 0, 0.15 + w] })
    const back = transformMesh(sign, { yaw: -Math.PI / 2, translate: [DEPTH / 2, 0, 0.15 + w] })
    const bracket = panel(quad(-0.03, h - 0.06, 0.03, h, 0), { material: frame, thickness: 0.3 })
    sign = mergeMeshes([front, back, transformMesh(bracket, { translate: [0, 0, 0.15] })])
    return { thin: sign }
  },
}
