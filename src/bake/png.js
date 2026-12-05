// A minimal PNG encoder, so the bake can write preview pictures without an
// image library (the project takes no new dependencies).
//
// A PNG file is an 8-byte signature followed by chunks. Each chunk is
//   4 bytes  length of the data (big-endian)
//   4 bytes  type, as ASCII
//   n bytes  data
//   4 bytes  CRC-32 of type + data
// Three chunks are enough for a picture:
//   IHDR  width, height and the pixel format
//   IDAT  the pixels, zlib-compressed
//   IEND  empty; marks the end
//
// The only format written is 8 bits per channel RGBA without interlacing.
// Before compression every row of pixels is prefixed with one "filter" byte
// that says how the row was pre-processed. Filter 0 means "not at all"; the
// other filters make photographs compress better, which flat-coloured
// previews do not need.
//
// Compression and the CRC both come from node:zlib (zlib.crc32 exists from
// Node 22.2 on).

import zlib from 'node:zlib'

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const out = Buffer.alloc(4 + body.length + 4)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(zlib.crc32(body), 4 + body.length)
  return out
}

/**
 * Encode an image as a PNG file.
 * `rgba` holds width * height pixels, 4 bytes each (red, green, blue, alpha),
 * row by row from the top-left corner. Returns the file as a Buffer.
 */
export function encodePNG(width, height, rgba) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(`encodePNG: bad size ${width}x${height}`)
  }
  if (rgba.length !== width * height * 4) {
    throw new Error(`encodePNG: expected ${width * height * 4} bytes of RGBA, got ${rgba.length}`)
  }

  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bits per channel
  header[9] = 6 // colour type 6 = RGBA
  // bytes 10..12 stay 0: standard compression, standard filtering, no interlace

  const rowBytes = width * 4
  const raw = Buffer.alloc((rowBytes + 1) * height) // +1 per row for the filter byte, left at 0
  for (let y = 0; y < height; y++) {
    raw.set(rgba.subarray(y * rowBytes, (y + 1) * rowBytes), y * (rowBytes + 1) + 1)
  }

  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
