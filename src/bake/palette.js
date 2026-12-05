// The material vocabulary: the names asset code may use, and their colours.
//
// Assets never write colours. They name a material ('concrete.dark', 'moss',
// 'neon.magenta') and the bake turns the name into one byte per triangle, an
// index into this table (design.md D4 and A2). Three things follow:
//
// - The world keeps one cohesive look, because an asset cannot invent a
//   colour that is not listed here.
// - A misspelt name stops the bake with an error instead of silently
//   becoming some default colour.
// - Recolouring the whole world is an edit to this file.
//
// The table is plain data on purpose. Each entry is the material's colour in
// full light; a later step turns the table into the lighting colormap (rows
// of darker, hue-shifted shades per entry), and `emissive` marks the entries
// that step must leave unlit (neon glows at night).
//
// An entry's index is its position in the list, so ADD NEW ENTRIES AT THE
// END: inserting in the middle renumbers everything after it. (Nothing
// breaks if you do, because baked files are rebuilt whenever this file
// changes, but indices that stay put are easier to debug.)
//
// The mood (design.md D11) is a dim neon district being reclaimed by plants:
// greys and rusts are muted, greens are the accent, neon is the only
// saturated light.

export const PALETTE = [
  // Concrete and masonry
  { name: 'concrete', color: 0x8b8c88 },
  { name: 'concrete.light', color: 0xa9aaa4 },
  { name: 'concrete.dark', color: 0x5c5e5f },
  { name: 'concrete.stained', color: 0x6f6a5c },
  { name: 'brick', color: 0x8a4f3d },
  { name: 'brick.dark', color: 0x5e372e },
  { name: 'stone', color: 0x77756f },
  { name: 'stone.dark', color: 0x4d4c4a },
  // Ground
  { name: 'asphalt', color: 0x3a3b3f },
  { name: 'asphalt.worn', color: 0x4f4f50 },
  { name: 'soil', color: 0x4a3828 },
  { name: 'soil.dark', color: 0x33271d },
  { name: 'gravel', color: 0x7b766c },
  // Metal
  { name: 'metal', color: 0x7d858c },
  { name: 'metal.light', color: 0xa7afb5 },
  { name: 'metal.dark', color: 0x3f4549 },
  { name: 'rust', color: 0x8e4a26 },
  { name: 'rust.dark', color: 0x5b2f1c },
  { name: 'copper.patina', color: 0x4f8f7f },
  // Wood and plants
  { name: 'bark', color: 0x5a4332 },
  { name: 'bark.dark', color: 0x3b2c22 },
  { name: 'wood', color: 0x8f6b45 },
  { name: 'wood.weathered', color: 0x77705f },
  { name: 'leaf', color: 0x3f7d3a },
  { name: 'leaf.light', color: 0x6fa544 },
  { name: 'leaf.dark', color: 0x24512b },
  { name: 'leaf.yellow', color: 0xa3a13a },
  { name: 'moss', color: 0x5b7a34 },
  { name: 'moss.dark', color: 0x3a5227 },
  { name: 'vine', color: 0x2f6140 },
  // Glass and plastic
  { name: 'glass', color: 0x6f9aa3 },
  { name: 'glass.dark', color: 0x24353d },
  { name: 'plastic.black', color: 0x1e1f22 },
  { name: 'rubber', color: 0x2a2a2c },
  { name: 'tarp.blue', color: 0x2f5f8f },
  // Paint
  { name: 'paint.white', color: 0xd6d3c8 },
  { name: 'paint.red', color: 0xa33a32 },
  { name: 'paint.orange', color: 0xc46a2b },
  { name: 'paint.yellow', color: 0xc9a43a },
  { name: 'paint.green', color: 0x4a7f5e },
  { name: 'paint.teal', color: 0x2f7f85 },
  { name: 'paint.blue', color: 0x35558f },
  // Light sources: drawn at full brightness whatever the time of day
  { name: 'neon.magenta', color: 0xff2bd6, emissive: true },
  { name: 'neon.cyan', color: 0x2bf0ff, emissive: true },
  { name: 'neon.green', color: 0x5dff6a, emissive: true },
  { name: 'neon.amber', color: 0xffb02e, emissive: true },
  { name: 'neon.white', color: 0xf4f1ff, emissive: true },
  { name: 'window.lit', color: 0xffd9a0, emissive: true },
  // The parts of an avatar that take the player's own colour: the avatar
  // shader swaps this entry for the colour the server gave the player
  // (assets/avatar/parts.js). The blue here is only what the bake's preview
  // pictures show.
  { name: 'player', color: 0x4f8fd6 },
]

/** The material a primitive gets when asset code does not name one. */
export const DEFAULT_MATERIAL = 'concrete'

const indexByName = new Map(PALETTE.map((entry, index) => [entry.name, index]))

if (PALETTE.length > 256) throw new Error('the palette has more than 256 entries; an index must fit in one byte')
if (indexByName.size !== PALETTE.length) throw new Error('the palette lists a material name twice')

/** The palette index (0..255) of a material name. Throws on a name that is not in the table. */
export function materialIndex(name) {
  const index = indexByName.get(name)
  if (index === undefined) {
    throw new Error(`unknown material "${name}"; the names are listed in src/bake/palette.js`)
  }
  return index
}

/**
 * The table as 768 bytes: 256 RGB triples, indexed by palette index. Entries
 * past the end of the vocabulary are black; nothing can refer to them.
 */
export function paletteRGB() {
  const rgb = new Uint8Array(768)
  PALETTE.forEach(({ color }, index) => {
    rgb[index * 3] = (color >> 16) & 0xff
    rgb[index * 3 + 1] = (color >> 8) & 0xff
    rgb[index * 3 + 2] = color & 0xff
  })
  return rgb
}
