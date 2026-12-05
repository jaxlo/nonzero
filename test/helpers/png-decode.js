// Reads back a PNG written by src/bake/png.js so tests can look at pixels.
// It is not a general PNG reader: it understands only what encodePNG writes
// (8-bit RGBA, filter 0 on every row), and throws on anything else.
import zlib from 'node:zlib'

/** Split a PNG file into its chunks: [{ type, data, crc }]. */
export function readChunks(png) {
  const chunks = []
  let at = 8 // skip the signature
  while (at < png.length) {
    const length = png.readUInt32BE(at)
    chunks.push({
      type: png.toString('ascii', at + 4, at + 8),
      data: png.subarray(at + 8, at + 8 + length),
      crc: png.readUInt32BE(at + 8 + length),
    })
    at += 12 + length
  }
  return chunks
}

/** Decode to { width, height, rgba } where rgba has 4 bytes per pixel. */
export function decodePNG(png) {
  const chunks = readChunks(png)
  const header = chunks.find((c) => c.type === 'IHDR').data
  const width = header.readUInt32BE(0)
  const height = header.readUInt32BE(4)
  if (header[8] !== 8 || header[9] !== 6) throw new Error('decodePNG: not 8-bit RGBA')

  const raw = zlib.inflateSync(Buffer.concat(chunks.filter((c) => c.type === 'IDAT').map((c) => c.data)))
  const rowBytes = width * 4
  const rgba = new Uint8Array(rowBytes * height)
  for (let y = 0; y < height; y++) {
    const start = y * (rowBytes + 1)
    if (raw[start] !== 0) throw new Error('decodePNG: only filter 0 is supported')
    rgba.set(raw.subarray(start + 1, start + 1 + rowBytes), y * rowBytes)
  }
  return { width, height, rgba }
}
