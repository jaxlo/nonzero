// The colormap stage of the bake: the palette's lighting table as a file the
// client loads into a texture (design.md D4). scripts/bake.mjs calls it; it
// is not a command of its own.
//
// What is written, into the same directory as the baked meshes:
//
//   colormap.bin   the table and the sky and fog colours
//                  (src/shared/colormap-format.js; src/bake/colormap.js
//                  explains every number in it)
//   colormap.png   the same table as a picture, for looking at: palette
//                  entries across, light levels down, one band per time of
//                  day (dawn, noon, dusk, night from the top)
//
// There is no cache: building the table is a few thousand colour
// conversions, far less work than deciding whether it is needed. The same
// palette always gives the same bytes (D8).
//
// The palette (src/bake/palette.js) writes a colour as 0xRRGGBB, the
// colormap takes [r, g, b]; this stage is where the one becomes the other.

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildColormap, renderColormapImage } from '../src/bake/colormap.js'
import { PALETTE } from '../src/bake/palette.js'
import { encodePNG } from '../src/bake/png.js'
import { encodeColormap } from '../src/shared/colormap-format.js'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))

/**
 * Write colormap.bin and colormap.png into `outDir`.
 *
 * @param {string} [outDir]  default public/baked, where the meshes go
 */
export async function bakeColormap(outDir = path.join(ROOT, 'public', 'baked')) {
  const colormap = buildColormap(PALETTE.map(({ name, color, emissive }) => ({
    name,
    rgb: [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff],
    emissive,
  })))
  const image = renderColormapImage(colormap)
  await mkdir(outDir, { recursive: true })
  await writeFile(path.join(outDir, 'colormap.bin'), encodeColormap(colormap))
  await writeFile(path.join(outDir, 'colormap.png'), encodePNG(image.width, image.height, image.data))
}
