// The PNG encoder must produce files that any image viewer accepts. These
// tests check the container byte by byte against the PNG specification and
// read the pixels back.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodePNG } from '../src/bake/png.js'
import { decodePNG, readChunks } from './helpers/png-decode.js'

// 3 x 2 pixels, every byte different so a row or channel mix-up shows.
const WIDTH = 3
const HEIGHT = 2
const PIXELS = Uint8Array.from({ length: WIDTH * HEIGHT * 4 }, (_, i) => i * 10 + 5)

test('the file starts with the PNG signature and holds IHDR, IDAT, IEND in order', () => {
  const png = encodePNG(WIDTH, HEIGHT, PIXELS)
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  assert.deepEqual(readChunks(png).map((c) => c.type), ['IHDR', 'IDAT', 'IEND'])
})

test('the header declares the size and 8-bit RGBA without interlacing', () => {
  const header = readChunks(encodePNG(WIDTH, HEIGHT, PIXELS))[0].data
  assert.equal(header.length, 13)
  assert.equal(header.readUInt32BE(0), WIDTH)
  assert.equal(header.readUInt32BE(4), HEIGHT)
  assert.deepEqual([...header.subarray(8)], [8, 6, 0, 0, 0])
})

test('chunk checksums match known values from the PNG specification', () => {
  const chunks = readChunks(encodePNG(1, 1, new Uint8Array(4)))
  // Every PNG ends with the same twelve bytes, so the CRC of an empty IEND
  // chunk is a published constant.
  assert.equal(chunks[2].crc, 0xae426082)
  // IHDR of a 1x1 8-bit RGBA image, as written by other encoders.
  assert.equal(chunks[0].crc, 0x1f15c489)
})

test('pixels survive a round trip', () => {
  const decoded = decodePNG(encodePNG(WIDTH, HEIGHT, PIXELS))
  assert.equal(decoded.width, WIDTH)
  assert.equal(decoded.height, HEIGHT)
  assert.deepEqual(decoded.rgba, PIXELS)
})

test('a pixel buffer of the wrong length is rejected', () => {
  assert.throws(() => encodePNG(2, 2, new Uint8Array(15)), /expected 16 bytes/)
  assert.throws(() => encodePNG(0, 2, new Uint8Array(0)), /bad size/)
})
