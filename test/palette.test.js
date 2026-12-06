// The material vocabulary: names resolve to stable one-byte indices, unknown
// names are an error, and the colour table has the shape the previews and
// the future colormap expect.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_MATERIAL, PALETTE, materialIndex, paletteRGB } from '../src/bake/palette.js'
import { PLAYER_COLORS, SKIN_TONES } from '../src/shared/constants.js'

test('a material name resolves to its position in the table', () => {
  PALETTE.forEach((entry, index) => assert.equal(materialIndex(entry.name), index))
  assert.equal(materialIndex(DEFAULT_MATERIAL), 0, 'the default material is entry 0')
})

test('an unknown material name is an error that says where the names are', () => {
  assert.throws(() => materialIndex('concrete.drak'), /unknown material "concrete.drak".*src\/bake\/palette\.js/)
  assert.throws(() => materialIndex(undefined), /unknown material/)
  assert.throws(() => materialIndex(3), /unknown material/, 'indices are not names')
})

test('the table fits in one byte per triangle and names are unique, lower-case and dotted', () => {
  assert.ok(PALETTE.length <= 256)
  assert.equal(new Set(PALETTE.map((entry) => entry.name)).size, PALETTE.length)
  for (const { name, color } of PALETTE) {
    assert.match(name, /^[a-z]+(\.[a-z]+)*$/, name)
    assert.ok(Number.isInteger(color) && color >= 0 && color <= 0xffffff, `${name} has a 24-bit colour`)
  }
})

test('the vocabulary covers what the district is made of', () => {
  for (const name of ['concrete', 'metal', 'rust', 'asphalt', 'soil', 'bark', 'leaf', 'moss', 'glass', 'paint.red']) {
    assert.doesNotThrow(() => materialIndex(name), name)
  }
  const leafAndMoss = PALETTE.filter(({ name }) => /^(leaf|moss)/.test(name))
  assert.ok(leafAndMoss.length >= 4, 'several greens')
})

test('neon entries, and only light sources, are flagged emissive', () => {
  const neon = PALETTE.filter(({ name }) => name.startsWith('neon.'))
  assert.ok(neon.length >= 3)
  for (const entry of neon) assert.equal(entry.emissive, true, entry.name)
  assert.equal(PALETTE.find(({ name }) => name === 'concrete').emissive, undefined)
  // A light source is named after what gives the light. window.dark is the
  // unlit window, and is not one.
  const lightSource = /^(neon|screen|lamp|led|candle)\.?|^window\.(lit|warm|cool|tv)$/
  for (const { name, emissive } of PALETTE) assert.equal(Boolean(emissive), lightSource.test(name), name)
})

test('the vocabulary runs from pale to dark structure, has a range of greens, and sixteen player colours', () => {
  for (const name of ['concrete.pale', 'plaster.white', 'concrete.black', 'void', 'leaf.deep', 'leaf.sun', 'fern', 'flower.pink', 'awning.red', 'glass.green', 'screen.blue', 'lamp.warm']) {
    assert.doesNotThrow(() => materialIndex(name), name)
  }
  const players = PALETTE.filter(({ name }) => name.startsWith('player.'))
  assert.equal(players.length, 16)
  assert.equal(new Set(players.map(({ color }) => color)).size, 16, 'sixteen different colours')
})

test('the entries the first scenes were baked with keep their indices', () => {
  // Indices are baked into files; entries are appended, never inserted.
  assert.equal(materialIndex('concrete'), 0)
  assert.equal(materialIndex('window.lit'), 47)
  assert.equal(materialIndex('player'), 48)
})

test('paletteRGB is 256 RGB triples indexed by palette index, black past the end', () => {
  const rgb = paletteRGB()
  assert.ok(rgb instanceof Uint8Array)
  assert.equal(rgb.length, 768)
  const magenta = materialIndex('neon.magenta')
  assert.deepEqual([...rgb.subarray(magenta * 3, magenta * 3 + 3)], [0xff, 0x2b, 0xd6])
  assert.deepEqual([...rgb.subarray(PALETTE.length * 3)], new Array((256 - PALETTE.length) * 3).fill(0))
})

test('every material has its line in docs/authoring.md, the authors\' vocabulary', async () => {
  // Authors pick names from that table; a name appended here without a line
  // there is a colour nobody knows to use.
  const { readFile } = await import('node:fs/promises')
  const doc = await readFile(new URL('../docs/authoring.md', import.meta.url), 'utf8')
  const missing = PALETTE.map((entry) => entry.name).filter((name) => !doc.includes(`\`${name}\``))
  assert.deepEqual(missing, [], 'add these to section 6 of docs/authoring.md')
})

test('the server hands out exactly the player.* colours, in palette order', () => {
  const hex = (color) => `#${color.toString(16).padStart(6, '0')}`
  const players = PALETTE.filter((entry) => entry.name.startsWith('player.')).map((entry) => hex(entry.color))
  assert.deepEqual(PLAYER_COLORS, players)
})

test('the server hands out exactly the skin.* tones, in palette order', () => {
  const hex = (color) => `#${color.toString(16).padStart(6, '0')}`
  const tones = PALETTE.filter((entry) => entry.name.startsWith('skin.')).map((entry) => hex(entry.color))
  assert.deepEqual(SKIN_TONES, tones)
})
