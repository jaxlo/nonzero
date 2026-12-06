// The colormap is data the world shader trusts blindly, so its shape and the
// promises its header makes are pinned here: the layout, that light levels
// are ordered, that shade changes hue and not only brightness, that neon
// ignores light, and that the same palette always bakes to the same bytes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildColormap, renderColormapImage, isFoliage, COLORMAP_ENTRIES, COLORMAP_LIGHT_LEVELS, EMISSIVE_ALPHA, PLANT_ALPHA } from '../src/bake/colormap.js'
import { PALETTE } from '../src/bake/palette.js'
import { KEYFRAME_NAMES } from '../src/shared/daytime.js'
import { SAMPLE_PALETTE } from './helpers/sample-palette.js'

const LIT = COLORMAP_LIGHT_LEVELS - 1
const [DAWN, NOON, DUSK, NIGHT] = KEYFRAME_NAMES.map((_, i) => i)
const colormap = buildColormap(SAMPLE_PALETTE)
const indexOf = (name) => SAMPLE_PALETTE.findIndex((p) => p.name === name)

/** [r, g, b, a] of one cell, using the offset formula documented in colormap.js. */
function cell(map, keyframe, level, entry) {
  const offset = ((keyframe * COLORMAP_LIGHT_LEVELS + level) * COLORMAP_ENTRIES + entry) * 4
  return [...map.data.subarray(offset, offset + 4)]
}

/** Relative luminance (Rec. 709) of sRGB bytes: how much light the colour puts out. */
function luminance([r, g, b]) {
  const linear = (c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

/** Every combination of six values per channel: greys, pastels and the corners of the RGB cube. */
function rgbGrid() {
  const steps = [0, 51, 102, 153, 204, 255]
  return steps.flatMap((r) => steps.flatMap((g) => steps.map((b) => ({ name: `grid ${r},${g},${b}`, rgb: [r, g, b] }))))
}

test('the colormap is 256 entries x 32 light levels x one keyframe per time of day, RGBA', () => {
  assert.equal(colormap.entries, 256)
  assert.equal(colormap.lightLevels, 32)
  assert.equal(colormap.keyframes, KEYFRAME_NAMES.length)
  assert.equal(colormap.keyframes, 4)
  assert.ok(colormap.data instanceof Uint8Array)
  assert.equal(colormap.data.length, 256 * 32 * 4 * 4)
})

test('a palette entry is found at its index; entries beyond the palette are transparent black', () => {
  // Fully lit at noon, each colour is still recognisably itself: the same channel is largest.
  for (const name of ['rust', 'leaf', 'pure.blue']) {
    const { rgb } = SAMPLE_PALETTE[indexOf(name)]
    const lit = cell(colormap, NOON, LIT, indexOf(name)).slice(0, 3)
    assert.equal(lit.indexOf(Math.max(...lit)), rgb.indexOf(Math.max(...rgb)), `${name}: ${lit}`)
  }
  for (const entry of [SAMPLE_PALETTE.length, 255]) {
    for (let keyframe = 0; keyframe < colormap.keyframes; keyframe++) {
      for (const level of [0, LIT]) assert.deepEqual(cell(colormap, keyframe, level, entry), [0, 0, 0, 0])
    }
  }
})

test('a darker light level is never brighter than a lighter one, and level 31 is clearly the brightest', () => {
  for (const palette of [SAMPLE_PALETTE, rgbGrid()]) {
    const map = buildColormap(palette)
    palette.forEach(({ name, rgb, emissive }, entry) => {
      if (emissive) return
      for (let keyframe = 0; keyframe < map.keyframes; keyframe++) {
        for (let level = 1; level <= LIT; level++) {
          const darker = cell(map, keyframe, level - 1, entry)
          const lighter = cell(map, keyframe, level, entry)
          // Exact, on the stored bytes: no allowance for 8-bit rounding.
          assert.ok(luminance(darker) <= luminance(lighter),
            `${name}, ${KEYFRAME_NAMES[keyframe]}, level ${level - 1} [${darker}] is brighter than level ${level}`)
        }
        if (Math.max(...rgb) >= 51) {
          const ratio = luminance(cell(map, keyframe, LIT, entry)) / luminance(cell(map, keyframe, 0, entry))
          assert.ok(ratio > 1.5, `${name}, ${KEYFRAME_NAMES[keyframe]}: lit is only ${ratio.toFixed(2)}x the shade`)
        }
      }
    })
  }
})

test('shade shifts hue instead of only darkening: cool by day, blue-violet at night', () => {
  for (const name of ['concrete', 'white']) {
    const entry = indexOf(name)
    for (const keyframe of [DAWN, NOON, DUSK]) {
      const [r, , b] = cell(colormap, keyframe, 0, entry)
      const [litR, , litB] = cell(colormap, keyframe, LIT, entry)
      assert.ok(b > r, `${name}, ${KEYFRAME_NAMES[keyframe]}: shade is not cool (r ${r}, b ${b})`)
      assert.ok(b / r > 1.1 * litB / litR, `${name}, ${KEYFRAME_NAMES[keyframe]}: shade is only a darker copy of the lit colour`)
    }
    const [r, g, b] = cell(colormap, NIGHT, 0, entry)
    assert.ok(b > 1.25 * r && r > g, `${name} at night: darkest level is not blue-violet (${r}, ${g}, ${b})`)
  }
})

test('shade is less colourful than light by day', () => {
  // Saturation as the spread between the channels relative to the largest.
  // Checked on warm colours only: the cool cast of the shade works against
  // them, while it adds to greens and blues, which may come out as colourful
  // in the shade as in the light.
  const saturation = ([r, g, b]) => (Math.max(r, g, b) - Math.min(r, g, b)) / Math.max(r, g, b)
  for (const name of ['rust', 'brick', 'paint.yellow', 'awning.red']) {
    const entry = indexOf(name)
    assert.ok(saturation(cell(colormap, NOON, 0, entry)) < saturation(cell(colormap, NOON, LIT, entry)), name)
  }
})

test('moonlight is dimmer than any daylight, and bluer', () => {
  // D22: at night the one light is the moon. Its "lit" colour must not be
  // mistaken for a sun that never set.
  const lit = (keyframe) => cell(colormap, keyframe, LIT, indexOf('white'))
  for (const keyframe of [DAWN, NOON, DUSK]) {
    assert.ok(luminance(lit(NIGHT)) < 0.75 * luminance(lit(keyframe)), `night against ${KEYFRAME_NAMES[keyframe]}`)
    assert.ok(lit(NIGHT)[2] / lit(NIGHT)[0] > lit(keyframe)[2] / lit(keyframe)[0], `night is not bluer than ${KEYFRAME_NAMES[keyframe]}`)
  }
})

test('the mood is dim even at noon, and night is a change of tone, not darkness', () => {
  const white = indexOf('white')
  const noon = luminance(cell(colormap, NOON, LIT, white))
  const night = luminance(cell(colormap, NIGHT, LIT, white))
  assert.ok(noon < 0.85, `noon white is at ${noon.toFixed(2)} of full brightness`)
  assert.ok(noon > 0.5, `noon white is at ${noon.toFixed(2)} of full brightness`)
  assert.ok(night < noon && night > 0.3 * noon, `night white ${night.toFixed(2)} against noon ${noon.toFixed(2)}`)
  assert.ok(luminance(cell(colormap, NIGHT, 0, white)) > 0.05, 'the darkest night level of white is still readable')
})

test('each keyframe lights white in its own tone: peach dawn, green-yellow noon, pink dusk, cyan night', () => {
  // Pins which mood belongs to which keyframe name: with dawn and dusk
  // swapped, every other test here would still pass.
  const lit = (keyframe) => cell(colormap, keyframe, LIT, indexOf('white'))
  /** The channel names from strongest to weakest, e.g. 'rgb' for a warm colour. */
  const tone = (keyframe) => {
    const [r, g, b] = lit(keyframe)
    return Object.entries({ r, g, b }).sort((x, y) => y[1] - x[1]).map(([channel]) => channel).join('')
  }
  assert.equal(tone(DAWN), 'rgb', `dawn ${lit(DAWN)}`)
  assert.equal(tone(NOON), 'grb', `noon ${lit(NOON)}`)
  assert.equal(tone(DUSK), 'rbg', `dusk ${lit(DUSK)}`)
  assert.equal(tone(NIGHT), 'bgr', `night ${lit(NIGHT)}`)
})

test('every keyframe has a sky and a fog colour: the horizon lighter than the zenith, the night sky the darkest', () => {
  assert.ok(colormap.sky instanceof Uint8Array)
  assert.equal(colormap.sky.length, colormap.keyframes * 9)
  /** which: 0 zenith, 1 horizon, 2 fog, as documented in colormap.js. */
  const sky = (keyframe, which) => [...colormap.sky.subarray(keyframe * 9 + which * 3, keyframe * 9 + which * 3 + 3)]
  for (let keyframe = 0; keyframe < colormap.keyframes; keyframe++) {
    const [zenith, horizon, fog] = [0, 1, 2].map((which) => luminance(sky(keyframe, which)))
    assert.ok(horizon > zenith, `${KEYFRAME_NAMES[keyframe]}: the horizon is not lighter than the zenith`)
    assert.ok(fog > zenith && fog <= horizon, `${KEYFRAME_NAMES[keyframe]}: the fog is not between zenith and horizon`)
    if (keyframe !== NIGHT) {
      for (const which of [0, 1, 2]) {
        assert.ok(luminance(sky(NIGHT, which)) < luminance(sky(keyframe, which)), `night is not darker than ${KEYFRAME_NAMES[keyframe]}`)
      }
    }
  }
  // Dim even at noon (D11): the brightest sky of the day is well short of white.
  assert.ok(luminance(sky(NOON, 1)) < 0.5)
  // The night sky is blue, not grey or black.
  const [r, g, b] = sky(NIGHT, 0)
  assert.ok(b > r && b > g && b > 20, `night zenith ${[r, g, b]}`)
})

test('black stays black at every level and time of day', () => {
  for (let keyframe = 0; keyframe < colormap.keyframes; keyframe++) {
    for (let level = 0; level <= LIT; level++) assert.deepEqual(cell(colormap, keyframe, level, indexOf('black')), [0, 0, 0, 0])
  }
})

test('a full palette of 256 fills every entry, the last one included', () => {
  const full = Array.from({ length: 256 }, (_, i) => ({ name: `c${i}`, rgb: [i, 255 - i, 128], emissive: i === 255 }))
  const map = buildColormap(full)
  // Emissive at night is the palette colour itself, which identifies the entry.
  assert.deepEqual(cell(map, NIGHT, 0, 255), [255, 0, 128, 255])
  assert.deepEqual(cell(map, NIGHT, LIT, 255), [255, 0, 128, 255])
  for (let entry = 0; entry < 255; entry++) {
    const [r, g, , a] = cell(map, NOON, LIT, entry)
    assert.equal(a, 0, `entry ${entry}`)
    // Red rises and green falls with the index, so a shifted or missing entry shows.
    if (entry > 0) assert.ok(r >= cell(map, NOON, LIT, entry - 1)[0] && g <= cell(map, NOON, LIT, entry - 1)[1], `entry ${entry}`)
  }
  assert.ok(cell(map, NOON, LIT, 0)[1] > 200 && cell(map, NOON, LIT, 254)[0] > 200)
})

test('emissive entries ignore the light level and are marked in alpha', () => {
  SAMPLE_PALETTE.forEach(({ name, emissive }, entry) => {
    for (let keyframe = 0; keyframe < colormap.keyframes; keyframe++) {
      const lit = cell(colormap, keyframe, LIT, entry)
      assert.equal(lit[3], emissive ? 255 : isFoliage(name) ? PLANT_ALPHA : 0, `${name}: alpha`)
      if (!emissive) continue
      for (let level = 0; level < LIT; level++) assert.deepEqual(cell(colormap, keyframe, level, entry), lit, `${name}, level ${level}`)
    }
  })
})

test('skin keeps its warmth at every level and time of day: red above green above blue, as in the palette', () => {
  // The moods' cool shade tints turned pale skin a blue-grey (design.md D26).
  const skins = PALETTE.filter(({ name }) => name.startsWith('skin.'))
  assert.ok(skins.length >= 3)
  const map = buildColormap(skins.map(({ name, color }) => ({ name, rgb: [(color >> 16) & 255, (color >> 8) & 255, color & 255] })))
  skins.forEach(({ name }, entry) => {
    for (let keyframe = 0; keyframe < map.keyframes; keyframe++) {
      for (let level = 0; level <= LIT; level++) {
        const [r, g, b] = cell(map, keyframe, level, entry)
        assert.ok(r >= g && g >= b, `${name}, ${KEYFRAME_NAMES[keyframe]} level ${level}: ${[r, g, b]}`)
      }
    }
  })
})

test('foliage is marked in alpha with a value the halos\' test for exactly 255 cannot mistake for neon', () => {
  assert.equal(EMISSIVE_ALPHA, 255)
  assert.ok(PLANT_ALPHA > 0.25 * 255 && PLANT_ALPHA < 0.75 * 255, 'between the shader\'s thresholds')
  // The real palette's foliage, by name: the list design.md D25 records.
  assert.deepEqual(PALETTE.filter(({ name }) => isFoliage(name)).map(({ name }) => name), [
    'leaf', 'leaf.light', 'leaf.dark', 'leaf.yellow', 'moss', 'moss.dark', 'vine',
    'moss.bright', 'moss.wet', 'lichen', 'algae', 'fern', 'fern.dark',
    'leaf.deep', 'leaf.teal', 'leaf.sun', 'leaf.lime', 'leaf.olive', 'leaf.autumn', 'leaf.dead',
    'grass', 'grass.dry', 'vine.dark',
  ])
  for (const name of ['bark', 'root', 'wood', 'flower.pink', 'trunk.pale', 'neon.green']) assert.equal(isFoliage(name), false, name)
  // A plant is shaded like anything else: its levels differ.
  const moss = indexOf('moss')
  assert.ok(luminance(cell(colormap, NOON, 0, moss)) < luminance(cell(colormap, NOON, LIT, moss)))
  for (let level = 0; level <= LIT; level++) assert.equal(cell(colormap, NIGHT, level, moss)[3], PLANT_ALPHA)
})

test('emissive entries are brightest at night, where they are exactly the palette colour', () => {
  const neon = SAMPLE_PALETTE.filter((p) => p.emissive)
  assert.ok(neon.length >= 2, 'the sample palette has emissive entries')
  for (const { name, rgb } of neon) {
    const at = (keyframe) => cell(colormap, keyframe, LIT, indexOf(name))
    assert.deepEqual(at(NIGHT), [...rgb, 255], name)
    for (const keyframe of [DAWN, NOON, DUSK]) {
      assert.ok(luminance(at(keyframe)) < luminance(at(NIGHT)), `${name} at ${KEYFRAME_NAMES[keyframe]}`)
    }
    assert.ok(luminance(at(NOON)) < luminance(at(DAWN)) && luminance(at(NOON)) < luminance(at(DUSK)), `${name} is dimmest at noon`)
  }
})

test('the same palette always bakes to the same bytes, and the palette is left alone', () => {
  const before = JSON.stringify(SAMPLE_PALETTE)
  const again = buildColormap(JSON.parse(before))
  assert.deepEqual(again, colormap)
  assert.equal(JSON.stringify(SAMPLE_PALETTE), before)
})

test('a palette that cannot be indexed by one byte, or has a bad colour, is refused by name', () => {
  const tooMany = Array.from({ length: 257 }, (_, i) => ({ name: `c${i}`, rgb: [0, 0, 0] }))
  assert.throws(() => buildColormap(tooMany), /257 entries/)
  assert.doesNotThrow(() => buildColormap(tooMany.slice(0, 256)))
  for (const rgb of [[0, 0], [0, 0, 256], [0, 0, -1], [0.5, 0, 0], ['255', 0, 0], undefined]) {
    assert.throws(() => buildColormap([{ name: 'moss', rgb }]), /entry 0 \(moss\)/, JSON.stringify(rgb))
  }
})

test('the picture of the colormap is the same colours, opaque: entries across, levels down, keyframes stacked', () => {
  const copy = Uint8Array.from(colormap.data)
  const image = renderColormapImage(colormap)
  assert.equal(image.width, 256)
  assert.equal(image.height, 32 * 4)
  assert.equal(image.data.length, image.width * image.height * 4)
  assert.deepEqual(colormap.data, copy, 'rendering does not change the colormap')

  for (let i = 0; i < image.data.length; i += 4) {
    assert.equal(image.data[i + 3], 255, `pixel ${i / 4} is not opaque`)
  }
  // Pixel (x, y) is entry x at level y % 32 of keyframe floor(y / 32).
  for (const [keyframe, level, entry] of [[DAWN, 0, 3], [NOON, LIT, indexOf('moss')], [NIGHT, 7, indexOf('neon.cyan')]]) {
    const offset = ((keyframe * 32 + level) * image.width + entry) * 4
    assert.deepEqual([...image.data.subarray(offset, offset + 3)], cell(colormap, keyframe, level, entry).slice(0, 3))
  }
})
