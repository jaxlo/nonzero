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
// The mood (design.md D11) is a dim neon district being reclaimed by plants.
// The vocabulary is built for CONTRAST, because the colormap already mutes
// and darkens everything (src/bake/colormap.js): pale structure (the
// concrete.pale and plaster.* entries), deep shadow (void, window.dark,
// leaf.deep), saturated greens as the accent, and sharp neon as the only
// light that does not dim. A world built from the mid greys alone reads as
// one charcoal slab; reach for the pale and the saturated ends first.
//
// docs/authoring.md lists every name with a line on what it is for. To see
// the table as the shader will show it, open public/baked/colormap.png after
// a bake: entries across (one pixel each, so zoom in), 32 light levels down,
// dawn, noon, dusk and night from the top.
//
// The sixteen player.* entries are the suit colours the server hands out,
// and the skin.* entries the skin tones (design.md D12, D26).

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

  // ---- Added for the Sump (2026-12-05). Appended, never inserted: the
  // indices above are baked into files. The groups below repeat the groups
  // above; docs/authoring.md has a one-line use for every name.

  // Concrete and plaster, from pale to dark. Structure should read PALE
  // against deep shadow and saturated green, so the plaza's main surfaces
  // come from the top of this list.
  { name: 'concrete.pale', color: 0xc9c5b8 },
  { name: 'concrete.cool', color: 0x9da5a7 },
  { name: 'concrete.warm', color: 0xa89c86 },
  { name: 'concrete.wet', color: 0x474c4f },
  { name: 'concrete.black', color: 0x2c2e30 },
  { name: 'plaster.white', color: 0xe0d8c6 },
  { name: 'plaster.cream', color: 0xd9c494 },
  { name: 'plaster.pink', color: 0xcf9a8c },
  { name: 'plaster.teal', color: 0x86b3a6 },
  { name: 'plaster.ochre', color: 0xc48f45 },
  { name: 'plaster.grey', color: 0x9a968d },
  { name: 'tile.white', color: 0xd3d8d2 },
  { name: 'tile.green', color: 0x4f8f72 },
  { name: 'tile.blue', color: 0x4f78a0 },
  // Ground
  { name: 'asphalt.wet', color: 0x1f2328 },
  { name: 'asphalt.dry', color: 0x66635c },
  { name: 'paving', color: 0x9b968a },
  { name: 'paving.dark', color: 0x5f5c55 },
  { name: 'soil.wet', color: 0x2a1f17 },
  { name: 'soil.red', color: 0x6e4029 },
  { name: 'sand', color: 0xb5a27a },
  // Metal, cool then warm
  { name: 'metal.galvanised', color: 0xaab1ad },
  { name: 'metal.blue', color: 0x5c6f82 },
  { name: 'metal.black', color: 0x232629 },
  { name: 'steel.painted', color: 0x4c6a6e },
  { name: 'brass', color: 0xb8913c },
  { name: 'copper', color: 0xb5663a },
  { name: 'rust.light', color: 0xbb6a30 },
  { name: 'rust.streak', color: 0x7a4a30 },
  // Wood
  { name: 'wood.dark', color: 0x56392a },
  { name: 'wood.pale', color: 0xc2a476 },
  { name: 'plywood', color: 0xb39064 },
  { name: 'bamboo', color: 0xb8a75a },
  // Greens: the accent. Saturated on purpose, from deep shade to sun.
  { name: 'moss.bright', color: 0x84ad37 },
  { name: 'moss.wet', color: 0x2f4a26 },
  { name: 'lichen', color: 0xa3b07e },
  { name: 'algae', color: 0x2b5236 },
  { name: 'fern', color: 0x3c9c44 },
  { name: 'fern.dark', color: 0x1f6630 },
  { name: 'leaf.deep', color: 0x123821 },
  { name: 'leaf.teal', color: 0x237a60 },
  { name: 'leaf.sun', color: 0xa4d84a },
  { name: 'leaf.lime', color: 0xc6e05a },
  { name: 'leaf.olive', color: 0x6f7c2c },
  { name: 'leaf.autumn', color: 0xc8892c },
  { name: 'leaf.dead', color: 0x8c6a3e },
  { name: 'grass', color: 0x5ea23c },
  { name: 'grass.dry', color: 0xa8a258 },
  { name: 'vine.dark', color: 0x1b4a30 },
  { name: 'root', color: 0x6e5440 },
  { name: 'trunk.pale', color: 0x9a8a72 },
  // Flowers
  { name: 'flower.pink', color: 0xec5c9e },
  { name: 'flower.red', color: 0xd8333a },
  { name: 'flower.orange', color: 0xf47a24 },
  { name: 'flower.yellow', color: 0xf4cc32 },
  { name: 'flower.white', color: 0xf2eee2 },
  { name: 'flower.purple', color: 0x8c48cc },
  { name: 'flower.blue', color: 0x4a7ce4 },
  // Awnings, tarps and plastics: the market's colours, saturated and worn
  { name: 'awning.red', color: 0xc0362c },
  { name: 'awning.orange', color: 0xd8702a },
  { name: 'awning.yellow', color: 0xd8b03a },
  { name: 'awning.green', color: 0x3c8a4e },
  { name: 'awning.teal', color: 0x23868c },
  { name: 'awning.blue', color: 0x2f5aa6 },
  { name: 'awning.purple', color: 0x6c3e94 },
  { name: 'canvas', color: 0xc8b890 },
  { name: 'tarp.green', color: 0x3f7a4a },
  { name: 'tarp.orange', color: 0xd06a28 },
  { name: 'plastic.white', color: 0xdcdcd4 },
  { name: 'plastic.red', color: 0xc23434 },
  { name: 'plastic.yellow', color: 0xe0b82e },
  { name: 'plastic.blue', color: 0x2f6cc0 },
  { name: 'plastic.green', color: 0x3a9a5a },
  // Paint
  { name: 'paint.black', color: 0x1f2022 },
  { name: 'paint.grey', color: 0x7c7e7f },
  { name: 'paint.cream', color: 0xe2d6b0 },
  { name: 'paint.pink', color: 0xd8789c },
  { name: 'paint.purple', color: 0x6a4c9c },
  { name: 'paint.lime', color: 0x9ccc3a },
  { name: 'hazard.yellow', color: 0xe8c020 },
  { name: 'hazard.black', color: 0x18191b },
  // Glass, and the dark inside of things
  { name: 'glass.green', color: 0x8fbca4 },
  { name: 'glass.frosted', color: 0xbccbcc },
  { name: 'glass.blue', color: 0x34688c },
  { name: 'window.dark', color: 0x161c24 },
  { name: 'void', color: 0x0a0b0e },
  // Light sources: emissive, drawn at full strength at every hour.
  // Neons: sharp, saturated, for signs and strips.
  { name: 'neon.pink', color: 0xff5cb0, emissive: true },
  { name: 'neon.red', color: 0xff2a3c, emissive: true },
  { name: 'neon.orange', color: 0xff7a1c, emissive: true },
  { name: 'neon.yellow', color: 0xfff03c, emissive: true },
  { name: 'neon.lime', color: 0xb8ff2c, emissive: true },
  { name: 'neon.teal', color: 0x1cffc0, emissive: true },
  { name: 'neon.blue', color: 0x3c6cff, emissive: true },
  { name: 'neon.violet', color: 0xa23cff, emissive: true },
  // Screens: softer than neon, for vending machines, ads and terminals
  { name: 'screen.blue', color: 0x58b8ff, emissive: true },
  { name: 'screen.green', color: 0x5cffa0, emissive: true },
  { name: 'screen.white', color: 0xe4f2ff, emissive: true },
  { name: 'screen.pink', color: 0xff8ad0, emissive: true },
  { name: 'screen.amber', color: 0xffc060, emissive: true },
  // Warm and cool lamp light, windows, small indicator lights
  { name: 'lamp.warm', color: 0xffc47a, emissive: true },
  { name: 'lamp.sodium', color: 0xff9c3a, emissive: true },
  { name: 'lamp.white', color: 0xfff6e4, emissive: true },
  { name: 'lamp.cool', color: 0xd4eeff, emissive: true },
  { name: 'candle', color: 0xffb04c, emissive: true },
  { name: 'window.warm', color: 0xf0b060, emissive: true },
  { name: 'window.cool', color: 0xa8d4f0, emissive: true },
  { name: 'window.tv', color: 0x7aa8ff, emissive: true },
  { name: 'led.red', color: 0xff1a1a, emissive: true },
  { name: 'led.green', color: 0x2aff5a, emissive: true },
  // Sixteen player colours: bright, far apart in hue and lightness, so that
  // a crowd of figures reads against the pale and green world. Not emissive.
  // The server hands them out (src/shared/constants.js PLAYER_COLORS) and
  // the avatar shader puts a player's entry where the figure says 'player'.
  { name: 'player.red', color: 0xe8352e },
  { name: 'player.orange', color: 0xf5891f },
  { name: 'player.yellow', color: 0xf6d32b },
  { name: 'player.lime', color: 0x9fdc2e },
  { name: 'player.green', color: 0x2fb456 },
  { name: 'player.teal', color: 0x1fb5a0 },
  { name: 'player.cyan', color: 0x35d4f0 },
  { name: 'player.sky', color: 0x6aa8ff },
  { name: 'player.blue', color: 0x2f55e0 },
  { name: 'player.indigo', color: 0x5b3fc8 },
  { name: 'player.violet', color: 0xa64ae0 },
  { name: 'player.magenta', color: 0xe03ec8 },
  { name: 'player.pink', color: 0xff8fbf },
  { name: 'player.white', color: 0xf4f4f0 },
  { name: 'player.grey', color: 0x8c9096 },
  { name: 'player.black', color: 0x2a2b30 },
  // Skin (design.md D26). 'skin' works like 'player': the avatar shader
  // replaces it with the player's own skin tone, so its colour here is only
  // what the preview sheets show. The tones are the ten of the Monk Skin
  // Tone Scale (Ellis Monk, 2019), a published range of real human skin from
  // very light to very dark, minus its second step, which is next to the
  // first. The server hands them out (src/shared/constants.js SKIN_TONES).
  { name: 'skin', color: 0xc49a74 },
  { name: 'skin.ivory', color: 0xf6ede4 },
  { name: 'skin.cream', color: 0xf7ead0 },
  { name: 'skin.beige', color: 0xeadaba },
  { name: 'skin.honey', color: 0xd7bd96 },
  { name: 'skin.tan', color: 0xa07e56 },
  { name: 'skin.bronze', color: 0x825c43 },
  { name: 'skin.umber', color: 0x604134 },
  { name: 'skin.mahogany', color: 0x3a312a },
  { name: 'skin.ebony', color: 0x292420 },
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
